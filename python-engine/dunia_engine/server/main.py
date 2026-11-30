"""Point d'entrée du moteur : `python -m dunia_engine.server`.

Démarre le serveur FastAPI sur 127.0.0.1 et imprime sur stdout une ligne
`ENGINE_READY {json}` (url + jeton) que le noyau Tauri lit pour connecter le
frontend. Le jeton est absent en mode développement (`--no-token`).
"""

from __future__ import annotations

import argparse
import json
import secrets
import sys

import uvicorn

from .. import __version__, config
from .app import create_app


def main() -> None:
    parser = argparse.ArgumentParser(description="DUNIA BI — moteur d'analyse local")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8747)
    parser.add_argument("--token", default=None, help="Jeton d'accès exigé sur chaque appel")
    parser.add_argument("--no-token", action="store_true", help="Désactive le jeton (dev navigateur)")
    args = parser.parse_args()

    config.ensure_dirs()
    token = None if args.no_token else (args.token or secrets.token_urlsafe(24))
    app = create_app(token=token)

    payload = {
        "url": f"http://{args.host}:{args.port}",
        "token": token,
        "version": __version__,
        "data_dir": str(config.DATA_DIR),
    }
    # Ligne lue par le noyau Tauri ; reste inoffensive dans un terminal.
    print(f"ENGINE_READY {json.dumps(payload)}", flush=True)
    sys.stderr.write(f"DUNIA engine {__version__} sur {payload['url']}\n")

    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
