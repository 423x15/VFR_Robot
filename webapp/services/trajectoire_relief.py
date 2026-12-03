"""Projet avec pièce : chaque élément du dessin devient un chemin dont le Z suit le relief, ou un refus (rien ne bouge).

Z+ fait descendre. `z0` = Z enregistré avec la pointe au-dessus du point le plus haut, à l'écart de dosage voulu ;
partout ensuite Z = z0 + (H_max - H). La largeur de l'aiguille ne se déduit pas d'une hauteur : valeurs fixes prudentes.
"""
from __future__ import annotations

import math

from services.relief import Relief
from services.trajectoire import interpoler_tensions

RAYON_POINTE_MM = 0.5
RAYON_CORPS_MM = 5.0
LONGUEUR_LIBRE_MM = 10.0        # le corps de l'aiguille commence à cette distance au-dessus de la pointe
PENTE_MAX_DEG = 60.0
PAS_MM = 0.5
_SOUS_PAS = (0.25, 0.5, 0.75)   # contrôles entre deux points : le BORD de la pointe peut toucher une petite marche
_RAYON_CONTROLE_MM = RAYON_POINTE_MM + PAS_MM / 8                # couvre aussi l'entre-deux des contrôles
_ECART_ADMIS_MM = 0.05

RAIDE = "too steep here"
CORPS = "the needle body would hit the part"
TROP_HAUT = "the part is too tall for this height setting"
COURSE = "height out of robot travel"


def densifier(points: list[tuple[float, float]], pas: float = PAS_MM) -> list[tuple[float, float]]:
    """Points espacés d'au plus `pas`, les sommets dessinés étant conservés."""
    sortie = [tuple(points[0])]
    for a, b in zip(points, points[1:]):
        n = math.ceil(math.dist(a, b) / pas - 1e-9)
        sortie += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(1, n)]
        if n > 0:
            sortie.append(tuple(b))
    return sortie


def profil(points: list[tuple[float, float]], relief: Relief) -> tuple[list[float], list[dict]]:
    """Hauteur vue par la pointe en chaque point, et refus (le premier de chaque raison)."""
    vus = [relief.hauteur(u, v, _RAYON_CONTROLE_MM) for u, v in points]
    h = list(vus)
    for i in range(1, len(points)):                       # la droite entre deux points doit passer au-dessus de tout
        (au, av), (bu, bv) = points[i - 1], points[i]
        entre = [(t, relief.hauteur(au + (bu - au) * t, av + (bv - av) * t, _RAYON_CONTROLE_MM)) for t in _SOUS_PAS]
        if any(m > vus[i - 1] + (vus[i] - vus[i - 1]) * t + _ECART_ADMIS_MM for t, m in entre):
            haut = max(vus[i - 1], vus[i], *(m for _, m in entre))
            h[i - 1], h[i] = max(h[i - 1], haut), max(h[i], haut)
    refus: dict[str, dict] = {}
    pente = math.tan(math.radians(PENTE_MAX_DEG)) + 1e-9
    for i, (u, v) in enumerate(points):
        if i and abs(vus[i] - vus[i - 1]) > pente * max(math.dist(points[i - 1], (u, v)), 1e-3):
            refus.setdefault(RAIDE, {"u": u, "v": v, "raison": RAIDE})
        if CORPS not in refus and relief.hauteur(u, v, RAYON_CORPS_MM) - h[i] > LONGUEUR_LIBRE_MM + 1e-6:
            refus[CORPS] = {"u": u, "v": v, "raison": CORPS}
    return h, list(refus.values())


def preparer(elements: list[dict], relief: Relief, z0: float, marge: float, cfg: dict) -> tuple[list[dict], float, list[dict]]:
    """(éléments prêts pour `executer_projet`, Z de déplacement, refus). Le moindre refus interdit tout lancement."""
    course = cfg.get("limites_robot") or {"x": [0, 300], "y": [0, 320], "z": [0, 100]}
    zmin, zmax = course.get("z", [0, 100])
    z_deplacement = z0 - marge                              # au-dessus du point le plus haut, avec la marge
    prets, refus = [], []
    if z_deplacement < zmin:
        u, v = relief.point_haut
        refus.append({"element": 1, "u": u, "v": v, "raison": TROP_HAUT})
    for k, e in enumerate(elements, start=1):
        if e["type"] == "point":
            points = [(e["x"], e["y"])]
        else:
            points = densifier([tuple(p) for p in e["points"]])
        h, r = profil(points, relief)
        z = [z0 + relief.hauteur_max - x for x in h]
        hors = next((i for i, x in enumerate(z) if x > zmax + 1e-9), None)
        if hors is not None:
            r.append({"u": points[hors][0], "v": points[hors][1], "raison": COURSE})
        refus += [{"element": k, **x} for x in r]
        if e["type"] == "point":
            prets.append({**e, "z_depot_mm": z[0], "relief": True})
        else:
            bruts = [tuple(p) for p in e["points"]]
            prets.append({**e, "points": points, "tensions": interpoler_tensions(e["tensions"], bruts, points),
                          "z_mm": z, "z_depot_mm": z[0], "relief": True})
    return prets, z_deplacement, refus
