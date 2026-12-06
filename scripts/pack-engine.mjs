#!/usr/bin/env node
/**
 * Empaquette le moteur Python en exécutable autonome (PyInstaller) et le
 * dépose là où Tauri attend un sidecar :
 *
 *   src-tauri/binaries/dunia-engine-<triple-cible>[.exe]
 *
 * Le nom suffixé par le triple est imposé par `bundle.externalBin` ; Tauri le
 * copie ensuite à côté de l'exécutable de l'application, sous le nom
 * `dunia-engine[.exe]`, et c'est ce chemin que le noyau Rust essaie en premier.
 *
 * Usage :
 *   node scripts/pack-engine.mjs                 # build complet
 *   node scripts/pack-engine.mjs --if-missing     # ne fait rien si déjà présent
 *   node scripts/pack-engine.mjs --force          # reconstruit toujours
 *   node scripts/pack-engine.mjs --target-triple=aarch64-apple-darwin
 *
 * Prérequis : PyInstaller dans l'interpréteur utilisé
 *   .venv\Scripts\python.exe -m pip install pyinstaller
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entry = path.join(root, "python-engine", "engine_entry.py");
const outDir = path.join(root, "src-tauri", "binaries");

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name, fallback) => {
  const hit = args.find((arg) => arg.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

/** Triple cible de la machine courante (mêmes valeurs que Rust/Tauri). */
function targetTriple() {
  const explicit = option("target-triple", null);
  if (explicit) return explicit;
  const { platform, arch } = process;
  if (platform === "win32") {
    if (arch === "arm64") return "aarch64-pc-windows-msvc";
    if (arch === "ia32") return "i686-pc-windows-msvc";
    return "x86_64-pc-windows-msvc";
  }
  if (platform === "darwin") {
    return arch === "arm64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin";
  }
  return arch === "arm64" ? "aarch64-unknown-linux-gnu" : "x86_64-unknown-linux-gnu";
}

/** Mêmes candidats que le noyau Rust : DUNIA_PYTHON, .venv, puis le PATH. */
function pythonExecutable() {
  if (process.env.DUNIA_PYTHON) return process.env.DUNIA_PYTHON;
  const candidates = [
    path.join(root, ".venv", "Scripts", "python.exe"),
    path.join(root, ".venv", "bin", "python"),
    path.join(root, ".venv", "bin", "python3"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return process.platform === "win32" ? "python" : "python3";
}

const triple = targetTriple();
const suffix = process.platform === "win32" ? ".exe" : "";
const binary = path.join(outDir, `dunia-engine-${triple}${suffix}`);

if (existsSync(binary) && !flag("force")) {
  if (flag("if-missing")) {
    console.log(`[pack] sidecar déjà présent : ${path.relative(root, binary)}`);
    process.exit(0);
  }
  // Sans --force, un second appel sans --if-missing reste utile en CI : on
  // reconstruit, c'est le comportement attendu d'une commande de build.
}

const python = pythonExecutable();
const pyinstallerVersion = () =>
  spawnSync(python, ["-c", "import PyInstaller; print(PyInstaller.__version__)"], {
    encoding: "utf8",
  });

let probe = pyinstallerVersion();
if (probe.status !== 0) {
  // `tauri-build` refuse de compiler quand `externalBin` pointe vers un fichier
  // absent, y compris en développement : le sidecar doit donc exister. On
  // installe l'outil de build à la demande (une seule fois) plutôt que de
  // laisser échouer cargo avec un message obscur.
  if (!process.env.DUNIA_PACK_NO_INSTALL) {
    console.log(`[pack] PyInstaller absent de ${python} — installation…`);
    const install = spawnSync(python, ["-m", "pip", "install", "--quiet", "pyinstaller"], {
      stdio: "inherit",
    });
    if (install.status === 0) probe = pyinstallerVersion();
  }
}
if (probe.status !== 0) {
  console.error(
    [
      "[pack] PyInstaller est requis pour construire le sidecar du moteur.",
      `        interpréteur : ${python}`,
      `        installez-le : ${python} -m pip install pyinstaller`,
    ].join("\n"),
  );
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
const work = path.join(root, "src-tauri", ".pyinstaller");
rmSync(work, { recursive: true, force: true });
// Recréé tout de suite : le journal d'échec est écrit ici même si PyInstaller
// n'a rien eu le temps de produire.
mkdirSync(work, { recursive: true });

console.log(`[pack] cible ${triple} — PyInstaller ${probe.stdout.trim()} via ${python}`);
console.log("[pack] construction du sidecar : plusieurs minutes, journal ci-dessous");

// La sortie de PyInstaller est retransmise en direct *et* conservée : sans
// cela, l'erreur réelle défile au milieu de centaines de lignes de hooks et
// il ne reste que « échec de PyInstaller », inexploitable.
const logPath = path.join(work, "pack.log");
let transcript = "";
const build = spawn(
  python,
  [
    "-m",
    "PyInstaller",
    "--noconfirm",
    "--clean",
    "--onefile",
    "--name",
    "dunia-engine",
    "--paths",
    path.join(root, "python-engine"),
    "--distpath",
    path.join(work, "dist"),
    "--workpath",
    path.join(work, "build"),
    "--specpath",
    work,
    // uvicorn charge ses implémentations par nom (AUTO) : sans cela le binaire
    // démarre puis échoue à l'import du serveur.
    "--collect-submodules",
    "uvicorn",
    entry,
  ],
  { cwd: root, stdio: ["inherit", "pipe", "pipe"] },
);

const forward = (stream, sink) =>
  stream.on("data", (chunk) => {
    transcript += chunk.toString("utf8");
    sink.write(chunk);
  });
forward(build.stdout, process.stdout);
forward(build.stderr, process.stderr);

const status = await new Promise((resolve) => {
  build.on("close", (code) => resolve(code ?? 1));
  build.on("error", (err) => {
    transcript += `\n[pack] ${err.message}\n`;
    resolve(1);
  });
});
writeFileSync(logPath, transcript);

if (status !== 0) {
  const tail = transcript.split(/\r?\n/).filter(Boolean).slice(-40).join("\n");
  console.error("\n[pack] échec de PyInstaller. Dernières lignes :\n");
  console.error(tail);
  console.error(`\n[pack] journal complet : ${path.relative(root, logPath)}`);
  process.exit(status);
}

const produced = path.join(work, "dist", `dunia-engine${suffix}`);
if (!existsSync(produced)) {
  console.error(`[pack] binaire attendu absent : ${produced}`);
  process.exit(1);
}

rmSync(binary, { force: true });
renameSync(produced, binary);
const size = statSync(binary).size;
console.log(
  `[pack] sidecar prêt : ${path.relative(root, binary)} (${(size / 1024 / 1024).toFixed(1)} Mo)`,
);
console.log("[pack] construisez l'application : npm run tauri build");
