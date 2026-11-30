import path from "node:path";
import { readFileSync, existsSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Port du moteur Python local : le proxy et le lancement automatique lisent
// cette même valeur (le mode navigateur ne connaît que cette origine).
const ENGINE_PORT = 8747;
const ENGINE_ORIGIN = `http://127.0.0.1:${ENGINE_PORT}`;

// Le port est lu dans `build.devUrl` de tauri.conf.json : Tauri et Vite ne
// peuvent plus diverger, quelle que soit la valeur choisie pour devUrl.
function devPort(): number {
  const fallback = 3000;
  try {
    const conf = JSON.parse(
      readFileSync(path.resolve(__dirname, "src-tauri/tauri.conf.json"), "utf8"),
    );
    const devUrl = conf?.build?.devUrl;
    if (typeof devUrl === "string") {
      const port = Number(new URL(devUrl).port || 80);
      if (Number.isInteger(port) && port > 0 && port <= 65535) return port;
    }
  } catch {
    /* config absente ou illisible : on garde le port par défaut */
  }
  return fallback;
}

// --- Démarrage automatique du moteur Python ---------------------------------
// Équivalent, à la racine du projet, de :
//   set PYTHONPATH=python-engine
//   .venv\Scripts\python.exe -m dunia_engine.server --port 8747 --no-token

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Quelqu'un écoute-t-il déjà sur le port ? Toute réponse HTTP (même 401)
 * signale une instance existante : démarrage manuel, noyau Tauri, autre Vite.
 */
async function engineIsUp(): Promise<boolean> {
  try {
    await fetch(`${ENGINE_ORIGIN}/api/v1/health`, {
      signal: AbortSignal.timeout(1500),
    });
    return true;
  } catch {
    return false;
  }
}

/** Mêmes candidats que le noyau Rust : DUNIA_PYTHON, .venv, puis le PATH. */
function enginePython(): string {
  if (process.env.DUNIA_PYTHON) return process.env.DUNIA_PYTHON;
  const candidates = [
    path.join(__dirname, ".venv", "Scripts", "python.exe"),
    path.join(__dirname, ".venv", "bin", "python"),
    path.join(__dirname, ".venv", "bin", "python3"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return process.platform === "win32" ? "python" : "python3";
}

// Vite réévalue vite.config.ts quand on le modifie : l'état du processus
// enfant vit dans globalThis pour survivre à ce rechargement (sinon Ctrl+C
// laisserait un `python` orphelin).
type EngineRuntime = { child: ChildProcess | null; stopping: boolean; hooks: boolean };

function engineRuntime(): EngineRuntime {
  const holder = globalThis as typeof globalThis & { __duniaEngine?: EngineRuntime };
  holder.__duniaEngine ??= { child: null, stopping: false, hooks: false };
  return holder.__duniaEngine;
}

/** Arrête le moteur enfant (Ctrl+C, fermeture de Vite, redémarrage). */
function stopEngine(): void {
  const runtime = engineRuntime();
  runtime.stopping = true;
  if (runtime.child && runtime.child.exitCode === null) runtime.child.kill();
  runtime.child = null;
}

async function startEngine(): Promise<void> {
  const runtime = engineRuntime();
  if (await engineIsUp()) {
    console.log(`[engine] déjà en écoute sur ${ENGINE_ORIGIN} — démarrage ignoré`);
    return;
  }
  const python = enginePython();
  const env = {
    ...process.env,
    PYTHONPATH: [path.join(__dirname, "python-engine"), process.env.PYTHONPATH]
      .filter(Boolean)
      .join(path.delimiter),
  };
  console.log(`[engine] démarrage : ${python} -m dunia_engine.server --port ${ENGINE_PORT} --no-token`);
  const child = spawn(
    python,
    ["-m", "dunia_engine.server", "--port", String(ENGINE_PORT), "--no-token"],
    { cwd: __dirname, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
  );
  runtime.child = child;

  const forward = (stream: NodeJS.ReadableStream | null, write: (line: string) => void) => {
    stream?.on("data", (chunk: Buffer) => {
      for (const line of chunk.toString("utf8").split(/\r?\n/)) {
        if (line.trim()) write(line);
      }
    });
  };
  forward(child.stdout, (line) => console.log(`[engine] ${line}`));
  forward(child.stderr, (line) => console.error(`[engine] ${line}`));

  child.on("error", (err: Error) => {
    console.error(`[engine] lancement impossible (${python}) : ${err.message}`);
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      console.error(
        "[engine] Python introuvable : créez .venv (python -m venv .venv) ou définissez DUNIA_PYTHON",
      );
    }
    if (runtime.child === child) runtime.child = null;
  });
  child.on("exit", (code, signal) => {
    if (!runtime.stopping) {
      console.error(`[engine] processus terminé (${signal ?? `code ${code}`})`);
    }
    if (runtime.child === child) runtime.child = null;
  });

  // import pandas + uvicorn ≈ 2-5 s : on attend la réponse health (30 s max).
  for (let attempt = 0; attempt < 60 && runtime.child === child; attempt += 1) {
    await sleep(500);
    if (await engineIsUp()) {
      console.log(`[engine] prêt sur ${ENGINE_ORIGIN}`);
      return;
    }
  }
  if (runtime.child === child) {
    console.error(`[engine] aucune réponse sur ${ENGINE_ORIGIN} après 30 s (voir messages ci-dessus)`);
  }
}

function enginePlugin(): Plugin {
  const runtime = engineRuntime();
  return {
    name: "dunia-engine-local",
    configureServer() {
      if (!runtime.hooks) {
        runtime.hooks = true;
        process.on("exit", stopEngine);
        // Vite n'a pas de nettoyage à faire : on tue le moteur puis on sort.
        const bail = (code: number) => {
          stopEngine();
          process.exit(code);
        };
        process.on("SIGINT", () => bail(130));
        process.on("SIGTERM", () => bail(143));
        process.on("SIGHUP", () => bail(129));
      }
      void startEngine();
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [enginePlugin(), react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  clearScreen: false,
  server: {
    port: devPort(),
    strictPort: true,
    // Le moteur local est joignable via le même origine que la page :
    // le preview navigateur fonctionne même quand 127.0.0.1 ne désigne pas la VM.
    proxy: {
      "/api": {
        target: ENGINE_ORIGIN,
        changeOrigin: true,
      },
    },
    watch: {
      ignored: ["**/src-tauri/**", "**/python-engine/**", "**/.venv/**", "**/.dunia/**"],
    },
  },
  build: {
    target: "es2022",
    outDir: "dist",
  },
});
