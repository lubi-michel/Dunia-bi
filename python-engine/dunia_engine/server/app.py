"""API locale du moteur (FastAPI).

Le moteur lie uniquement sur 127.0.0.1. En mode Tauri, un jeton généré par le
processus hôte est exigé sur chaque appel ; en développement (navigateur), le
moteur démarré sans jeton accepte les requêtes locales.

Toutes les routes suivent le préfixe /api/v1 et renvoient les contrats de
`contracts.py` (contract_version : 1).
"""

from __future__ import annotations

import asyncio
import base64
import time
from contextlib import asynccontextmanager

from fastapi import Body, Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from .. import __version__, config
from ..ai_service.providers import ProviderError
from ..ai_service.service import AIService, PlanGenerationError
from ..analytics_service.execute import ExecutionError, execute_plan
from ..analytics_service.validate import PlanValidationError, validate_plan
from ..contracts import (
    AIStatus,
    AnalysisPlan,
    AnalysisResult,
    DatasetMeta,
    DatasetPreview,
    Dashboard,
    DashboardSaveRequest,
    DashboardSummary,
    ExplainRequest,
    ExplainResponse,
    PlanGenerationRequest,
    PlanGenerationResponse,
)
from ..data_service.registry import DatasetRegistry
from ..workspace_service.store import WorkspaceStore


class ImportRequest(BaseModel):
    name: str
    filename: str | None = None
    csv_base64: str
    sync_interval_seconds: int | None = None


class ExecuteRequest(BaseModel):
    plan: AnalysisPlan


class ProviderSwitchRequest(BaseModel):
    provider: str


SYNC_TICK_SECONDS = 30


