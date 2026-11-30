"""Validation des plans analytiques.

Un plan invalide est rejeté avant toute exécution : le moteur vérifie
l'existence des colonnes, la compatibilité des types, les opérateurs,
les fonctions d'agrégation et les limites de calcul.
"""

from __future__ import annotations

from ..config import MAX_FILTER_VALUES, MAX_GROUPS, MAX_RESULT_ROWS
from ..contracts import (
    AnalysisPlan,
    DatasetMeta,
    ValidationIssue,
)
from .catalog import AGG_FUNCTIONS, TIME_GRAINS

NUMERIC_OPS = {"sum", "avg", "min", "max", "median", "std"}
COMPARISON_OPS = {"==", "!=", ">", ">=", "<", "<="}
VALUELESS_OPS = {"is_null", "is_not_null"}
TEXT_OPS = {"contains"}


class PlanValidationError(ValueError):
    def __init__(self, issues: list[ValidationIssue]):
        self.issues = issues
        super().__init__("; ".join(f"{i.field}: {i.message}" for i in issues))


def validate_plan(plan: AnalysisPlan, meta: DatasetMeta) -> None:
    """Lève PlanValidationError avec la liste complète des problèmes."""
    issues: list[ValidationIssue] = []
    dtypes = {c.name: c.dtype for c in meta.columns}
    names = set(dtypes)

    def known(field: str, column: str) -> bool:
        if column not in names:
            issues.append(ValidationIssue(field=field, message=f"colonne inconnue '{column}'"))
            return False
        return True

    if not 1 <= plan.limit <= MAX_RESULT_ROWS:
        issues.append(
            ValidationIssue(
                field="limit",
                message=f"la limite doit être comprise entre 1 et {MAX_RESULT_ROWS}",
            )
        )

    # --- filtres ---------------------------------------------------------
    if plan.operation == "filter" and not plan.filters and not plan.order_by:
        issues.append(ValidationIssue(field="filters", message="l'opération filter exige au moins un filtre ou un tri"))
    for i, f in enumerate(plan.filters):
        if not known(f"filters[{i}].column", f.column):
            continue
        dtype = dtypes[f.column]
        if f.operator not in {"==", "!=", ">", ">=", "<", "<=", "in", "not_in", "contains", "between", "is_null", "is_not_null"}:
            issues.append(ValidationIssue(field=f"filters[{i}].operator", message=f"opérateur non autorisé '{f.operator}'"))
            continue
        if f.operator in VALUELESS_OPS:
            continue
        if f.operator in {"in", "not_in"}:
            if not isinstance(f.value, list):
                issues.append(ValidationIssue(field=f"filters[{i}].value", message=f"l'opérateur {f.operator} attend une liste"))
            elif len(f.value) > MAX_FILTER_VALUES:
                issues.append(ValidationIssue(field=f"filters[{i}].value", message=f"trop de valeurs (max {MAX_FILTER_VALUES})"))
        elif f.operator == "between":
            if not isinstance(f.value, list) or len(f.value) != 2:
                issues.append(ValidationIssue(field=f"filters[{i}].value", message="between attend une liste de 2 valeurs"))
            elif dtype not in ("number", "integer", "datetime"):
                issues.append(ValidationIssue(field=f"filters[{i}].column", message=f"between non applicable sur {dtype}"))
        elif f.operator in COMPARISON_OPS:
            if isinstance(f.value, list):
                issues.append(ValidationIssue(field=f"filters[{i}].value", message=f"l'opérateur {f.operator} attend une valeur scalaire"))
            elif dtype in ("number", "integer") and not isinstance(f.value, (int, float)):
                issues.append(ValidationIssue(field=f"filters[{i}].value", message=f"colonne numérique mais valeur {type(f.value).__name__}"))
        elif f.operator in TEXT_OPS:
            if dtype not in ("string", "category"):
                issues.append(ValidationIssue(field=f"filters[{i}].column", message=f"contains non applicable sur {dtype}"))
            elif not isinstance(f.value, str):
                issues.append(ValidationIssue(field=f"filters[{i}].value", message="contains attend une chaîne"))

    # --- colonnes sélectionnées ------------------------------------------
    for i, col in enumerate(plan.columns or []):
        known(f"columns[{i}]", col)

    # --- opérations ------------------------------------------------------
    if plan.operation == "describe":
        pass  # toutes les colonnes par défaut

    elif plan.operation == "group_aggregate":
        if not plan.group_by:
            issues.append(ValidationIssue(field="group_by", message="group_aggregate exige au moins une dimension"))
        if not plan.metrics:
            issues.append(ValidationIssue(field="metrics", message="group_aggregate exige au moins une métrique"))
        for i, col in enumerate(plan.group_by):
            known(f"group_by[{i}]", col)
        if len(plan.group_by) > 3:
            issues.append(ValidationIssue(field="group_by", message="3 dimensions maximum"))

    elif plan.operation == "kpi":
        if not plan.metrics:
            issues.append(ValidationIssue(field="metrics", message="kpi exige au moins une métrique"))
        if plan.group_by:
            issues.append(ValidationIssue(field="group_by", message="kpi n'accepte pas de dimensions (utiliser group_aggregate)"))

    elif plan.operation == "corr":
        numeric = [c.name for c in meta.columns if c.dtype in ("number", "integer")]
        selected = plan.columns or numeric
        if len(selected) < 2:
            issues.append(ValidationIssue(field="columns", message="corr exige au moins 2 colonnes numériques"))
        for i, col in enumerate(selected):
            if known(f"columns[{i}]", col) and dtypes.get(col) not in ("number", "integer"):
                issues.append(ValidationIssue(field=f"columns[{i}]", message=f"corr demande une colonne numérique, reçu {dtypes.get(col)}"))

    elif plan.operation == "trend":
        if not plan.date_column:
            issues.append(ValidationIssue(field="date_column", message="trend exige une colonne de date"))
        elif known("date_column", plan.date_column) and dtypes[plan.date_column] != "datetime":
            issues.append(ValidationIssue(field="date_column", message=f"trend exige une colonne datetime, reçu {dtypes[plan.date_column]}"))
        if plan.grain not in TIME_GRAINS:
            issues.append(ValidationIssue(field="grain", message=f"granularité invalide ({', '.join(TIME_GRAINS)})"))
        if not plan.metrics:
            issues.append(ValidationIssue(field="metrics", message="trend exige au moins une métrique"))

    # --- métriques (toutes opérations) ------------------------------------
    for i, m in enumerate(plan.metrics):
        if m.function not in AGG_FUNCTIONS:
            issues.append(ValidationIssue(field=f"metrics[{i}].function", message=f"fonction non autorisée '{m.function}'"))
        if m.function == "count":
            continue  # count s'applique à toute colonne
        if known(f"metrics[{i}].column", m.column):
            dtype = dtypes[m.column]
            if m.function in NUMERIC_OPS and dtype not in ("number", "integer"):
                issues.append(
                    ValidationIssue(
                        field=f"metrics[{i}].column",
                        message=f"{m.function} exige une colonne numérique, reçu {dtype}",
                    )
                )

    # --- tri --------------------------------------------------------------
    allowed_sort = set(names)
    if plan.operation == "group_aggregate":
        allowed_sort = {metric_alias(m) for m in plan.metrics} | set(plan.group_by)
    for i, o in enumerate(plan.order_by):
        if o.column not in allowed_sort:
            issues.append(
                ValidationIssue(
                    field=f"order_by[{i}].column",
                    message=f"colonne de tri '{o.column}' absente du résultat",
                )
            )

    if issues:
        raise PlanValidationError(issues)


def metric_alias(m) -> str:
    return m.alias or f"{m.function}_{m.column}"


def group_limit() -> int:
    return MAX_GROUPS
