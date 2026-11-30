"""Stockage des datasets : lecture CSV, inférence de schéma, cache local.

CSV sert à l'import/interopérabilité ; Parquet est utilisé pour le cache
analytique lorsque pyarrow est disponible (repli automatique sur CSV).
"""

from __future__ import annotations

import io
import warnings
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from ..config import MAX_PROFILE_EXAMPLES
from ..contracts import ColumnSchema, LogicalDType

try:  # pyarrow optionnel
    import pyarrow  # noqa: F401

    PARQUET_AVAILABLE = True
except ImportError:  # pragma: no cover
    PARQUET_AVAILABLE = False


def read_csv_bytes(data: bytes) -> pd.DataFrame:
    """Lit un CSV depuis des octets, avec détection du séparateur."""
    last_error: Exception | None = None
    for sep in (",", ";", "\t"):
        try:
            df = pd.read_csv(io.BytesIO(data), sep=sep)
            if df.shape[1] > 1:
                return df
        except Exception as exc:  # noqa: BLE001 - on teste plusieurs séparateurs
            last_error = exc
    raise ValueError(f"CSV illisible : {last_error}")


def read_csv_path(path: Path) -> pd.DataFrame:
    return read_csv_bytes(path.read_bytes())


def _is_string_like(s: pd.Series) -> bool:
    """Objet ou dtype `str` natif de pandas 2.1+/3.x."""
    return s.dtype == object or pd.api.types.is_string_dtype(s)


def _parse_datetime_series(s: pd.Series) -> pd.Series | None:
    """Tente de convertir une colonne texte en datetime si le taux de succès est élevé."""
    if pd.api.types.is_datetime64_any_dtype(s):
        return s
    if not _is_string_like(s):
        return None
    sample = s.dropna().head(100)
    if sample.empty:
        return None
    try:
        parsed_sample = pd.to_datetime(sample, format="ISO8601", errors="coerce")
        if parsed_sample.isna().mean() > 0.1:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", UserWarning)
                parsed_sample = pd.to_datetime(sample, errors="coerce")
            if parsed_sample.isna().mean() > 0.1:
                return None
    except (ValueError, TypeError):
        return None
    try:
        full = pd.to_datetime(s, format="ISO8601", errors="coerce")
        if full.isna().sum() > s.isna().sum() + len(s) * 0.1:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", UserWarning)
                full = pd.to_datetime(s, errors="coerce")
    except (ValueError, TypeError):
        return None
    if full.notna().sum() == 0:
        return None
    return full


def normalize_dtypes(df: pd.DataFrame) -> pd.DataFrame:
    """Normalise les types : booléens, dates détectées, colonnes vides."""
    out = df.copy()
    for col in out.columns:
        s = out[col]
        if _is_string_like(s):
            lowered = s.dropna().astype(str).str.lower()
            if not lowered.empty and lowered.isin(["true", "false"]).mean() > 0.95:
                out[col] = s.map({"true": True, "false": False, "True": True, "False": False})
                continue
            parsed = _parse_datetime_series(s)
            if parsed is not None:
                out[col] = parsed
                continue
    return out


def logical_dtype(s: pd.Series) -> LogicalDType:
    if pd.api.types.is_datetime64_any_dtype(s):
        return "datetime"
    if pd.api.types.is_bool_dtype(s):
        return "boolean"
    if pd.api.types.is_integer_dtype(s):
        return "integer"
    if pd.api.types.is_float_dtype(s):
        return "number"
    if isinstance(s.dtype, pd.CategoricalDtype):
        return "category"
    nunique = s.nunique(dropna=True)
    if len(s) > 0 and 0 < nunique <= max(20, int(len(s) * 0.05)):
        return "category"
    return "string"


def describe_columns(df: pd.DataFrame) -> list[ColumnSchema]:
    columns: list[ColumnSchema] = []
    for name in df.columns:
        s = df[name]
        dtype = logical_dtype(s)
        examples: list[str] = []
        for value in s.dropna().head(50):
            text = str(value)
            if text not in examples:
                examples.append(text)
            if len(examples) >= MAX_PROFILE_EXAMPLES:
                break
        columns.append(
            ColumnSchema(
                name=str(name),
                dtype=dtype,
                nullable=bool(s.isna().any()),
                missing=int(s.isna().sum()),
                unique=int(s.nunique(dropna=True)),
                examples=examples,
            )
        )
    return columns


def save_dataframe(df: pd.DataFrame, directory: Path, fmt: str = "parquet") -> str:
    """Sauvegarde le dataset ; renvoie le format réellement utilisé."""
    directory.mkdir(parents=True, exist_ok=True)
    if fmt == "parquet" and PARQUET_AVAILABLE:
        df.to_parquet(directory / "data.parquet", index=False)
        return "parquet"
    df.to_csv(directory / "data.csv", index=False)
    return "csv"


def load_dataframe(directory: Path, fmt: str) -> pd.DataFrame:
    if fmt == "parquet":
        return pd.read_parquet(directory / "data.parquet")
    df = pd.read_csv(directory / "data.csv")
    return normalize_dtypes(df)


def dataframe_to_json_rows(df: pd.DataFrame, limit: int | None = None) -> list[dict[str, Any]]:
    """Convertit un DataFrame en lignes JSON-sûres (dates ISO, NaN -> null)."""
    out = df if limit is None else df.head(limit)
    out = out.replace({np.inf: None, -np.inf: None})
    records = out.to_dict(orient="records")
    rows: list[dict[str, Any]] = []
    for record in records:
        row: dict[str, Any] = {}
        for key, value in record.items():
            if value is None or (isinstance(value, float) and np.isnan(value)) or value is pd.NaT:
                row[str(key)] = None
            elif isinstance(value, (pd.Timestamp,)):
                row[str(key)] = value.isoformat()
            elif isinstance(value, np.integer):
                row[str(key)] = int(value)
            elif isinstance(value, np.floating):
                row[str(key)] = float(value)
            elif isinstance(value, np.bool_):
                row[str(key)] = bool(value)
            elif isinstance(value, pd.Timedelta):
                row[str(key)] = str(value)
            else:
                row[str(key)] = value
        rows.append(row)
    return rows
