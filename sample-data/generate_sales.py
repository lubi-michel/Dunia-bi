"""Génère sample-data/ventes.csv — jeu de ventes synthétique (démos + tests).

Usage : .venv/Scripts/python.exe sample-data/generate_sales.py
"""

from __future__ import annotations

import csv
import random
from datetime import date, timedelta
from pathlib import Path

OUT = Path(__file__).parent / "ventes.csv"

REGIONS = ["Île-de-France", "Auvergne-Rhône-Alpes", "Occitanie", "Bretagne", "Hauts-de-France"]
PRODUITS = [("Analytics Pro", 89.0), ("Analytics Lite", 29.0), ("Data Connect", 149.0), ("Studio Plus", 59.0)]
CANAUX = ["Web", "Partenaire", "Vente directe"]


def main() -> None:
    random.seed(42)
    start = date(2024, 1, 1)
    rows = []
    for day_offset in range(540):  # ~18 mois
        current = start + timedelta(days=day_offset)
        weekday_factor = 0.55 if current.weekday() >= 5 else 1.0
        season = 1.0 + 0.25 * ((current.month - 1) % 12) / 11
        for _ in range(random.randint(1, 4)):
            produit, prix = random.choice(PRODUITS)
            quantite = max(1, int(random.gauss(3, 1.4)))
            ca = round(prix * quantite * weekday_factor * season, 2)
            rows.append(
                {
                    "date": current.isoformat(),
                    "region": random.choice(REGIONS),
                    "produit": produit,
                    "canal": random.choice(CANAUX),
                    "quantite": quantite,
                    "prix_unitaire": prix,
                    "chiffre_affaires": ca,
                }
            )
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)
    print(f"{len(rows)} lignes ecrites -> {OUT}")


if __name__ == "__main__":
    main()
