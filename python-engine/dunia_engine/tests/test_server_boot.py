"""Démarrage réel du moteur (sous-processus) : ce que lit le noyau Tauri.

On vérifie le contrat de `ENGINE_READY` tel qu'il est consommé par Rust puis
par le frontend : l'URL annoncée doit désigner un port déjà à l'écoute (sinon
la première requête du frontend échoue et l'interface reste « Hors ligne »).
"""

from __future__ import annotations

import json
import os
import re
import socket
import subprocess
import sys
import urllib.request
from pathlib import Path

ENGINE_ROOT = Path(__file__).resolve().parents[2]


def _env() -> dict[str, str]:
    return {**os.environ, "PYTHONPATH": str(ENGINE_ROOT)}


def _launch(*args: str) -> subprocess.Popen[str]:
    return subprocess.Popen(
        [sys.executable, "-m", "dunia_engine.server", *args, "--no-token"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        env=_env(),
        text=True,
    )


def _health(url: str) -> dict:
    # Un seul essai, sans attente : c'est exactement ce que fait le frontend
    # dès qu'il reçoit l'URL du noyau.
    with urllib.request.urlopen(f"{url}/api/v1/health", timeout=5) as response:
        return json.loads(response.read().decode())


def _announced_url(ready_line: str) -> str:
    assert ready_line.startswith("ENGINE_READY "), ready_line
    return json.loads(ready_line.removeprefix("ENGINE_READY "))["url"]


def test_port_zero_announces_a_listening_port():
    process = _launch("--port", "0")
    try:
        url = _announced_url(process.stdout.readline())
        port = int(re.search(r":(\d+)$", url).group(1))
        assert port != 0, f"port non résolu annoncé au frontend : {url}"
        assert _health(url)["status"] == "ok"
    finally:
        process.kill()
        process.wait(timeout=10)


def test_busy_port_fails_with_a_clear_message():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as busy:
        busy.bind(("127.0.0.1", 0))
        busy.listen()
        port = busy.getsockname()[1]
        process = _launch("--port", str(port))
        process.wait(timeout=60)
        stderr = process.stderr.read()
        process.stdout.close()
        process.stderr.close()
        assert process.returncode == 2, stderr
        assert "impossible d'écouter" in stderr, stderr
