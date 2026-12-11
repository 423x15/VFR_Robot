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

from serveur_mcp import formes, outils
from serveur_mcp.erreurs import ErreurMCP
from serveur_mcp.images import _plateau
from services import recettes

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
    try:
        source = _FICHIER.read_text(encoding="utf-8")
        return json.loads(source[source.index(_DEBUT) + len(_DEBUT):].rstrip().removesuffix(";"))
    except (OSError, ValueError) as e:
        raise RuntimeError("police.js must end with `export const POLICE = <strict JSON>;` (no trailing comma, nothing "
                           f"after the semicolon): {e}") from None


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


def ajouter_texte(ctx, id_: str, message: str, hauteur_mm: float = HAUTEUR_MM[2], u: float | None = None,
                  v: float | None = None, profil: dict | None = None) -> dict:
    """Écrit `message` sur la recette : un cordon par trait, un point de dosage par point, comme l'outil Text de l'Atelier.
    `u`, `v` = centre du texte (centre du plateau par défaut). Tout est ajouté d'un coup, ou rien."""
    if len(message) > LONGUEUR_MAX:
        raise ErreurMCP(f"The message is limited to {LONGUEUR_MAX} characters.")
    ecrit, inconnus = normaliser_message(message)
    ecrit = ecrit.strip("\n")                    # une ligne vide en début ou fin de message décalerait le centrage
    if not ecrit.strip():
        raise ErreurMCP("The message has nothing to draw." + (f" No letter shape for: {' '.join(inconnus)}" if inconnus else ""))
    hauteur = formes._borne(hauteur_mm, "hauteur_mm", HAUTEUR_MM[0], HAUTEUR_MM[1])
    profil_valide = formes.valider_reglages_cordon(profil, None, None)[0]
    taille = traits_texte(ecrit, (0.0, 0.0), hauteur)
    larg, haut = taille["largeur_mm"], taille["hauteur_mm"]
    plateau = _plateau(ctx)
    centre = (plateau[0] / 2, plateau[1] / 2) if plateau else (larg / 2, haut / 2)
    u = centre[0] if u is None else formes._borne(u, "u", -recettes.COORD_MAX, recettes.COORD_MAX)
    v = centre[1] if v is None else formes._borne(v, "v", -recettes.COORD_MAX, recettes.COORD_MAX)
    t = traits_texte(ecrit, (u - larg / 2, v - haut / 2), hauteur)
    tous = [p for trait in t["traits"] for p in trait] + t["points"]
    if any(abs(c) > recettes.COORD_MAX for p in tous for c in p):
        raise ErreurMCP(f"The text is out of reach (±{recettes.COORD_MAX:g} mm): choose a centre closer to the table.")
    if plateau and any(not (-1e-6 <= a <= plateau[0] + 1e-6 and -1e-6 <= b <= plateau[1] + 1e-6) for a, b in tous):
        raise ErreurMCP(f"The text is {larg:.0f} × {haut:.0f} mm: it does not fit the table at that position "
                        f"({plateau[0]:g} × {plateau[1]:g} mm). Use a smaller height, a shorter message or another centre.")
    etiquette = ecrit.replace("\n", " ")
    ids: list[str] = []

    def transformer(corps: dict) -> dict:
        if len(corps["elements"]) + len(t["traits"]) + len(t["points"]) > recettes.NB_ELEMENTS_MAX:
            raise ErreurMCP(f"A recipe holds at most {recettes.NB_ELEMENTS_MAX} elements: this text needs "
                            f"{len(t['traits']) + len(t['points'])} more.")
        numero = int(outils.prochain_id(corps["elements"])[1:])
        nouveaux = []
        for trait, lettre in zip(t["traits"], t["lettres"]):
            nouveaux.append(formes._cordon(f"e{numero + len(nouveaux)}", "libre", [[round(a, 3), round(b, 3)] for a, b in trait],
                                           {"texte": {"message": etiquette, "lettre": lettre}}, profil_valide, None, None))
        for a, b in t["points"]:
            nouveaux.append(formes.construire_element("point", {"x": round(a, 3), "y": round(b, 3)}, f"e{numero + len(nouveaux)}"))
        ids[:] = [e["id"] for e in nouveaux]
        corps["elements"] = [*corps["elements"], *nouveaux]
        return corps
    with outils._erreurs():
        r = recettes.mettre_a_jour(id_, transformer, ctx.dossier)
    return {"id": r["id"], "version": r["version"], "element_ids": ids, "nb_elements": len(r["elements"]), "message": ecrit,
            "inconnus": inconnus, "largeur_mm": larg, "hauteur_mm": haut, "centre": [u, v]}
