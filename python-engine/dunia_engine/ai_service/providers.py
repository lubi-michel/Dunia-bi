"""Connecteurs LLM interchangeables (Groq cloud, Ollama local).

Interface commune `chat(messages, json_mode)` -> texte. Le fournisseur est
remplaçable sans toucher au reste du moteur (principe d'architecture du doc).
"""

from __future__ import annotations

import httpx

from .. import config
from ..contracts import ProviderInfo


class ProviderError(RuntimeError):
    pass


class LLMProvider:
    name: str = "base"
    model: str = ""

    def chat(self, messages: list[dict[str, str]], json_mode: bool = False) -> str:
        raise NotImplementedError

    def info(self) -> ProviderInfo:
        raise NotImplementedError


class GroqProvider(LLMProvider):
    name = "groq"

    def __init__(self, model: str | None = None, api_key: str | None = None):
        self.model = model or config.GROQ_MODEL
        self.api_key = api_key or config.groq_api_key()

    def chat(self, messages: list[dict[str, str]], json_mode: bool = False) -> str:
        if not self.api_key:
            raise ProviderError(
                "Clé API Groq manquante (variable GROQ_API_KEY ou groq_api dans le .env)."
            )
        payload = {
            "model": self.model,
            "messages": messages,
            "temperature": 0,
            "max_tokens": 2048,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        headers = {"Authorization": f"Bearer {self.api_key}"}
        try:
            with httpx.Client(timeout=config.GROQ_TIMEOUT_SECONDS) as client:
                response = client.post(config.GROQ_API_URL, json=payload, headers=headers)
                if response.status_code == 400 and json_mode:
                    # Repli si le modèle refuse response_format
                    payload.pop("response_format", None)
                    response = client.post(config.GROQ_API_URL, json=payload, headers=headers)
                if response.status_code != 200:
                    raise ProviderError(
                        f"Groq HTTP {response.status_code}: {response.text[:300]}"
                    )
                data = response.json()
        except httpx.HTTPError as exc:
            raise ProviderError(f"Erreur réseau Groq : {exc}") from exc
        try:
            return data["choices"][0]["message"]["content"] or ""
        except (KeyError, IndexError) as exc:
            raise ProviderError(f"Réponse Groq inattendue : {str(data)[:300]}") from exc

    def info(self) -> ProviderInfo:
        configured = bool(self.api_key)
        reachable = False
        detail = None
        if configured:
            try:
                with httpx.Client(timeout=10.0) as client:
                    response = client.get(
                        "https://api.groq.com/openai/v1/models",
                        headers={"Authorization": f"Bearer {self.api_key}"},
                    )
                reachable = response.status_code == 200
                if not reachable:
                    detail = f"HTTP {response.status_code}"
            except httpx.HTTPError as exc:
                detail = str(exc)
        else:
            detail = "clé API absente du .env"
        return ProviderInfo(
            name="groq", configured=configured, reachable=reachable, model=self.model, detail=detail
        )


class OllamaProvider(LLMProvider):
    name = "ollama"

    def __init__(self, model: str | None = None, base_url: str | None = None):
        self.model = model or config.OLLAMA_MODEL
        self.base_url = (base_url or config.OLLAMA_URL).rstrip("/")

    def chat(self, messages: list[dict[str, str]], json_mode: bool = False) -> str:
        payload: dict = {
            "model": self.model,
            "messages": messages,
            "stream": False,
            "options": {"temperature": 0},
        }
        if json_mode:
            payload["format"] = "json"
        try:
            with httpx.Client(timeout=config.OLLAMA_TIMEOUT_SECONDS) as client:
                response = client.post(f"{self.base_url}/api/chat", json=payload)
                if response.status_code != 200:
                    raise ProviderError(
                        f"Ollama HTTP {response.status_code}: {response.text[:300]}"
                    )
                data = response.json()
        except httpx.HTTPError as exc:
            raise ProviderError(
                f"Ollama injoignable sur {self.base_url} — est-il démarré ? ({exc})"
            ) from exc
        try:
            return data["message"]["content"] or ""
        except KeyError as exc:
            raise ProviderError(f"Réponse Ollama inattendue : {str(data)[:300]}") from exc

    def info(self) -> ProviderInfo:
        reachable = False
        detail = None
        try:
            with httpx.Client(timeout=5.0) as client:
                response = client.get(f"{self.base_url}/api/tags")
            reachable = response.status_code == 200
            if reachable:
                names = [m["name"] for m in response.json().get("models", [])]
                if self.model not in names and f"{self.model}:latest" not in names:
                    detail = f"modèle '{self.model}' non installé (disponibles : {', '.join(names) or 'aucun'})"
                    reachable = False
        except httpx.HTTPError as exc:
            detail = f"injoignable : {exc}"
        return ProviderInfo(
            name="ollama", configured=True, reachable=reachable, model=self.model, detail=detail
        )


def get_provider(name: str) -> LLMProvider:
    if name == "groq":
        return GroqProvider()
    if name == "ollama":
        return OllamaProvider()
    raise ProviderError(f"Fournisseur inconnu : {name}")
