"""Service d'assistance IA : question -> plan JSON validé -> explication.

Pipeline (doc §5.2) : contexte compact du dataset -> appel LLM -> parse ->
validation -> (une tentative de réparation en cas d'erreur) -> plan final.
Les calculs restent du Pandas : le LLM ne fait que produire le plan.
"""

from __future__ import annotations

import json
import re
from typing import Any

from ..analytics_service.catalog import build_catalog_context
from ..analytics_service.render import plan_to_pandas, suggest_chart_type
from ..analytics_service.validate import PlanValidationError, validate_plan
from ..contracts import (
    AIStatus,
    AnalysisPlan,
    ExplainRequest,
    ExplainResponse,
    PlanGenerationRequest,
    PlanGenerationResponse,
)
from ..data_service.registry import DatasetRegistry
from .prompts import EXPLAIN_SYSTEM_PROMPT, PLAN_REPAIR_PROMPT, PLAN_SYSTEM_PROMPT
from .providers import LLMProvider, ProviderError, get_provider

SETTING_ACTIVE_PROVIDER = "ai_active_provider"

_JSON_BLOCK = re.compile(r"\{.*\}", re.DOTALL)


class PlanGenerationError(RuntimeError):
    def __init__(self, message: str, issues=None, raw_response: str | None = None):
        super().__init__(message)
        self.issues = issues or []
        self.raw_response = raw_response


def extract_json(text: str) -> dict[str, Any]:
    """Extrait le premier objet JSON d'une réponse de LLM (fences inclus)."""
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```[a-zA-Z]*\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        match = _JSON_BLOCK.search(cleaned)
        if match:
            return json.loads(match.group(0))
        raise


class AIService:
    def __init__(self, registry: DatasetRegistry):
        self.registry = registry

    # -- fournisseur --------------------------------------------------------
    def default_provider(self) -> str:
        return "groq" if _groq_configured() else "ollama"

    def active_provider_name(self) -> str:
        stored = self.registry.get_setting(SETTING_ACTIVE_PROVIDER)
        if stored in ("groq", "ollama"):
            # Si le fournisseur stocké n'est pas configuré, on replie proprement.
            if stored == "groq" and not _groq_configured():
                return "ollama"
            return stored
        return self.default_provider()

    def set_active_provider(self, name: str) -> None:
        if name not in ("groq", "ollama"):
            raise ProviderError(f"Fournisseur inconnu : {name}")
        self.registry.set_setting(SETTING_ACTIVE_PROVIDER, name)

    def _provider(self) -> LLMProvider:
        return _get_provider(self.active_provider_name())

    def status(self) -> AIStatus:
        return AIStatus(
            active_provider=self.active_provider_name(),  # type: ignore[arg-type]
            providers=[_get_provider("groq").info(), _get_provider("ollama").info()],
        )

    # -- génération de plan --------------------------------------------------
    def generate_plan(self, request: PlanGenerationRequest) -> PlanGenerationResponse:
        provider = self._provider()
        meta = self.registry.get_dataset(request.dataset_id)
        context = build_catalog_context(meta.columns, meta.name)
        messages = [
            {"role": "system", "content": PLAN_SYSTEM_PROMPT},
            {
                "role": "user",
                "content": (
                    f"{context}\n\n"
                    f"dataset : {meta.dataset_id}\n"
                    f"Question : {request.question}\n\n"
                    "JSON du plan :"
                ),
            },
        ]
        raw = provider.chat(messages, json_mode=True)
        plan, rationale = self._parse_and_validate(raw, meta)

        # Une seule tentative de réparation si le validateur refuse.
        try:
            validate_plan(plan, meta)
        except PlanValidationError as exc:
            repair = [
                *messages,
                {"role": "assistant", "content": raw},
                {
                    "role": "user",
                    "content": PLAN_REPAIR_PROMPT.format(
                        errors="\n".join(f"- {i.field}: {i.message}" for i in exc.issues),
                        plan=raw,
                    ),
                },
            ]
            raw2 = provider.chat(repair, json_mode=True)
            plan, repaired_rationale = self._parse_and_validate(raw2, meta)
            validate_plan(plan, meta)  # erreur remontée si toujours invalide
            rationale = repaired_rationale or rationale

        return PlanGenerationResponse(
            plan=plan,
            rationale=rationale,
            pandas=plan_to_pandas(plan, meta),
            chart_type=suggest_chart_type(plan, meta),
            provider=provider.name,
            model=provider.model,
        )

    def _parse_and_validate(self, raw: str, meta):
        try:
            data = extract_json(raw)
        except (json.JSONDecodeError, ValueError) as exc:
            raise PlanGenerationError(
                f"Réponse IA non exploitable (JSON invalide) : {exc}", raw_response=raw
            ) from exc
        rationale = data.pop("rationale", None)
        data.pop("contract_version", None)
        data["dataset"] = meta.dataset_id
        try:
            plan = AnalysisPlan(**data)
        except (TypeError, ValueError) as exc:
            raise PlanGenerationError(
                f"Plan IA non conforme au contrat : {exc}", raw_response=raw
            ) from exc
        return plan, (str(rationale) if rationale else None)

    # -- explication ---------------------------------------------------------
    def explain(self, request: ExplainRequest) -> ExplainResponse:
        provider = self._provider()
        summary = json.dumps(request.result_summary, ensure_ascii=False, default=str)[:4000]
        messages = [
            {"role": "system", "content": EXPLAIN_SYSTEM_PROMPT},
            {
                "role": "user",
                "content": (
                    f"Question : {request.question}\n\n"
                    f"Plan exécuté :\n{request.plan.model_dump_json()}\n\n"
                    f"Résumé des résultats :\n{summary}"
                ),
            },
        ]
        text = provider.chat(messages, json_mode=False).strip()
        if not text:
            raise ProviderError("Le fournisseur IA a renvoyé une explication vide.")
        return ExplainResponse(explanation=text, provider=provider.name, model=provider.model)


def _get_provider(name: str) -> LLMProvider:
    return get_provider(name)


def _groq_configured() -> bool:
    # Vérofie la présence de la clé sans aucun appel réseau.
    from .. import config

    return bool(config.groq_api_key())
