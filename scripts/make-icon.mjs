#!/usr/bin/env node
/**
 * Garantit la présence de `src-tauri/icons/icon.ico` et `icon.png`.
 *
 * `tauri-build` refuse de compiler et le bundler Windows refuse d'empaqueter
 * sans `.ico` (« Couldn't find a .ico icon »), or le dossier d'icônes n'est pas
 * toujours présent (clone neuf, nettoyage). On le régénère donc à la demande,
 * avant chaque build, depuis le dessin de `scripts/make_icon.py`.
 *
 * Usage :
 *   node scripts/make-icon.mjs            # ne fait rien si les deux fichiers existent
 *   node scripts/make-icon.mjs --force    # régénère
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const iconsDir = path.join(root, "src-tauri", "icons");
const ico = path.join(iconsDir, "icon.ico");
const png = path.join(iconsDir, "icon.png");
const svg = path.join(iconsDir, "dunia-favicon-white.svg");
const favicon = path.join(root, "public", "favicon.svg");

// Un nouveau logo doit se propager : on régénère aussi quand le SVG est plus
// récent que l'icône compilée.
const stale =
  existsSync(ico) && existsSync(svg) && statSync(svg).mtimeMs > statSync(ico).mtimeMs;

/**
 * Vérifie qu'un fichier est un vrai ICO exploitable par le bundler Windows.
 *
 * Un PNG renommé en `.ico`, un fichier tronqué ou un ICO sans image 256 px
 * (exigée par Windows pour les grandes icônes) font échouer l'empaquetage.
 * Le bundler ne le dit pas clairement : « Couldn't find a .ico icon ». On
 * préfère régénérer plutôt que faire confiance à la seule présence du fichier.
 */
function icoIsUsable(file) {
  try {
    const buffer = readFileSync(file);
    if (buffer.length < 6 + 16) return false;
    // ICONDIR : reserved = 0, type = 1 (icône), count > 0
    if (buffer.readUInt16LE(0) !== 0 || buffer.readUInt16LE(2) !== 1) return false;
    const count = buffer.readUInt16LE(4);
    if (count === 0 || buffer.length < 6 + 16 * count) return false;

    let largest = 0;
    for (let index = 0; index < count; index += 1) {
      const entry = 6 + 16 * index;
      const width = buffer[entry];
      const height = buffer[entry + 1];
      const planes = buffer.readUInt16LE(entry + 4);
      const bits = buffer.readUInt16LE(entry + 6);
      const size = buffer.readUInt32LE(entry + 8);
      const offset = buffer.readUInt32LE(entry + 12);
      // 0 encodes 256 px dans l'annuaire ICO.
      const side = width === 0 ? 256 : width;
      if (width !== height || planes !== 1 || bits !== 32) return false;
      if (size === 0 || offset + size > buffer.length) return false;
      if (side > largest) largest = side;
    }
    return largest >= 256;
  } catch {
    return false;
  }
}

if (process.argv.includes("--force") || stale || !existsSync(png) || !existsSync(favicon) || !icoIsUsable(ico)) {
  // Mêmes candidats que le noyau Rust et le build du sidecar.
  const candidates = [
    process.env.DUNIA_PYTHON,
    path.join(root, ".venv", "Scripts", "python.exe"),
    path.join(root, ".venv", "bin", "python"),
    path.join(root, ".venv", "bin", "python3"),
  ].filter(Boolean);
  const python =
    candidates.find((candidate) => existsSync(candidate)) ??
    (process.platform === "win32" ? "python" : "python3");

  const result = spawnSync(python, [path.join(root, "scripts", "make_icon.py")], {
    cwd: root,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    console.error(
      `[icons] échec de la génération (interpréteur : ${python}). ` +
        "Tauri exige src-tauri/icons/icon.ico pour empaqueter sous Windows.",
    );
    process.exit(result.status ?? 1);
  }

  if (!icoIsUsable(ico)) {
    console.error(`[icons] ICO invalide après génération : ${ico}`);
    process.exit(1);
  }
} else {
  console.log("[icons] déjà présentes : src-tauri/icons/icon.ico + icon.png");}
