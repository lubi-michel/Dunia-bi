"""Catalogue d'opérations autorisées.

Le LLM ne peut produire que des plans déclaratifs limités à ce catalogue ;
aucun code Python généré n'est accepté.
"""

from __future__ import annotations

from ..contracts import ColumnSchema

AGG_FUNCTIONS = ["sum", "avg", "min", "max", "count", "count_distinct", "median", "std"]
FILTER_OPERATORS = [
    "==", "!=", ">", ">=", "<", "<=",
    "in", "not_in", "contains", "between", "is_null", "is_not_null",
]
TIME_GRAINS = ["day", "week", "month", "quarter", "year"]

# Traduction du catalogue vers Pandas : partagée par l'exécution (execute.py)
# et par l'affichage du plan (render.py).
PANDAS_FUNCS = {"avg": "mean", "count_distinct": "nunique"}
PERIOD_FREQ = {"day": "D", "week": "W", "month": "M", "quarter": "Q", "year": "Y"}

OPERATIONS: dict[str, str] = {
    "describe": "Statistiques descriptives par colonne (types, manquants, uniques, min/mean/max...).",
    "filter": "Sélection de lignes via filtres + tri + limit.",
    "group_aggregate": "Agrégation par groupes : group_by + metrics (sum/avg/min/max/count/count_distinct/median/std).",
    "kpi": "Indicateurs globaux sur tout le dataset : metrics uniquement, une seule ligne en sortie.",
    "corr": "Matrice de corrélation (Pearson) entre colonnes numériques.",
    "trend": "Série temporelle : date_column + grain (day/week/month/quarter/year) + metrics agrégées par période.",
}


def _column_line(col: ColumnSchema) -> str:
    examples = ", ".join(col.examples[:3])
    line = f"- {col.name} ({col.dtype}"
    if col.missing:
        line += f", {col.missing} manquants"
    line += ")"
    if examples:
        line += f" ex: {examples}"
    return line


def build_catalog_context(columns: list[ColumnSchema], dataset_name: str) -> str:
    """Contexte compact envoyé au LLM : schéma + catalogue d'opérations."""
    lines = [
        f"Dataset : {dataset_name}",
        "Colonnes :",
        *[_column_line(c) for c in columns],
        "",
        "Opérations autorisées :",
        *[f"- {name} : {desc}" for name, desc in OPERATIONS.items()],
        f"Fonctions d'agrégation : {', '.join(AGG_FUNCTIONS)}",
        f"Opérateurs de filtre : {', '.join(FILTER_OPERATORS)}",
        f"Granularités temporelles : {', '.join(TIME_GRAINS)}",
    ]
    return "\n".join(lines)
