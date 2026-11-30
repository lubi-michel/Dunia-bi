"""Point d'entrée du moteur : `python -m dunia_engine.server`.

Démarre le serveur FastAPI sur 127.0.0.1 et imprime sur stdout une ligne
`ENGINE_READY {json}` (url + jeton) que le noyau Tauri lit pour connecter le
frontend. Le jeton est absent en mode développement (`--no-token`).
"""

from __future__ import annotations

import argparse
import json
import secrets
import socket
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

    # On lie NOUS-MÊMES la socket, avant d'annoncer quoi que ce soit, puis on
    # la passe à uvicorn. Deux garanties :
    #  - avec `--port 0` (noyau Tauri) l'URL annoncée est le port réellement
    #    réservé, et personne ne peut le voler entre le sondage et le bind ;
    #  - `ENGINE_READY` signifie « le port écoute déjà ». Avant, la ligne
    #    partait avant `uvicorn.run` : le frontend interrogeait /health
    #    pendant le démarrage d'uvicorn, recevait un refus de connexion et
    #    restait bloqué sur « Hors ligne » (très visible sous Windows).
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind((args.host, args.port))
    except OSError as exc:
        sys.stderr.write(
            f"DUNIA engine : impossible d'écouter sur {args.host}:{args.port} "
            f"({exc.strerror or exc}). Un autre moteur tourne-t-il déjà ?\n"
        )
        raise SystemExit(2) from exc
    port = int(sock.getsockname()[1])
    sock.listen(128)

    payload = {
        "url": f"http://{args.host}:{port}",
        "token": token,
        "version": __version__,
        "data_dir": str(config.DATA_DIR),
    }
    # Ligne lue par le noyau Tauri ; reste inoffensive dans un terminal.
    print(f"ENGINE_READY {json.dumps(payload)}", flush=True)
    sys.stderr.write(f"DUNIA engine {__version__} sur {payload['url']}\n")

    config_ = uvicorn.Config(app, log_level="warning")
    server = uvicorn.Server(config_)
    server.run(sockets=[sock])


if __name__ == "__main__":
    main()
