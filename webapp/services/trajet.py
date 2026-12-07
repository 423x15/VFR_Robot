"""Trajet complet d'un dessin sur pièce (pur), pour l'animation : mêmes points et même ordre que `executer_projet`.

Hauteurs `h` : au-dessus du plateau (Z+ du robot fait descendre, ici h monte). Indépendant du réglage de hauteur.
Le trajet depuis et vers 0/0/0 n'y figure pas.
"""
from __future__ import annotations

import math

from services.aiguille import Aiguille
from services.relief import Relief
from services.trajectoire_relief import geometrie


def _troncon(genre: str, element: int, points: list, raisons: list, vitesse: float | None = None,
             duree: float | None = None) -> dict:
    if duree is None:
        duree = sum(math.dist(a, b) for a, b in zip(points, points[1:])) / vitesse
    return {"type": genre, "element": element, "points": [list(p) for p in points], "raisons": raisons, "duree_s": duree}


def _ecarts(e: dict, points: list) -> list[float]:
    from services.trajectoire import interpoler_tensions
    if e.get("hauteurs_mm") and e["type"] == "cordon":
        return interpoler_tensions(e["hauteurs_mm"], [tuple(p) for p in e["points"]], points)
    return [float(e.get("hauteur_mm") or 0.0)] * len(points)


def construire(elements: list[dict], relief: Relief, marge: float, aiguille: Aiguille, v_approche: float,
               calculer=geometrie) -> list[dict]:
    """Tronçons `travel` · `descend` · `dose` / `dwell` · `lift` de chaque élément, dans l'ordre d'exécution."""
    haut = relief.hauteur_max + marge
    sortie: list[dict] = []
    for k, e in enumerate(elements, start=1):
        points, h, _, raisons = calculer(e, relief, aiguille)
        ecarts = _ecarts(e, points)                      # pointe à l'écart voulu au-dessus de la surface (0 : sur la surface)
        trace = [(u, v, z + ec) for (u, v), z, ec in zip(points, h, ecarts)]
        debut, fin = (*points[0], haut), (*points[-1], haut)
        if sortie:
            sortie.append(_troncon("travel", k, [sortie[-1]["points"][-1], debut], [None, None], v_approche))
        sortie.append(_troncon("descend", k, [debut, trace[0]], [None, raisons[0]], v_approche))
        if e["type"] == "point":
            sortie.append(_troncon("dwell", k, [trace[0], trace[0]], [raisons[0]] * 2, duree=e["duree_s"]))
        else:
            sortie.append(_troncon("dose", k, trace, raisons, e["vitesse_mm_s"]))
        sortie.append(_troncon("lift", k, [trace[-1], fin], [raisons[-1], None], v_approche))
    return sortie
