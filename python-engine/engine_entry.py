"""Point d'entrée du binaire autonome du moteur (build PyInstaller).

`python -m dunia_engine.server` ne peut pas être donné à PyInstaller : on
expose donc la même fonction `main()` depuis un script, embarqué en sidecar
dans l'application de bureau.

Le comportement est identique à celui du module : options `--host`, `--port`,
`--token`, `--no-token`, ligne `ENGINE_READY {json}` sur la sortie standard.
"""

from dunia_engine.server.main import main

if __name__ == "__main__":
    main()
