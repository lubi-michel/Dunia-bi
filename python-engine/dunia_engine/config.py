"""Configuration du moteur : environnement, répertoire de données, secrets.

La clé Groq n'est lue que depuis l'environnement (.env) et n'est jamais
renvoyée au frontend.
"""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

# Racine du projet (parent de python-engine/)
PROJECT_ROOT = Path(__file__).resolve().parents[2]

# Charge le .env à la racine du projet (clé groq_api / GROQ_API_KEY, etc.)
load_dotenv(PROJECT_ROOT / ".env")

ENGINE_VERSION = "0.1.0"
CONTRACT_VERSION = "1"

# Répertoire de données locales (cache + métadonnées SQLite)
DATA_DIR = Path(os.getenv("DUNIA_DATA_DIR") or (Path.home() / ".dunia-bi"))
DATASETS_DIR = DATA_DIR / "datasets"
DB_PATH = DATA_DIR / "dunia.db"

# Limites de calcul (sécurité / fiabilité)
MAX_RESULT_ROWS = 10_000
MAX_FILTER_VALUES = 1_000
MAX_GROUPS = 5_000
MAX_PROFILE_EXAMPLES = 3
DEFAULT_SYNC_INTERVAL_SECONDS = 600

# IA
GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"
GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-20b")
GROQ_TIMEOUT_SECONDS = float(os.getenv("GROQ_TIMEOUT_SECONDS", "60"))

OLLAMA_URL = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3.2:3b")
OLLAMA_TIMEOUT_SECONDS = float(os.getenv("OLLAMA_TIMEOUT_SECONDS", "120"))


def groq_api_key() -> str | None:
    """Clé API Groq : GROQ_API_KEY ou alias `groq_api` du .env."""
    return os.getenv("GROQ_API_KEY") or os.getenv("groq_api") or None


def ensure_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    DATASETS_DIR.mkdir(parents=True, exist_ok=True)
