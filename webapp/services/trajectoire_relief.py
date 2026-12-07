"""Projet avec pièce : chaque élément du dessin devient un chemin dont le Z suit le relief, ou un refus (rien ne bouge).

Z+ fait descendre. `z0` = Z enregistré avec la pointe au-dessus du point le plus haut, à l'écart de dosage voulu ;
partout ensuite Z = z0 + (H_max - H). La forme de l'aiguille ne se déduit pas d'une hauteur : elle se saisit (services/aiguille.py).
"""
from __future__ import annotations

import math

from services.aiguille import Aiguille, depuis_config
from services.relief import Relief
from services.trajectoire import interpoler_tensions

PAS_MM = 0.5
_SOUS_PAS = (0.25, 0.5, 0.75)   # contrôles entre deux points : le BORD de la pointe peut toucher une petite marche
_ECART_ADMIS_MM = 0.05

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


def profil(points: list[tuple[float, float]], relief: Relief, aiguille: Aiguille,
           ecarts: list[float] | None = None) -> tuple[list[float], list[dict], list[str | None]]:
    """Hauteur vue par la pointe en chaque point, refus (le premier de chaque raison) et raison en chaque point.
    `ecarts` = hauteur de la pointe au-dessus de la surface en chaque point (0 par défaut) : les collisions de l'aiguille se
    contrôlent à la VRAIE hauteur de la pointe. Une pente raide n'est plus un refus (2026-12-07, Alexis : « seulement des
    vrais problèmes ») : la pointe passe au-dessus du maximum de la surface sous elle, la seule vraie limite est la collision."""
    ecarts = ecarts or [0.0] * len(points)
    rayon_controle = aiguille.rayon_pointe + PAS_MM / 8           # couvre aussi l'entre-deux des contrôles
    vus = [relief.hauteur(u, v, rayon_controle) for u, v in points]
    h = list(vus)
    for i in range(1, len(points)):                       # la droite entre deux points doit passer au-dessus de tout
        (au, av), (bu, bv) = points[i - 1], points[i]
        entre = [(t, relief.hauteur(au + (bu - au) * t, av + (bv - av) * t, rayon_controle)) for t in _SOUS_PAS]
        if any(m > vus[i - 1] + (vus[i] - vus[i - 1]) * t + _ECART_ADMIS_MM for t, m in entre):
            haut = max(vus[i - 1], vus[i], *(m for _, m in entre))
            h[i - 1], h[i] = max(h[i - 1], haut), max(h[i], haut)
    refus: dict[str, dict] = {}
    raisons: list[str | None] = [None] * len(points)
    paliers = aiguille.paliers()

    def refuser(i: int, raison: str) -> None:
        raisons[i] = raisons[i] or raison
        refus.setdefault(raison, {"u": points[i][0], "v": points[i][1], "h": h[i], "raison": raison})

    for i, (u, v) in enumerate(points):
        pointe = h[i] + ecarts[i]
        for depart, rayon, raison in paliers:                    # de bas en haut
            if relief.hauteur_max - pointe <= depart:            # la pièce n'atteint pas cette hauteur
                break
            if relief.depasse(u, v, rayon, pointe + depart + 1e-6):
                refuser(i, raison)
                break
    return h, list(refus.values()), raisons


def geometrie(element: dict, relief: Relief,
              aiguille: Aiguille) -> tuple[list[tuple[float, float]], list[float], list[dict], list[str | None]]:
    """Points parcourus par un élément (cordon densifié, ou le point) et leur `profil`."""
    if element["type"] == "point":
        points = [(element["x"], element["y"])]
    else:
        points = densifier([tuple(p) for p in element["points"]])
    return (points, *profil(points, relief, aiguille, ecarts_de(element, points)))


def ecarts_de(element: dict, points: list) -> list[float]:
    """Hauteur voulue de la pointe au-dessus de la surface en chaque point (0 si l'élément n'en porte pas)."""
    if element.get("hauteurs_mm") and element["type"] == "cordon":
        return interpoler_tensions(element["hauteurs_mm"], [tuple(p) for p in element["points"]], points)
    return [float(element.get("hauteur_mm") or 0.0)] * len(points)


def preparer_hauteurs(elements: list[dict], relief: Relief, cfg: dict,
                      hauteur_deplacement_mm: float) -> tuple[list[dict], float, list[dict]]:
    """Comme `preparer`, à partir du zéro du plateau : Z = Z0(u, v) - (H + hauteur) en chaque point, hauteur = `hauteur_mm`
    (ou `hauteurs_mm` par point dessiné, interpolées). Aucun réglage enseigné. ValueError sans zéro ou hauteur incohérente."""
    from services import hauteurs, plateau
    if not plateau.zero_mesure(cfg):
        raise ValueError(hauteurs.SANS_ZERO)
    calib = cfg["calibration"]
    zmax = (cfg.get("limites_robot") or {}).get("z", [0, 100])[1]
    aiguille = depuis_config(cfg)[0]
    z_dep = hauteurs.z_deplacement(calib, relief.hauteur_max, hauteur_deplacement_mm, cfg)
    prets, refus = [], []
    for k, e in enumerate(elements, start=1):
        points, h, r, _ = geometrie(e, relief, aiguille)
        bruts = [(e["x"], e["y"])] if e["type"] == "point" else [tuple(p) for p in e["points"]]
        hs = hauteurs.hauteurs_de(e, len(bruts))
        hauteurs.verifier_sous_deplacement(e.get("numero") or k, hs, hauteur_deplacement_mm)
        ecarts = hs if e["type"] == "point" else interpoler_tensions(hs, bruts, points)
        z = [plateau.z_plateau(calib, u, v) - (x + ec) for (u, v), x, ec in zip(points, h, ecarts)]
        hors = next((i for i, x in enumerate(z) if x > zmax + 1e-9), None)
        if hors is not None:
            r.append({"u": points[hors][0], "v": points[hors][1], "raison": COURSE})
        refus += [{"element": k, **x} for x in r]
        base = {key: val for key, val in e.items() if key not in ("hauteur_mm", "hauteurs_mm", "z_depot_mm", "z_mm")}
        if e["type"] == "point":
            prets.append({**base, "z_depot_mm": z[0], "relief": True})
        else:
            prets.append({**base, "points": points, "tensions": interpoler_tensions(e["tensions"], bruts, points),
                          "z_mm": z, "z_depot_mm": z[0], "relief": True})
    return prets, z_dep, refus


def preparer(elements: list[dict], relief: Relief, z0: float, marge: float, cfg: dict) -> tuple[list[dict], float, list[dict]]:
    """(éléments prêts pour `executer_projet`, Z de déplacement, refus). Le moindre refus interdit tout lancement."""
    course = cfg.get("limites_robot") or {"x": [0, 300], "y": [0, 320], "z": [0, 100]}
    zmin, zmax = course.get("z", [0, 100])
    z_deplacement = z0 - marge                              # au-dessus du point le plus haut, avec la marge
    aiguille = depuis_config(cfg)[0]
    prets, refus = [], []
    if z_deplacement < zmin:
        u, v = relief.point_haut
        refus.append({"element": 1, "u": u, "v": v, "raison": TROP_HAUT})
    for k, e in enumerate(elements, start=1):
        # ancien mode : l'écart réel est celui enseigné avec z0, pas un `hauteur_mm` éventuel du client
        points, h, r, _ = geometrie({c: v for c, v in e.items() if c not in ("hauteur_mm", "hauteurs_mm")}, relief, aiguille)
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