def create_app(
    registry: DatasetRegistry | None = None,
    workspace: WorkspaceStore | None = None,
    ai: AIService | None = None,
    token: str | None = None,
) -> FastAPI:
    registry = registry or DatasetRegistry()
    workspace = workspace or WorkspaceStore(registry.db_path)
    ai = ai or AIService(registry)

    async def _sync_loop(app: FastAPI) -> None:
        """Synchronisation planifiée : rejoue les sources quand l'intervalle est passé."""
        while True:
            await asyncio.sleep(SYNC_TICK_SECONDS)
            try:
                now = time.time()
                for meta in registry.list_datasets():
                    if not meta.sync_interval_seconds or meta.status == "syncing":
                        continue
                    from datetime import datetime

                    last = (
                        datetime.fromisoformat(meta.last_successful_sync).timestamp()
                        if meta.last_successful_sync
                        else 0
                    )
                    if now - last >= meta.sync_interval_seconds:
                        try:
                            await asyncio.to_thread(registry.sync, meta.dataset_id)
                        except Exception:  # noqa: BLE001 - statut déjà marqué error
                            pass
            except Exception:  # noqa: BLE001 - la boucle ne doit jamais mourir
                pass

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        config.ensure_dirs()
        task = asyncio.create_task(_sync_loop(app))
        yield
        task.cancel()

    app = FastAPI(title="DUNIA BI Engine", version=__version__, lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],  # liaison 127.0.0.1 uniquement + jeton en mode Tauri
        allow_methods=["*"],
        allow_headers=["*"],
    )

    def check_token(x_dunia_token: str | None = Header(default=None)) -> None:
        if token and x_dunia_token != token:
            raise HTTPException(status_code=401, detail="Jeton invalide")

    secured = [Depends(check_token)]

    def _http_error(exc: Exception, status: int = 400) -> HTTPException:
        detail: dict = {"message": str(exc)}
        if isinstance(exc, PlanValidationError):
            detail["issues"] = [i.model_dump() for i in exc.issues]
        return HTTPException(status_code=status, detail=detail)

    # ------------------------------------------------------------------ santé
    @app.get("/api/v1/health")
    def health() -> dict:
        return {
            "status": "ok",
            "engine_version": __version__,
            "contract_version": "1",
            "data_dir": str(config.DATA_DIR),
        }

    # ------------------------------------------------------------- Data Service
    @app.get("/api/v1/datasets", dependencies=secured)
    def list_datasets() -> list[DatasetMeta]:
        return registry.list_datasets()

    @app.post("/api/v1/datasets/import", dependencies=secured)
    def import_dataset(request: ImportRequest) -> DatasetMeta:
        try:
            data = base64.b64decode(request.csv_base64)
            return registry.import_csv(
                name=request.name.strip() or request.filename or "Dataset",
                data=data,
                filename=request.filename,
                sync_interval_seconds=request.sync_interval_seconds,
            )
        except Exception as exc:  # noqa: BLE001
            raise _http_error(exc) from exc

    @app.post("/api/v1/datasets/{dataset_id}/sync", dependencies=secured)
    def sync_dataset(dataset_id: str) -> DatasetMeta:
        try:
            return registry.sync(dataset_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except Exception as exc:  # noqa: BLE001
            raise _http_error(exc) from exc

    @app.delete("/api/v1/datasets/{dataset_id}", dependencies=secured)
    def delete_dataset(dataset_id: str) -> dict:
        try:
            registry.delete(dataset_id)
        except Exception as exc:  # noqa: BLE001
            raise _http_error(exc, 404) from exc
        return {"deleted": dataset_id}

    @app.get("/api/v1/datasets/{dataset_id}/preview", dependencies=secured)
    def preview_dataset(dataset_id: str, limit: int = Query(default=50, le=500)) -> DatasetPreview:
        try:
            return registry.preview(dataset_id, limit)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    # ------------------------------------------------ Analytics & Intelligence
    @app.get("/api/v1/analyze/catalog", dependencies=secured)
    def catalog() -> dict:
        from ..analytics_service.catalog import AGG_FUNCTIONS, FILTER_OPERATORS, OPERATIONS, TIME_GRAINS

        return {
            "operations": OPERATIONS,
            "agg_functions": AGG_FUNCTIONS,
            "filter_operators": FILTER_OPERATORS,
            "time_grains": TIME_GRAINS,
        }

    @app.post("/api/v1/analyze/execute", dependencies=secured)
    def analyze_execute(request: ExecuteRequest) -> AnalysisResult:
        plan = request.plan
        try:
            meta = registry.get_dataset(plan.dataset)
            validate_plan(plan, meta)
            df = registry.load_dataframe(plan.dataset)
            return execute_plan(plan, df, meta)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except PlanValidationError as exc:
            raise _http_error(exc, 422) from exc
        except ExecutionError as exc:
            raise _http_error(exc, 409) from exc

    @app.post("/api/v1/ai/plan", dependencies=secured)
    def ai_plan(request: PlanGenerationRequest) -> PlanGenerationResponse:
        try:
            return ai.generate_plan(request)
        except PlanValidationError as exc:
            raise _http_error(exc, 422) from exc
        except PlanGenerationError as exc:
            raise HTTPException(
                status_code=422,
                detail={"message": str(exc), "raw_response": exc.raw_response},
            ) from exc
        except (ProviderError, KeyError) as exc:
            status = 404 if isinstance(exc, KeyError) else 502
            raise _http_error(exc, status) from exc

    @app.post("/api/v1/ai/explain", dependencies=secured)
    def ai_explain(request: ExplainRequest) -> ExplainResponse:
        try:
            return ai.explain(request)
        except ProviderError as exc:
            raise _http_error(exc, 502) from exc

    @app.get("/api/v1/ai/status", dependencies=secured)
    def ai_status() -> AIStatus:
        return ai.status()

    @app.post("/api/v1/ai/provider", dependencies=secured)
    def ai_switch_provider(request: ProviderSwitchRequest) -> AIStatus:
        try:
            ai.set_active_provider(request.provider)
        except ProviderError as exc:
            raise _http_error(exc) from exc
        return ai.status()

    @app.post("/api/v1/ai/test", dependencies=secured)
    def ai_test() -> dict:
        """Ping simple du fournisseur actif (latence + validité de la clé/modèle)."""
        provider = ai._provider()  # noqa: SLF001 - accès interne assumé
        start = time.perf_counter()
        try:
            answer = provider.chat([{"role": "user", "content": "Réponds uniquement par : ok"}])
        except ProviderError as exc:
            raise _http_error(exc, 502) from exc
        return {
            "provider": provider.name,
            "model": provider.model,
            "latency_ms": int((time.perf_counter() - start) * 1000),
            "answer": answer[:120],
        }

    # ------------------------------------------------------- Workspace Service
    @app.get("/api/v1/workspaces", dependencies=secured)
    def list_workspaces() -> list[DashboardSummary]:
        return workspace.list_dashboards()

    @app.post("/api/v1/workspaces", dependencies=secured)
    def save_workspace(request: DashboardSaveRequest) -> Dashboard:
        return workspace.save_dashboard(request)

    @app.put("/api/v1/workspaces/{dashboard_id}", dependencies=secured)
    def update_workspace(dashboard_id: str, request: DashboardSaveRequest) -> Dashboard:
        return workspace.save_dashboard(request, dashboard_id)

    @app.get("/api/v1/workspaces/{dashboard_id}", dependencies=secured)
    def get_workspace(dashboard_id: str) -> Dashboard:
        try:
            return workspace.get_dashboard(dashboard_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.delete("/api/v1/workspaces/{dashboard_id}", dependencies=secured)
    def delete_workspace(dashboard_id: str) -> dict:
        workspace.delete_dashboard(dashboard_id)
        return {"deleted": dashboard_id}

    return app
