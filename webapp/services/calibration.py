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
        raise ValueError(f"coins manquants : {', '.join(manquants)}")
    ag, ad, avg = (tuple(map(float, coins[c])) for c in COINS)
    largeur = math.dist(ag, ad)
    profondeur = math.dist(ag, avg)
    if largeur < LARGEUR_MIN_MM or profondeur < LARGEUR_MIN_MM:
        raise ValueError(f"coins trop proches ou confondus (largeur {largeur:.1f} mm, profondeur {profondeur:.1f} mm, "
                         f"minimum {LARGEUR_MIN_MM:.0f} mm) : placer trois coins distincts du plateau")
    eu = ((ad[0] - ag[0]) / largeur, (ad[1] - ag[1]) / largeur)
    ev = ((avg[0] - ag[0]) / profondeur, (avg[1] - ag[1]) / profondeur)
    angle = math.degrees(math.acos(max(-1.0, min(1.0, eu[0] * ev[0] + eu[1] * ev[1]))))
    if abs(angle - 90.0) > TOLERANCE_ANGLE_DEG:
        raise ValueError(f"les côtés ne sont pas perpendiculaires (angle {angle:.1f}° au lieu de 90° ±"
                         f"{TOLERANCE_ANGLE_DEG:.0f}°) : revoir la position des coins")
    quatrieme = (ad[0] + avg[0] - ag[0], ad[1] + avg[1] - ag[1])
    if limites_robot is not None:
        for nom, (x, y) in zip(("arrière-gauche", "arrière-droit", "avant-gauche", "avant-droit"),
                               (ag, ad, avg, quatrieme)):
            if not (_dans(x, limites_robot["x"]) and _dans(y, limites_robot["y"])):
                raise ValueError(f"le coin {nom} ({x:.1f}; {y:.1f}) est hors de la course du robot "
                                 f"(X {limites_robot['x']}, Y {limites_robot['y']})")
    return {"origine": [ag[0], ag[1]], "eu": [eu[0], eu[1]], "ev": [ev[0], ev[1]],
            "largeur_mm": largeur, "profondeur_mm": profondeur,
            "coins_robot": {c: list(map(float, coins[c])) for c in COINS},
            "date": datetime.now(timezone.utc).isoformat(timespec="seconds")}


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
