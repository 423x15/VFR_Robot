"""Calibration du plateau : trois coins de la zone utile (en mm robot) -> transformation affine plateau/robot.

Repère du plateau (celui du canvas) : origine = coin arrière-gauche, u vers la droite, v vers l'opérateur
(l'avant), en mm. La transformation est une isométrie (rotation/permutation XY, miroir, décalage) : l'échelle est
toujours 1 (le canvas est en mm). Le quatrième coin se déduit des trois autres.
"""
from __future__ import annotations

import math
from datetime import datetime, timezone

LARGEUR_MIN_MM = 20.0
TOLERANCE_ANGLE_DEG = 3.0
COINS = ("arriere_gauche", "arriere_droit", "avant_gauche")


def _dans(valeur: float, bornes) -> bool:
    return bornes[0] - 1e-6 <= valeur <= bornes[1] + 1e-6


def calculer_calibration(coins: dict[str, tuple[float, float]], limites_robot: dict | None = None) -> dict:
    """`coins` : arriere_gauche, arriere_droit, avant_gauche, en mm robot. ValueError (message en français)
    si les coins sont mal placés ; si `limites_robot` est donné, les quatre coins doivent être dans la course."""
    manquants = [c for c in COINS if c not in coins]
    if manquants:
        raise ValueError(f"missing corners: {', '.join(manquants)}")
    for c in COINS:
        if len(coins[c]) not in (2, 3):
            raise ValueError(f"corner {c}: expected X, Y and optionally Z")
    ag, ad, avg = (tuple(map(float, coins[c][:2])) for c in COINS)
    largeur = math.dist(ag, ad)
    profondeur = math.dist(ag, avg)
    if largeur < LARGEUR_MIN_MM or profondeur < LARGEUR_MIN_MM:
        raise ValueError(f"corners too close or merged (width {largeur:.1f} mm, depth {profondeur:.1f} mm, "
                         f"minimum {LARGEUR_MIN_MM:.0f} mm): place three distinct corners of the table")
    eu = ((ad[0] - ag[0]) / largeur, (ad[1] - ag[1]) / largeur)
    ev = ((avg[0] - ag[0]) / profondeur, (avg[1] - ag[1]) / profondeur)
    angle = math.degrees(math.acos(max(-1.0, min(1.0, eu[0] * ev[0] + eu[1] * ev[1]))))
    if abs(angle - 90.0) > TOLERANCE_ANGLE_DEG:
        raise ValueError(f"the sides are not perpendicular (angle {angle:.1f}° instead of 90° ±"
                         f"{TOLERANCE_ANGLE_DEG:.0f}°): check the corner positions")
    quatrieme = (ad[0] + avg[0] - ag[0], ad[1] + avg[1] - ag[1])
    if limites_robot is not None:
        for nom, (x, y) in zip(("rear-left", "rear-right", "front-left", "front-right"),
                               (ag, ad, avg, quatrieme)):
            if not (_dans(x, limites_robot["x"]) and _dans(y, limites_robot["y"])):
                raise ValueError(f"the {nom} corner ({x:.1f}; {y:.1f}) is outside the robot travel "
                                 f"(X {limites_robot['x']}, Y {limites_robot['y']})")
    calib = {"origine": [ag[0], ag[1]], "eu": [eu[0], eu[1]], "ev": [ev[0], ev[1]],
             "largeur_mm": largeur, "profondeur_mm": profondeur,
             "coins_robot": {c: list(map(float, coins[c])) for c in COINS},
             "date": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    if all(len(coins[c]) == 3 for c in COINS):        # pointe au contact du plateau aux trois coins : zéro du plateau
        from services.plateau import avec_zero
        calib = avec_zero(calib, {c: float(coins[c][2]) for c in COINS}, limites_robot)
    return calib


def coins_course(limites_robot: dict) -> dict[str, tuple[float, float]]:
    """Coins du plateau quand il occupe toute la course du robot (cas du banc) : arrière-gauche = (X min, Y min),
    arrière-droit = (X min, Y max), avant-gauche = (X max, Y min). Sur ce robot X+ va vers l'avant, Y+ vers la droite."""
    (x0, x1), (y0, y1) = (tuple(map(float, limites_robot[a])) for a in ("x", "y"))
    return {"arriere_gauche": (x0, y0), "arriere_droit": (x0, y1), "avant_gauche": (x1, y0)}


def canvas_vers_robot(calib: dict, u: float, v: float) -> tuple[float, float]:
    (ox, oy), (eux, euy), (evx, evy) = calib["origine"], calib["eu"], calib["ev"]
    return (ox + u * eux + v * evx, oy + u * euy + v * evy)


def robot_vers_canvas(calib: dict, x: float, y: float) -> tuple[float, float]:
    (ox, oy), (eux, euy), (evx, evy) = calib["origine"], calib["eu"], calib["ev"]
    dx, dy = x - ox, y - oy
    return (dx * eux + dy * euy, dx * evx + dy * evy)        # eu et ev sont orthonormés


def points_hors_limites(calib: dict, points: list[tuple[float, float]], limites_robot: dict) -> list[int]:
    """Indices des points (canvas) hors du plateau ou dont l'image robot sort de la course."""
    hors = []
    for i, (u, v) in enumerate(points):
        x, y = canvas_vers_robot(calib, u, v)
        if (not _dans(u, (0.0, calib["largeur_mm"])) or not _dans(v, (0.0, calib["profondeur_mm"]))
                or not _dans(x, limites_robot["x"]) or not _dans(y, limites_robot["y"])):
            hors.append(i)
    return hors
