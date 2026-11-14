#!/usr/bin/env python3
"""Génère src-tauri/icons/icon.ico (+ icon.png) à partir du logo SVG.

Aucune dépendance externe : le tracé du SVG (commandes M/L/H/V/C/Z, absolues
et relatives) est aplati en polygone, rastérisé avec un sur-échantillonnage
4x4, puis emballé en ICO (une image PNG 32 bits par taille).

Par défaut le logo blanc est posé sur une tuile marine arrondie : il reste
lisible sur une barre des tâches sombre (Windows 11) comme sur un thème clair.
`--flat` produit le logo seul, sur fond transparent.

Usage :
    .venv\\Scripts\\python.exe scripts/make_icon.py          (Windows)
    .venv/bin/python scripts/make_icon.py --flat            (logo seul)
"""

from __future__ import annotations

import re
import struct
import sys
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "src-tauri" / "icons"
PUBLIC_DIR = ROOT / "public"
LOGO = OUT_DIR / "dunia-favicon-white.svg"
SIZES = [16, 24, 32, 48, 64, 128, 256]

BG = (20, 33, 61)  # tuile marine
LOGO_FILL = (255, 255, 255)  # le favicon est blanc
MARK_RATIO = 0.62  # hauteur du logo par rapport à l'icône
TILE_RADIUS = 0.20
SUPERSAMPLE = 4
CURVE_STEPS = 24

TOKEN_RE = re.compile(r"[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")


def read_logo(path: Path = LOGO) -> tuple[str, float, float]:
    """Extrait le tracé et le viewBox du SVG."""
    if not path.exists():
        raise SystemExit(f"Logo introuvable : {path}")
    svg = path.read_text(encoding="utf-8")
    view = re.search(r'viewBox="([^"]+)"', svg)
    data = re.search(r'\sd="([^"]+)"', svg)
    if not view or not data:
        raise SystemExit(f"{path} : attribut viewBox ou d introuvable")
    _, _, width, height = (float(value) for value in view.group(1).replace(",", " ").split())
    return data.group(1), width, height


def flatten_path(d: str, steps: int = CURVE_STEPS) -> list[tuple[float, float]]:
    """Convertit le tracé en polygone (les courbes sont échantillonnées)."""
    tokens = TOKEN_RE.findall(d)
    points: list[tuple[float, float]] = []
    index = 0
    command = ""
    cx = cy = 0.0
    start = (0.0, 0.0)

    def number() -> float:
        nonlocal index
        value = float(tokens[index])
        index += 1
        return value

    while index < len(tokens):
        if tokens[index].isalpha():
            command = tokens[index]
            index += 1
            if command in "Zz":
                points.append(start)
                cx, cy = start
                continue

        if command in "Mm":
            x, y = number(), number()
            if command == "m":
                x, y = cx + x, cy + y
            cx, cy = x, y
            start = (x, y)
            points.append((x, y))
            command = "L" if command == "M" else "l"
        elif command in "Ll":
            x, y = number(), number()
            if command == "l":
                x, y = cx + x, cy + y
            cx, cy = x, y
            points.append((x, y))
        elif command in "Hh":
            x = number()
            cx = cx + x if command == "h" else x
            points.append((cx, cy))
        elif command in "Vv":
            y = number()
            cy = cy + y if command == "v" else y
            points.append((cx, cy))
        elif command in "Cc":
            x1, y1, x2, y2, x, y = (number() for _ in range(6))
            if command == "c":
                x1, y1 = x1 + cx, y1 + cy
                x2, y2 = x2 + cx, y2 + cy
                x, y = x + cx, y + cy
            x0, y0 = cx, cy
            for step in range(1, steps + 1):
                u = step / steps
                v = 1.0 - u
                points.append(
                    (
                        v * v * v * x0 + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u * x,
                        v * v * v * y0 + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * y,
                    )
                )
            cx, cy = x, y
        else:
            raise SystemExit(f"commande SVG non gérée : {command!r}")

    if len(points) < 3:
        raise SystemExit("tracé SVG trop court")
    return points


def place(
    points: list[tuple[float, float]], view_w: float, view_h: float, size: int
) -> list[tuple[float, float]]:
    """Centre le logo dans l'icône, à la taille demandée."""
    scale = MARK_RATIO * size / view_h
    offset_x = (size - view_w * scale) / 2
    offset_y = (size - view_h * scale) / 2
    return [(x * scale + offset_x, y * scale + offset_y) for x, y in points]


def spans_at(polygon: list[tuple[float, float]], y: float) -> list[tuple[float, float]]:
    """Intervalles horizontaux intérieurs au polygone, pour une ligne donnée."""
    crossings: list[float] = []
    count = len(polygon)
    for i in range(count):
        x0, y0 = polygon[i]
        x1, y1 = polygon[(i + 1) % count]
        if y0 == y1:
            continue
        if (y0 <= y < y1) or (y1 <= y < y0):
            crossings.append(x0 + (y - y0) / (y1 - y0) * (x1 - x0))
    crossings.sort()
    return list(zip(crossings[0::2], crossings[1::2]))


def in_rounded_square(x: float, y: float, size: float, radius: float) -> bool:
    if not (0.0 <= x <= size and 0.0 <= y <= size):
        return False
    cx = min(max(x, radius), size - radius)
    cy = min(max(y, radius), size - radius)
    dx, dy = x - cx, y - cy
    return dx * dx + dy * dy <= radius * radius


