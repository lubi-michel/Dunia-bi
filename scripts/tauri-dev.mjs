/**
 * Lancé par Tauri (`beforeDevCommand`), ce script lit `build.devUrl` dans
 * `src-tauri/tauri.conf.json` et démarre Vite sur **ce** port-là.
 *
 * Le port n'est donc plus dupliqué entre deux fichiers : Tauri et Vite
 * partagent toujours la même valeur, quel que soit l'endroit modifié.
 */
import { spawn } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const confPath = path.join(root, "src-tauri", "tauri.conf.json");

const FALLBACK_PORT = 3000;

function devPort() {
  if (!existsSync(confPath)) {
    console.error(`[dev] introuvable : ${confPath} — port par défaut ${FALLBACK_PORT}`);
    return FALLBACK_PORT;
  }
  try {
    const conf = JSON.parse(readFileSync(confPath, "utf8"));
    const devUrl = conf?.build?.devUrl;
    if (typeof devUrl !== "string") throw new Error("build.devUrl absent");
    const { port } = new URL(devUrl);
    const parsed = Number(port || 80);
    if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
      throw new Error(`port invalide dans devUrl : ${devUrl}`);
    }
    return parsed;
  } catch (err) {
    console.error(`[dev] devUrl illisible (${err.message}) — port par défaut ${FALLBACK_PORT}`);
    return FALLBACK_PORT;
  }
}

const port = devPort();
const viteBin = path.join(root, "node_modules", "vite", "bin", "vite.js");

if (!existsSync(viteBin)) {
  console.error(`[dev] Vite absent (${viteBin}) — lancez d'abord : npm install`);
  process.exit(1);
}

console.log(`[dev] devUrl demande le port ${port} → démarrage de Vite sur ce port`);
// Arguments supplémentaires transmis à Vite (ex. --host 0.0.0.0) ; le port
// reste piloté par devUrl, quoi qu'il arrive.
const extraArgs = process.argv.slice(2);
const child = spawn(
  process.execPath,
  [viteBin, ...extraArgs, "--port", String(port), "--strictPort"],
  { cwd: root, stdio: "inherit", env: process.env },
);

// Tauri arrête `beforeDevCommand` en envoyant ces signaux : on les relaye.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    if (!child.killed) child.kill(signal);
  });
}

child.on("exit", (code, signal) => {
  process.exit(signal ? 1 : (code ?? 0));
});
child.on("error", (err) => {
  console.error(`[dev] impossible de lancer Vite : ${err.message}`);
  process.exit(1);
});
