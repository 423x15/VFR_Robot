"""Hauteurs en mm -> Z robot, à partir du zéro du plateau (services/plateau.py). Z+ fait descendre.

Hauteur d'un élément = écart pointe-surface ; surface = plateau + épaisseur (pièce plate sans STL), ou pièce STL
(services/trajectoire_relief.preparer_hauteurs). Hauteur de déplacement = au-dessus du point le plus haut (plateau + épaisseur,
ou sommet de la pièce). Les éléments produits ont le format à Z absolus de `executer_projet` (z_depot_mm, z_mm).
"""
from __future__ import annotations

from services import plateau

TOLERANCE_PLAN_MM = 0.1        # écart du plateau le long d'un élément sous lequel on garde un Z constant (chemin M7 avec arcs)
SANS_ZERO = "Measure the table zero first (Bench › Calibration)."


def hauteurs_de(e: dict, n: int) -> list[float]:
    """Une hauteur par point : `hauteurs_mm` si l'élément en porte, sinon `hauteur_mm` partout."""
    par_point = e.get("hauteurs_mm")
    if par_point is not None:
        if len(par_point) != n:
            raise ValueError("heights must be one per point")
        return [float(h) for h in par_point]
    return [float(e["hauteur_mm"])] * n


def z_deplacement(calib: dict, base_max_mm: float, hauteur_deplacement_mm: float, cfg: dict) -> float:
    """Z de déplacement : `hauteur_deplacement_mm` au-dessus du point le plus haut (plateau le plus haut + `base_max_mm`)."""
    zmin = float((cfg.get("limites_robot") or {}).get("z", plateau.COURSE_Z_DEFAUT)[0])
    z = plateau.z_haut_du_plateau(calib) - (base_max_mm + hauteur_deplacement_mm)
    if z < zmin - 1e-9:
        raise ValueError(f"travel height {hauteur_deplacement_mm:g} mm is above the robot travel: lower it")
    return z


def verifier_sous_deplacement(k: int, hs: list[float], hauteur_deplacement_mm: float) -> None:
    if max(hs) >= hauteur_deplacement_mm:
        raise ValueError(f"element {k}: dispense height {max(hs):g} mm must be below the travel height "
                         f"{hauteur_deplacement_mm:g} mm")


def vers_absolu(elements: list[dict], hauteur_deplacement_mm: float, epaisseur_mm: float,
                cfg: dict) -> tuple[list[dict], float]:
    """(éléments à Z absolus, Z de déplacement) pour un projet sans pièce STL. ValueError : rien ne doit bouger."""
    calib = cfg.get("calibration") or {}
    if not plateau.zero_mesure(cfg):
        raise ValueError(SANS_ZERO)
    sortie = []
    for k, e in enumerate(elements, start=1):
        pts = [(e["x"], e["y"])] if e["type"] == "point" else [tuple(p) for p in e["points"]]
        hs = hauteurs_de(e, len(pts))
        verifier_sous_deplacement(e.get("numero") or k, hs, hauteur_deplacement_mm)
        sols = [plateau.z_plateau(calib, u, v) for u, v in pts]
        zs = [sol - (epaisseur_mm + h) for sol, h in zip(sols, hs)]
        absolu = {key: val for key, val in e.items() if key not in ("hauteur_mm", "hauteurs_mm", "z_depot_mm", "z_mm")}
        if e["type"] == "point":
            absolu["z_depot_mm"] = zs[0]
        elif e.get("hauteurs_mm") is None and max(sols) - min(sols) <= TOLERANCE_PLAN_MM:
            absolu["z_depot_mm"] = min(zs)                   # côté le plus haut du plateau : jamais plus près que voulu
        else:
            absolu["z_depot_mm"], absolu["z_mm"] = zs[0], zs
        sortie.append(absolu)
    return sortie, z_deplacement(calib, epaisseur_mm, hauteur_deplacement_mm, cfg)
