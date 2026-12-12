"""Zéro du plateau : plan Z mesuré aux trois coins de la calibration (pointe au contact du plateau).

Z+ fait descendre : Z0(u, v) est le Z où la pointe touche le plateau, donc la PLUS GRANDE valeur de Z permise (le plancher).
Repère du plateau : u vers la droite, v vers l'avant, origine = coin arrière-gauche (services/calibration.py).
"""
from __future__ import annotations

from services.calibration import COINS, canvas_vers_robot, robot_vers_canvas

COURSE_Z_DEFAUT = (0.0, 100.0)
# Écart maximal entre les Z des trois coins. Au-delà, un coin a été enregistré sans que la pointe touche le plateau.
# Constaté au banc le 2026-12-08 : 70 / 0 / 70 donnait un plateau penché de 70 mm et des déplacements refusés partout.
ECART_COINS_MAX_MM = 5.0
_NOMS_COINS_EN = {"arriere_gauche": "rear-left", "arriere_droit": "rear-right", "avant_gauche": "front-left"}
# Mesure du zéro seul (Z de l'aiguille, le XY du plateau ne change pas) : le robot va lui-même au-dessus de chaque coin.
# Premier coin : au-dessus de l'ancien zéro de ce coin (une aiguille plus longue de moins de 20 mm ne touche pas en arrivant).
# Coins suivants : au-dessus du Z le plus haut déjà mesuré, de plus que l'écart permis entre coins (5 mm) ajouté au plus grand
# pas du pavé (10 mm) : ni l'arrivée ni un premier appui sur ▼ ne peuvent toucher.
MARGE_PREMIER_COIN_MM = 20.0
MARGE_COIN_SUIVANT_MM = 16.0
MARGE_SOUS_ZERO_CONNU_MM = 1.0


def avec_zero(calib: dict, z: dict[str, float], limites_robot: dict | None = None) -> dict:
    """Copie de `calib` avec les Z des trois coins et le plan `plan_z`. ValueError si un Z sort de la course."""
    zmin, zmax = (limites_robot or {}).get("z", COURSE_Z_DEFAUT)
    for c in COINS:
        if c not in z:
            raise ValueError(f"missing Z for corner {c}")
        if not zmin - 1e-6 <= float(z[c]) <= zmax + 1e-6:
            raise ValueError(f"the Z of corner {c} ({z[c]} mm) is outside the robot travel ({zmin}-{zmax} mm)")
    _verifier_ecart(z)
    xy = _coins_xy(calib)
    coins = {c: [*xy[c], float(z[c])] for c in COINS}
    z_ag, z_ad, z_avg = (float(z[c]) for c in COINS)
    plan = {"z0": z_ag, "gu": (z_ad - z_ag) / calib["largeur_mm"], "gv": (z_avg - z_ag) / calib["profondeur_mm"]}
    nouvelle = {**calib, "coins_robot": coins, "plan_z": plan}
    nouvelle.pop("zero_precedent", None)
    return nouvelle


def _verifier_ecart(z: dict[str, float]) -> None:
    """ValueError si les trois Z s'écartent de plus de ECART_COINS_MAX_MM ; nomme le coin le plus à l'écart des deux autres."""
    zs = {c: float(z[c]) for c in COINS}
    if max(zs.values()) - min(zs.values()) <= ECART_COINS_MAX_MM:
        return
    def ecart(c: str) -> float:
        autres = [zs[k] for k in COINS if k != c]
        return abs(zs[c] - sum(autres) / len(autres))
    pire = max(COINS, key=ecart)
    raise ValueError(f"The Z of the {_NOMS_COINS_EN[pire]} corner ({zs[pire]:.2f} mm) is {ecart(pire):.1f} mm away from the "
                     f"other corners: the tip probably did not touch the table. Record it again with the tip touching the table.")


def _coins_xy(calib: dict) -> dict[str, list[float]]:
    """XY robot des trois coins : ceux relevés, ou recalculés depuis la transformation (anciennes calibrations)."""
    releves = calib.get("coins_robot") or {}
    uv = {"arriere_gauche": (0.0, 0.0), "arriere_droit": (calib["largeur_mm"], 0.0), "avant_gauche": (0.0, calib["profondeur_mm"])}
    return {c: list(map(float, releves[c][:2])) if c in releves else list(canvas_vers_robot(calib, *uv[c])) for c in COINS}


