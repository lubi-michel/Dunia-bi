#!/usr/bin/env node
/**
 * Enveloppe autour de la CLI Tauri.
 *
 * `npm run tauri dev` exige un sidecar (`bundle.externalBin`) que
 * `tauri-build` vérifie **avant** de compiler, alors qu'en développement le
 * noyau Rust lance de toute façon le Python du dépôt (`.venv`) en premier.
 * Construire un binaire de ~100 Mo pour lancer `dev` était donc inutile, et
 * faisait échouer la commande dès que PyInstaller n'y arrivait pas.
 *
 * Pour `dev` uniquement, on ajoute donc `--config src-tauri/tauri.dev.conf.json`
 * qui vide `bundle.externalBin` (JSON Merge Patch : les tableaux sont
 * remplacés en bloc). `build` et `bundle` gardent le sidecar complet.
 *
 * Usage : identique à la CLI Tauri.
 *   npm run tauri dev
 *   npm run tauri build
 *   npm run tauri dev -- --no-watch
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliDir = path.join(root, "node_modules", "@tauri-apps", "cli");
const devConf = path.join(root, "src-tauri", "tauri.dev.conf.json");

function cliEntry() {
  let entry = path.join(cliDir, "tauri.js");
  try {
    const pkg = JSON.parse(readFileSync(path.join(cliDir, "package.json"), "utf8"));
    const bin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.tauri;
    if (bin) entry = path.join(cliDir, bin);
  } catch {
    // package.json illisible : on garde le nom d'entrée habituel.
  }
  return entry;
}

const entry = cliEntry();
if (!existsSync(entry)) {
  console.error(`[tauri] CLI absente (${path.relative(root, entry)}) — lancez d'abord : npm install`);
  process.exit(1);
}

const args = process.argv.slice(2);
const isDev = args[0] === "dev";
const alreadyConfigured = args.some((arg) => arg === "--config" || arg === "-c" || arg.startsWith("--config="));

let finalArgs = args;
if (isDev && !alreadyConfigured && existsSync(devConf)) {
  console.log(`[tauri] dev : sidecar désactivé via ${path.relative(root, devConf)}`);
  finalArgs = ["dev", "--config", devConf, ...args.slice(1)];
}

const child = spawn(process.execPath, [entry, ...finalArgs], {
  cwd: root,
  stdio: "inherit",
  env: process.env,
});

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    if (!child.killed) child.kill(signal);
  });
}

child.on("exit", (code, signal) => process.exit(signal ? 1 : (code ?? 0)));
child.on("error", (err) => {
  console.error(`[tauri] lancement impossible : ${err.message}`);
  process.exit(1);
});
