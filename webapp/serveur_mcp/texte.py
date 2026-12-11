"""Texte du MCP : les mêmes lettres que l'outil Text de l'Atelier (`front/js/pages/atelier/texte.js`).

La police est lue dans `front/js/pages/atelier/police.js` (une seule copie, partagée avec l'Atelier) ; la mise en page est
portée ici, et `tests/fixtures/texte-parite.json` (produit par le JavaScript) vérifie que les deux donnent les mêmes tracés.
Unités de la police : hauteur des capitales = 10, ligne de base y = 0, y vers le HAUT. Repère du plateau : v vers l'avant.
"""
from __future__ import annotations

import json
import math
import unicodedata
from functools import lru_cache
from pathlib import Path

HAUTEUR_MM = (5.0, 200.0, 30.0)        # min, max, défaut (= HAUTEUR_LETTRE_MM de texte.js)
LONGUEUR_MAX = 80
PAS_ARC_DEG = 10
ECART_LETTRES = 2.5
LARGEUR_ESPACE = 5
INTERLIGNE = 16
_FICHIER = Path(__file__).resolve().parents[1] / "front" / "js" / "pages" / "atelier" / "police.js"
_DEBUT = "\nexport const POLICE = "      # en début de ligne : l'en-tête du fichier cite la même phrase


@lru_cache(maxsize=1)
def police() -> dict:
    """{caractère: [largeur, [trait, …]]} ; un trait = points [x, y], {"arc": [...]} ou {"point": [x, y]}."""
    source = _FICHIER.read_text(encoding="utf-8")
    return json.loads(source[source.index(_DEBUT) + len(_DEBUT):].rstrip().removesuffix(";"))


def normaliser_message(brut: str) -> tuple[str, list[str]]:
    """Capitales classiques : minuscules en capitales, accents retirés, retours à la ligne gardés. Renvoie (texte, caractères
    sans dessin, retirés)."""
    sans_accents = "".join(c for c in unicodedata.normalize("NFD", brut.replace("\r\n", "\n").replace("\r", "\n"))
                           if not unicodedata.combining(c)).upper()
    glyphes, texte, inconnus = police(), "", []
    for c in sans_accents:
        if c in (" ", "\n") or c in glyphes:
            texte += c
        elif c not in inconnus:
            inconnus.append(c)
    return texte, inconnus


def _polyligne(trait: list) -> list[list[float]]:
    pts: list[list[float]] = []

    def pousser(p):
        if not pts or math.hypot(p[0] - pts[-1][0], p[1] - pts[-1][1]) > 1e-6:
            pts.append(p)

    for m in trait:
        if isinstance(m, list):
            pousser(m)
            continue
        cx, cy, rx, ry, a0, a1 = m["arc"]
        n = max(2, math.ceil(abs(a1 - a0) / PAS_ARC_DEG))
        for i in range(n + 1):
            a = math.radians(a0 + (a1 - a0) * i / n)
            pousser([cx + rx * math.cos(a), cy + ry * math.sin(a)])
    return pts


def traits_texte(message: str, origine: tuple[float, float], hauteur_mm: float) -> dict:
    """Message -> traits et points en repère plateau ; `origine` = coin haut-gauche. Mêmes clés que `traitsTexte` (JS)."""
    texte, _ = normaliser_message(message)
    k = hauteur_mm / 10
    glyphes = police()
    traits, lettres, points, lettres_points = [], [], [], []
    largeur, nb_lignes = 0.0, 0
    for i_ligne, ligne in enumerate(texte.split("\n")):
        nb_lignes += 1
        x, larg = 0.0, 0.0

        def vers(g, i_ligne=i_ligne):
            return [origine[0] + (x + g[0]) * k, origine[1] + (10 - g[1] + i_ligne * INTERLIGNE) * k]

        for c in ligne:
            if c == " ":
                x += LARGEUR_ESPACE + ECART_LETTRES
                continue
            l, liste = glyphes[c]
            for t in liste:
                if isinstance(t, dict) and "point" in t:
                    points.append(vers(t["point"]))
                    lettres_points.append(c)
                    continue
                traits.append([vers(p) for p in _polyligne(t)])
                lettres.append(c)
            larg = x + l
            x += l + ECART_LETTRES
        largeur = max(largeur, larg)
    return {"traits": traits, "lettres": lettres, "points": points, "lettresPoints": lettres_points,
            "largeur_mm": largeur * k, "hauteur_mm": (10 + (nb_lignes - 1) * INTERLIGNE) * k if nb_lignes else 0}