def oublier_zero(calib: dict) -> dict:
    """Copie de `calib` sans zéro (nouvelle aiguille) : le XY reste valable. Les anciens Z des coins sont gardés à part
    (`zero_precedent`) : ils servent seulement à approcher le premier coin plus vite à la mesure suivante."""
    sans = {k: v for k, v in calib.items() if k != "plan_z"}
    anciens = {c: float(p[2]) for c, p in calib.get("coins_robot", {}).items() if len(p) > 2}
    sans["coins_robot"] = {c: list(p[:2]) for c, p in calib.get("coins_robot", {}).items()}
    if anciens:
        sans["zero_precedent"] = anciens
    return sans


def approche_coin(calib: dict, coin: str, z_reference: float | None, z_defaut: float,
                  limites_robot: dict | None = None) -> dict:
    """Où amener la pointe au-dessus d'un coin enregistré pour y mesurer le zéro : {"x", "y", "z"} (repère robot).
    `z_reference` : Z le plus haut (le plus petit) déjà mesuré à un autre coin pendant cette mesure. Sans lui, l'ancien zéro
    du coin moins MARGE_PREMIER_COIN_MM, sinon `z_defaut` (hauteur de déplacement). Jamais sous un zéro encore mesuré, jamais
    hors de la course. ValueError si le coin est inconnu."""
    if coin not in COINS:
        raise ValueError(f"unknown corner: {coin}")
    x, y = _coins_xy(calib)[coin]
    precedent = (calib.get("zero_precedent") or {}).get(coin)
    if precedent is None and len((calib.get("coins_robot") or {}).get(coin, [])) > 2:
        precedent = float(calib["coins_robot"][coin][2])
    if z_reference is not None:
        z = float(z_reference) - MARGE_COIN_SUIVANT_MM
    elif precedent is not None:
        z = float(precedent) - MARGE_PREMIER_COIN_MM
    else:
        z = float(z_defaut)
    if calib.get("plan_z"):                              # zéro encore en vigueur : jamais au contact en arrivant
        uv = robot_vers_canvas(calib, x, y)
        z = min(z, z_plateau(calib, *uv) - MARGE_SOUS_ZERO_CONNU_MM)
    zmin, zmax = (limites_robot or {}).get("z", COURSE_Z_DEFAUT)
    return {"x": x, "y": y, "z": min(max(z, float(zmin)), float(zmax))}


def z_plateau(calib: dict | None, u: float, v: float) -> float | None:
    """Z du plateau sous le point (u, v) du plateau (plan prolongé au-delà des coins) ; None sans zéro mesuré."""
    plan = (calib or {}).get("plan_z")
    if not plan:
        return None
    return plan["z0"] + plan["gu"] * u + plan["gv"] * v


def _coins_plateau(calib: dict) -> list[tuple[float, float]]:
    l, p = calib["largeur_mm"], calib["profondeur_mm"]
    return [(0.0, 0.0), (l, 0.0), (0.0, p), (l, p)]


def inclinaison_mm(calib: dict | None) -> float | None:
    """Écart de hauteur entre le coin le plus haut et le plus bas du plateau ; None sans zéro."""
    if not (calib or {}).get("plan_z"):
        return None
    zs = [z_plateau(calib, u, v) for u, v in _coins_plateau(calib)]
    return max(zs) - min(zs)


def z_haut_du_plateau(calib: dict) -> float:
    """Z du point le plus HAUT du plateau (le plus petit Z0 des quatre coins) : référence des déplacements."""
    return min(z_plateau(calib, u, v) for u, v in _coins_plateau(calib))


def zero_mesure(cfg: dict) -> bool:
    return bool((cfg.get("calibration") or {}).get("plan_z"))


def plancher(cfg: dict, x: float, y: float) -> float:
    """Z maximum permis au point robot (x, y) : le plateau s'il est mesuré, jamais au-delà de la course."""
    zmax = float((cfg.get("limites_robot") or {}).get("z", COURSE_Z_DEFAUT)[1])
    calib = cfg.get("calibration")
    if not zero_mesure(cfg):
        return zmax
    u, v = robot_vers_canvas(calib, x, y)
    return min(zmax, z_plateau(calib, u, v))
