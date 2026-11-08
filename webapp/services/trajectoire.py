"""Algorithmes de trajectoire : simplification, générateurs de formes, exécution cordon."""
from __future__ import annotations

import math
import threading
import time
from typing import Callable, TYPE_CHECKING

if TYPE_CHECKING:
    from services.robot import ServiceRobot
    from services.doseur import ServiceDoseur


# ------------------------------------------------------------------ utilitaires

def clamp_points(
    points: list[tuple[float, float]],
    x_min: float, x_max: float,
    y_min: float, y_max: float,
) -> list[tuple[float, float]]:
    return [
        (max(x_min, min(x_max, x)), max(y_min, min(y_max, y)))
        for x, y in points
    ]


def _dist_point_segment(p, a, b):
    ax, ay = a
    bx, by = b
    px, py = p
    dx, dy = bx - ax, by - ay
    longueur_sq = dx * dx + dy * dy
    if longueur_sq == 0:
        return math.sqrt((px - ax) ** 2 + (py - ay) ** 2)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / longueur_sq))
    return math.sqrt((px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2)


def douglas_peucker(
    points: list[tuple[float, float]], tolerance: float
) -> list[tuple[float, float]]:
    if len(points) <= 2:
        return list(points)
    max_dist = 0.0
    index = 0
    for i in range(1, len(points) - 1):
        d = _dist_point_segment(points[i], points[0], points[-1])
        if d > max_dist:
            max_dist = d
            index = i
    if max_dist > tolerance:
        gauche = douglas_peucker(points[: index + 1], tolerance)
        droite = douglas_peucker(points[index:], tolerance)
        return gauche[:-1] + droite
    return [points[0], points[-1]]


# ------------------------------------------------------------------ générateurs

def gen_ligne(
    longueur_mm: float, angle_deg: float, x0: float, y0: float, pas_mm: float = 1.0
) -> list[tuple[float, float]]:
    angle_rad = math.radians(angle_deg)
    dx = math.cos(angle_rad) * pas_mm
    dy = math.sin(angle_rad) * pas_mm
    n = max(2, round(longueur_mm / pas_mm) + 1)
    return [(round(x0 + i * dx, 6), round(y0 + i * dy, 6)) for i in range(n)]


def gen_rectangle(
    largeur: float, hauteur: float, x0: float, y0: float, pas_mm: float = 1.0
) -> list[tuple[float, float]]:
    coins = [
        (x0, y0), (x0 + largeur, y0),
        (x0 + largeur, y0 + hauteur), (x0, y0 + hauteur), (x0, y0),
    ]
    pts: list[tuple[float, float]] = []
    for i in range(len(coins) - 1):
        ax, ay = coins[i]
        bx, by = coins[i + 1]
        seg_len = math.sqrt((bx - ax) ** 2 + (by - ay) ** 2)
        seg = gen_ligne(seg_len, math.degrees(math.atan2(by - ay, bx - ax)), ax, ay, pas_mm)
        pts.extend(seg[:-1])
    pts.append(coins[0])
    return pts


def gen_cercle(
    cx: float, cy: float, rayon: float, pas_mm: float = 1.0
) -> list[tuple[float, float]]:
    perimetre = 2 * math.pi * rayon
    n = max(8, round(perimetre / pas_mm))
    angles = [2 * math.pi * i / n for i in range(n + 1)]
    return [(cx + rayon * math.cos(a), cy + rayon * math.sin(a)) for a in angles]


def gen_spirale(
    cx: float, cy: float,
    r_min: float, r_max: float,
    pas_rad: float, pas_mm: float = 1.0,
) -> list[tuple[float, float]]:
    pts = []
    r = r_min
    theta = 0.0
    dr = (r_max - r_min) * pas_rad / (2 * math.pi) if pas_rad > 0 else 0
    while r <= r_max and len(pts) < 10000:
        pts.append((cx + r * math.cos(theta), cy + r * math.sin(theta)))
        theta += pas_rad
        r += dr
    return pts


def gen_sinusoide(
    longueur_mm: float, amplitude_mm: float, freq_par_mm: float,
    x0: float, y0: float, pas_mm: float = 1.0,
) -> list[tuple[float, float]]:
    n = max(2, round(longueur_mm / pas_mm) + 1)
    return [
        (round(x0 + i * pas_mm, 6),
         round(y0 + amplitude_mm * math.sin(2 * math.pi * freq_par_mm * i * pas_mm), 6))
        for i in range(n)
    ]


# ------------------------------------------------------------------ interpolation tensions

def interpoler_tensions(
    tensions: list[float],
    points_bruts: list[tuple[float, float]],
    points_simplifies: list[tuple[float, float]],
) -> list[float]:
    """Interpole tensions (alignées sur points_bruts) vers len(points_simplifies) valeurs."""
    if not tensions or not points_simplifies:
        return []
    if len(tensions) != len(points_bruts):
        raise ValueError("tensions et points_bruts doivent avoir la même longueur")
    if len(tensions) == 1:
        return [tensions[0]] * len(points_simplifies)

    longueurs: list[float] = [0.0]
    for i in range(1, len(points_bruts)):
        x1, y1 = points_bruts[i - 1]
        x2, y2 = points_bruts[i]
        longueurs.append(longueurs[-1] + math.hypot(x2 - x1, y2 - y1))
    total = longueurs[-1]
    if total == 0.0:
        return [tensions[0]] * len(points_simplifies)
    s_bruts = [l / total for l in longueurs]

    longueurs_s: list[float] = [0.0]
    for i in range(1, len(points_simplifies)):
        x1, y1 = points_simplifies[i - 1]
        x2, y2 = points_simplifies[i]
        longueurs_s.append(longueurs_s[-1] + math.hypot(x2 - x1, y2 - y1))
    total_s = longueurs_s[-1]
    if total_s == 0.0:
        return [tensions[0]] * len(points_simplifies)
    s_simpl = [l / total_s for l in longueurs_s]

    result: list[float] = []
    for s in s_simpl:
        if s <= s_bruts[0]:
            result.append(tensions[0])
        elif s >= s_bruts[-1]:
            result.append(tensions[-1])
        else:
            lo, hi = 0, len(s_bruts) - 1
            while lo + 1 < hi:
                mid = (lo + hi) // 2
                if s_bruts[mid] <= s:
                    lo = mid
                else:
                    hi = mid
            t = (s - s_bruts[lo]) / (s_bruts[hi] - s_bruts[lo])
            result.append(tensions[lo] + t * (tensions[hi] - tensions[lo]))
    return result


# ------------------------------------------------------------------ exécution cordon

def executer_cordon(
    points_bruts: list[tuple[float, float]],
    robot: "ServiceRobot",
    doseur: "ServiceDoseur",
    cfg: dict,
    on_point: Callable[[int, float, float], None],
    on_fin: Callable[[], None],
    on_erreur: Callable[[str], None],
    stop_event: threading.Event,
    tensions: list[float] | None = None,
) -> None:
    """Exécute un cordon : simplification → flash glissant → M1 point par point → retrait."""
    limites = cfg.get("limites", {"x_min": 0, "x_max": 400, "y_min": 0, "y_max": 400})
    points = clamp_points(
        points_bruts,
        limites["x_min"], limites["x_max"],
        limites["y_min"], limites["y_max"],
    )
    points = douglas_peucker(points, cfg.get("simplification_tolerance_mm", 0.5))
    if not points:
        on_erreur("trajectoire vide après simplification")
        return

    z_mm = cfg.get("z_depot_mm", 5.0)
    vitesse = cfg.get("vitesse_avance_mm_s", 50.0)
    mat = cfg.get("materiau", {})
    duree_retrait = mat.get("duree_retrait_s", 0.07)
    pause_retrait = mat.get("pause_avant_retrait_s", 0.07)

    tensions_interpolees: list[float] | None = None
    if tensions is not None and len(tensions) == len(points_bruts):
        tensions_interpolees = interpoler_tensions(tensions, points_bruts, points)

    def _on_point_avecdebit(i: int, x: float, y: float) -> None:
        if tensions_interpolees is not None and i < len(tensions_interpolees):
            try:
                doseur.regler_debit(tensions_interpolees[i])
            except Exception:
                pass
        on_point(i, x, y)

    _flash_stop = threading.Event()

    def _flash_glissant():
        while not _flash_stop.wait(timeout=4.0):
            try:
                doseur.relay.flash_on(doseur.CH_DOSAGE, 5.0)
            except Exception:
                pass

    flash_thread = threading.Thread(target=_flash_glissant, daemon=True)

    try:
        flash_thread.start()
        robot.executer_chemin(points, z_mm, vitesse, _on_point_avecdebit, stop_event)
    except Exception as e:
        _flash_stop.set()
        flash_thread.join(timeout=1.0)
        try:
            doseur.arret_urgence()
        except Exception:
            pass
        on_erreur(str(e))
        return

    _flash_stop.set()
    flash_thread.join(timeout=1.0)

    if stop_event.is_set():
        on_erreur("arrêt demandé")
        return

    try:
        doseur.relay.eteindre(doseur.CH_DOSAGE)
        time.sleep(pause_retrait)
        doseur.retraire(duree_retrait)
    except Exception:
        pass
    if tensions_interpolees is not None:
        try:
            doseur.regler_debit(mat.get("tension_debit_V", 0.0))
        except Exception:
            pass
    on_fin()