def render(size: int, polygon: list[tuple[float, float]], tile: bool) -> bytes:
    """Image RGBA (une ligne par pixel, filtre PNG 0)."""
    radius = TILE_RADIUS * size
    step = 1.0 / SUPERSAMPLE
    row_spans = [
        [spans_at(polygon, py + (sy + 0.5) * step) for sy in range(SUPERSAMPLE)]
        for py in range(size)
    ]

    samples = SUPERSAMPLE * SUPERSAMPLE
    rows: list[bytes] = []
    for py in range(size):
        row = bytearray()
        for px in range(size):
            hits_tile = 0
            hits_mark = 0
            for sy in range(SUPERSAMPLE):
                y = py + (sy + 0.5) * step
                spans = row_spans[py][sy]
                for sx in range(SUPERSAMPLE):
                    x = px + (sx + 0.5) * step
                    if tile and in_rounded_square(x, y, size, radius):
                        hits_tile += 1
                    for x0, x1 in spans:
                        if x0 <= x <= x1:
                            hits_mark += 1
                            break
            alpha_tile = hits_tile / samples
            alpha_mark = hits_mark / samples
            alpha = alpha_tile * (1 - alpha_mark) + alpha_mark
            if alpha <= 0:
                row += b"\x00\x00\x00\x00"
                continue
            channels = [
                (BG[c] * alpha_tile * (1 - alpha_mark) + LOGO_FILL[c] * alpha_mark) / alpha
                for c in range(3)
            ]
            row += bytes(
                (
                    min(255, round(channels[0])),
                    min(255, round(channels[1])),
                    min(255, round(channels[2])),
                    min(255, round(alpha * 255)),
                )
            )
        rows.append(bytes(row))
    return b"".join(b"\x00" + row for row in rows)


def png_bytes(size: int, pixels: bytes) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(pixels, 9))
        + chunk(b"IEND", b"")
    )


def bmp_bytes(size: int, filtered_pixels: bytes) -> bytes:
    """Entrée ICO classique : DIB 32 bits + masque AND, lignes de bas en haut.

    Les entrées PNG sont valides pour Windows, mais pas forcément pour l'outil
    qui construit le MSI (WiX) ; le format BMP est celui que produit
    `tauri icon`, donc celui que l'empaquetage sait relire.
    """
    stride = 4 * size + 1  # un octet de filtre PNG par ligne, toujours 0
    rows = [filtered_pixels[i * stride + 1 : (i + 1) * stride] for i in range(size)]

    header = struct.pack("<IiiHHIIiiII", 40, size, size * 2, 1, 32, 0, size * size * 4, 0, 0, 0, 0)
    body = bytearray()
    for row in reversed(rows):
        for x in range(size):
            r, g, b, a = row[4 * x : 4 * x + 4]
            body += bytes((b, g, r, a))

    # Masque : 1 bit par pixel, lignes alignées sur 4 octets, tout à zéro car
    # la couche alpha du DIB suffit.
    mask_row = ((size + 31) // 32) * 4
    return header + bytes(body) + b"\x00" * (mask_row * size)


def ico_bytes(images: list[tuple[int, bytes]]) -> bytes:
    header = struct.pack("<HHH", 0, 1, len(images))
    entries = b""
    payload = b""
    offset = 6 + 16 * len(images)
    for size, blob in images:
        side = 0 if size >= 256 else size
        entries += struct.pack("<BBBBHHII", side, side, 0, 0, 1, 32, len(blob), offset)
        offset += len(blob)
        payload += blob
    return header + entries + payload


def favicon_svg(path_d: str, view_w: float, view_h: float, size: int = 64) -> str:
    """Favicon web : le logo blanc sur la même tuile marine que l'icône.

    Le tracé seul serait invisible dans un onglet clair, d'où la tuile.
    """
    scale = MARK_RATIO * size / view_h
    offset_x = (size - view_w * scale) / 2
    offset_y = (size - view_h * scale) / 2
    radius = round(TILE_RADIUS * size, 2)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" '
        f'role="img" aria-label="DUNIA BI">\n'
        f'  <rect width="{size}" height="{size}" rx="{radius}" fill="#14213d"/>\n'
        f'  <g transform="translate({offset_x:.3f} {offset_y:.3f}) scale({scale:.5f})">\n'
        f'    <path d="{path_d}" fill="#ffffff"/>\n'
        f'  </g>\n'
        f'</svg>\n'
    )


def main() -> None:
    flat = "--flat" in sys.argv[1:]
    path, view_w, view_h = read_logo()
    outline = flatten_path(path)

    images: list[tuple[int, bytes]] = []
    for size in SIZES:
        pixels = render(size, place(outline, view_w, view_h, size), tile=not flat)
        images.append((size, bmp_bytes(size, pixels)))

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    ico = OUT_DIR / "icon.ico"
    png = OUT_DIR / "icon.png"
    ico.write_bytes(ico_bytes(images))
    # L'aperçu PNG reste un vrai PNG (tuile 256 px).
    png.write_bytes(
        png_bytes(256, render(256, place(outline, view_w, view_h, 256), tile=not flat))
    )

    PUBLIC_DIR.mkdir(parents=True, exist_ok=True)
    favicon = PUBLIC_DIR / "favicon.svg"
    favicon.write_text(favicon_svg(path, view_w, view_h), encoding="utf-8")

    print(f"ICO  : {ico} ({ico.stat().st_size} octets, tailles {SIZES})")
    print(f"FAVICON : {favicon} ({favicon.stat().st_size} octets)")
    print(f"PNG  : {png} ({png.stat().st_size} octets, 256x256, {'logo seul' if flat else 'tuile marine'})")


if __name__ == "__main__":
    main()
