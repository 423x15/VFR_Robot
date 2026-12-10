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


# ------------------------------------------------------------------ segmentation lignes / arcs

def _cercle_par_3_points(a, b, c):
    """Centre et rayon du cercle passant par a, b, c ; None si presque alignés."""
    ax, ay = a
    bx, by = b
    cx, cy = c
    d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
    if abs(d) < 1e-9:
        return None
    ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay)
          + (cx * cx + cy * cy) * (ay - by)) / d
    uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx)
          + (cx * cx + cy * cy) * (bx - ax)) / d
    return (ux, uy), math.hypot(ax - ux, ay - uy)


def _ecart_angle(a1: float, a2: float) -> float:
    """Différence a2 - a1 ramenée dans ]-pi, pi]."""
    d = (a2 - a1) % (2 * math.pi)
    return d - 2 * math.pi if d > math.pi else d


def _arc_valide(pts, i, j, tolerance_mm, angle_max_deg, rayon_max_mm):
    """Teste si les points i..j tiennent sur un seul arc. Retourne l'indice du point
    intermédiaire (vers le milieu de l'arc, en longueur) ou None."""
    longueurs = [0.0]
    for k in range(i + 1, j + 1):
        longueurs.append(longueurs[-1] + math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]))
    moitie = longueurs[-1] / 2
    m = i + min(range(len(longueurs)), key=lambda k: abs(longueurs[k] - moitie))
    if m in (i, j):
        return None
    cercle = _cercle_par_3_points(pts[i], pts[m], pts[j])
    if cercle is None:
        return None
    (ux, uy), rayon = cercle
    if rayon > rayon_max_mm:
        return None
    if any(abs(math.hypot(x - ux, y - uy) - rayon) > tolerance_mm for x, y in pts[i:j + 1]):
        return None
    angles = [math.atan2(y - uy, x - ux) for x, y in pts[i:j + 1]]
    pas = [_ecart_angle(angles[k], angles[k + 1]) for k in range(len(angles) - 1)]
    if not (all(d > 0 for d in pas) or all(d < 0 for d in pas)):
        return None                       # le chemin fait demi-tour sur le cercle
    if abs(sum(pas)) > math.radians(angle_max_deg):
        return None
    return m


def reechantillonner(points: list[tuple[float, float]], pas_mm: float = 1.0) -> list[tuple[float, float]]:
    """Points régulièrement espacés (pas_mm) le long de la polyligne ; les extrémités sont conservées.
    Sert à donner à la segmentation une courbe dense (un cercle dessiné à la souris devient des arcs)."""
    if len(points) < 2:
        return list(points)
    res = [points[0]]
    reste = pas_mm
    for (x1, y1), (x2, y2) in zip(points, points[1:]):
        d = math.hypot(x2 - x1, y2 - y1)
        pos = 0.0
        while d - pos >= reste:
            pos += reste
            res.append((x1 + (x2 - x1) * pos / d, y1 + (y2 - y1) * pos / d))
            reste = pas_mm
        reste -= d - pos
    if math.hypot(res[-1][0] - points[-1][0], res[-1][1] - points[-1][1]) > 1e-9:
        res.append(points[-1])
    return res


def lisser(points: list[tuple[float, float]], demi_fenetre: int = 5,
           angle_coin_deg: float = 35.0) -> list[tuple[float, float]]:
    """Moyenne glissante sur des points déjà régulièrement espacés : enlève le tremblement de la main
    (qui coupe les arcs en dizaines de petits segments). Les coins (changement de direction > angle_coin_deg
    sur +-demi_fenetre points) et les extrémités ne sont pas touchés."""
    n = len(points)
    d = demi_fenetre
    if n < 2 * d + 1:
        return list(points)

    def coin(k: int) -> bool:
        a, b = max(0, k - d), min(n - 1, k + d)
        v1 = (points[k][0] - points[a][0], points[k][1] - points[a][1])
        v2 = (points[b][0] - points[k][0], points[b][1] - points[k][1])
        n1, n2 = math.hypot(*v1), math.hypot(*v2)
        if n1 < 1e-9 or n2 < 1e-9:
            return False
        c = (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2)
        return math.degrees(math.acos(max(-1.0, min(1.0, c)))) > angle_coin_deg

    coins = [coin(k) for k in range(n)]
    res = [points[0]]
    for k in range(1, n - 1):
        if any(coins[max(1, k - d):min(n - 1, k + d + 1)]):
            res.append(points[k])
            continue
        h = min(k, n - 1 - k, d)
        fen = points[k - h:k + h + 1]
        res.append((sum(p[0] for p in fen) / len(fen), sum(p[1] for p in fen) / len(fen)))
    res.append(points[-1])
    return res


TOLERANCE_Z_MM = 0.1          # écart maximal entre la hauteur demandée et la droite parcourue par le robot


def _z_fidele(pts, z, i, j) -> bool:
    """Le robot va en ligne droite de (pts[i], z[i]) à (pts[j], z[j]) : chaque Z intermédiaire doit être sur cette droite."""
    (ax, ay), (bx, by) = pts[i], pts[j]
    dx, dy = bx - ax, by - ay
    l2 = dx * dx + dy * dy
    for k in range(i + 1, j):
        t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((pts[k][0] - ax) * dx + (pts[k][1] - ay) * dy) / l2))
        if abs(z[i] + t * (z[j] - z[i]) - z[k]) > TOLERANCE_Z_MM:
            return False
    return True


def _fin_ligne(pts, i, tolerance_mm, z=None):
    """Plus grand j tel que les points i+1..j-1 restent à moins de tolerance_mm du segment pts[i]-pts[j] (et, à Z
    variable, que leur hauteur reste sur la droite parcourue)."""
    j = i + 1
    while j + 1 < len(pts) and all(
            _dist_point_segment(pts[k], pts[i], pts[j + 1]) <= tolerance_mm for k in range(i + 1, j + 1)) \
            and (z is None or _z_fidele(pts, z, i, j + 1)):
        j += 1
    return j


def segmenter_chemin(
    points: list[tuple[float, float]],
    tolerance_mm: float = 0.3,
    angle_max_deg: float = 170.0,
    points_min_arc: int = 4,
    rayon_max_mm: float = 2000.0,
    arcs: bool = True,
    z: list[float] | None = None,
) -> list[dict]:
    """Découpe une polyligne en segments robot : lignes (M2) et arcs (M3), le moins possible
    (le robot s'arrête brièvement entre deux segments).

    À partir d'un point on cherche le plus long arc (balayage <= `angle_max_deg`, sens constant,
    tous les points à moins de `tolerance_mm` du cercle) et la plus longue ligne (points à moins de
    `tolerance_mm` de la corde) ; on garde celui qui va le plus loin (ligne si égalité). Segments :
      {"type": "ligne", "fin": (x, y), "i_fin": k}
      {"type": "arc", "milieu": (x, y), "fin": (x, y), "i_fin": k}
    `i_fin` = indice (dans `points`) du point où le segment se termine.
    `arcs=False` : lignes seulement (un arc M3 à Z changeant n'est pas validé sur le robot).
    `z` : un Z par point (Z variable) ; les segments suivent alors aussi la hauteur et il n'y a jamais d'arc.
    """
    segments: list[dict] = []
    arcs = arcs and z is None
    n = len(points)
    i = 0
    while i < n - 1:
        meilleur = None
        j = i + points_min_arc - 1
        while arcs and j <= n - 1:
            m = _arc_valide(points, i, j, tolerance_mm, angle_max_deg, rayon_max_mm)
            if m is None:
                break
            meilleur = (m, j)
            j += 1
        j_ligne = _fin_ligne(points, i, tolerance_mm, z)
        if meilleur is not None and meilleur[1] > j_ligne:
            m, j = meilleur
            segments.append({"type": "arc", "milieu": points[m], "fin": points[j], "i_fin": j})
            i = j
        else:
            if points[j_ligne] != points[i]:
                segments.append({"type": "ligne", "fin": points[j_ligne], "i_fin": j_ligne})
            i = j_ligne
    return segments


def _geometrie_arc(debut, milieu, fin):
    cercle = _cercle_par_3_points(debut, milieu, fin)
    if cercle is None:
        return None
    (ux, uy), r = cercle
    a0 = math.atan2(debut[1] - uy, debut[0] - ux)
    am = math.atan2(milieu[1] - uy, milieu[0] - ux)
    a1 = math.atan2(fin[1] - uy, fin[0] - ux)
    return (ux, uy), r, a0, _ecart_angle(a0, am) + _ecart_angle(am, a1)


def _tangentes(debut, seg):
    """(tangente au début, tangente à la fin) d'un segment produit par segmenter_chemin, vecteurs unitaires ; None si le
    segment est de longueur nulle."""
    if seg["type"] == "arc":
        g = _geometrie_arc(debut, seg["milieu"], seg["fin"])
        if g is not None:
            (_, _), _, a0, balayage = g
            s = 1.0 if balayage > 0 else -1.0
            tan = lambda a: (-s * math.sin(a), s * math.cos(a))          # noqa: E731
            return tan(a0), tan(a0 + balayage)
    dx, dy = seg["fin"][0] - debut[0], seg["fin"][1] - debut[1]
    n = math.hypot(dx, dy)
    if n < 1e-9:
        return None
    u = (dx / n, dy / n)
    return u, u


def angle_virage_deg(debut_a, seg_a, seg_b) -> float:
    """Changement de direction (0 = tout droit, 180 = demi-tour) au point où `seg_b` prend la suite de `seg_a`
    (`debut_a` = point de départ de `seg_a`)."""
    ta, tb = _tangentes(debut_a, seg_a), _tangentes(seg_a["fin"], seg_b)
    if ta is None or tb is None:
        return 0.0
    c = ta[1][0] * tb[0][0] + ta[1][1] * tb[0][1]
    return math.degrees(math.acos(max(-1.0, min(1.0, c))))


def longueur_segment(debut, seg) -> float:
    """Longueur (mm) d'un segment produit par segmenter_chemin, parcouru depuis `debut`."""
    if seg["type"] == "arc":
        g = _geometrie_arc(debut, seg["milieu"], seg["fin"])
        if g is not None:
            return abs(g[3]) * g[1]
    return math.hypot(seg["fin"][0] - debut[0], seg["fin"][1] - debut[1])


def point_sur_segment(debut, seg, s_mm: float) -> tuple[float, float]:
    """Position estimée après avoir parcouru s_mm sur le segment (bornée au segment)."""
    total = longueur_segment(debut, seg)
    f = 1.0 if total <= 0 else max(0.0, min(1.0, s_mm / total))
    g = _geometrie_arc(debut, seg["milieu"], seg["fin"]) if seg["type"] == "arc" else None
    if g is None:
        return (debut[0] + (seg["fin"][0] - debut[0]) * f, debut[1] + (seg["fin"][1] - debut[1]) * f)
    (ux, uy), r, a0, balayage = g
    a = a0 + balayage * f
    return (ux + r * math.cos(a), uy + r * math.sin(a))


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
        raise ValueError("tensions and points_bruts must have the same length")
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

# Dosage = flashs courts renouvelés : le module rouvre le relais seul au bout de DUREE_FLASH_S, donc le
# doseur ne peut pas tourner plus de ~0,6 s après la fin du cordon (avant : flashs de 5 s, le doseur
# continuait jusqu'à 5 s dans le vide à l'arrivée), ni après un plantage du PC.
DUREE_FLASH_S = 0.6
RENOUVELLEMENT_FLASH_S = 0.25
# Pannes consécutives avant d'abandonner le cordon. Une seule est rattrapable (le flash en cours dure encore) ; au-delà
# le cordon a un trou ou un mauvais débit : mieux vaut arrêter et le dire que finir « réussi ».
ECHECS_DOSAGE_MAX = 2
ECHECS_DEBIT_MAX = 3
# Suivi du débit : le point courant est cherché vers l'avant tant qu'on s'en rapproche, plus cette marge. Pas au-delà : un
# tracé qui repasse sur lui-même (recouvrement de jonction) a deux points au même endroit.
FENETRE_SUIVI_MM = 10.0
# Cadence du suivi de position quand la tension est en train de changer (rampes) ; sinon celle du robot (10 Hz).
PERIODE_RAMPE_S = 1 / 30
ANTICIPATION_RAMPE_S = 0.2


def _repere(cfg: dict, points_bruts: list[tuple[float, float]]):
    """Conversion canvas (plateau) -> robot, identique pour un cordon seul et pour une liste d'éléments.
    Renvoie `(points_robot, vers_canvas, erreur)` ; `erreur` est un message (rien ne doit bouger) ou None.
    Plateau calibré : tout point hors plateau ou hors course est REFUSÉ (jamais écrêté en silence).
    Sinon : bornage dans `limites` puis miroir `inverser_x/y` (ancien comportement)."""
    calib = cfg.get("calibration")
    if calib:
        from services.calibration import canvas_vers_robot, points_hors_limites, robot_vers_canvas
        course = cfg.get("limites_robot") or {"x": [0, 300], "y": [0, 320], "z": [0, 100]}
        hors = points_hors_limites(calib, points_bruts, course)
        if hors:
            liste = ", ".join(str(i + 1) for i in hors[:10]) + (" …" if len(hors) > 10 else "")
            return [], None, (f"path outside the table or outside the robot travel: points no. {liste} "
                              f"(table {calib['largeur_mm']:.0f} × {calib['profondeur_mm']:.0f} mm)")
        return ([canvas_vers_robot(calib, x, y) for x, y in points_bruts],
                lambda x, y: robot_vers_canvas(calib, x, y), None)
    limites = cfg.get("limites", {"x_min": 0, "x_max": 400, "y_min": 0, "y_max": 400})
    points = clamp_points(points_bruts, limites["x_min"], limites["x_max"], limites["y_min"], limites["y_max"])
    # repère canvas -> repère robot : miroir autour du centre des limites (le tracé reste dans le plateau)
    inv_x, inv_y = bool(cfg.get("inverser_x", False)), bool(cfg.get("inverser_y", False))
    somme_x = limites["x_min"] + limites["x_max"]
    somme_y = limites["y_min"] + limites["y_max"]

    def vers_robot(x: float, y: float) -> tuple[float, float]:
        return (somme_x - x if inv_x else x, somme_y - y if inv_y else y)

    return [vers_robot(x, y) for x, y in points], vers_robot, None       # un miroir est son propre inverse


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
    on_position: Callable[[float, float], None] | None = None,
    dosage: bool = True,
    retour_origine: bool = True,
    z_par_point: list[float] | None = None,
    deja_echantillonne: bool = False,
) -> None:
    """Exécute un cordon : simplification → approche du 1er point (sans dosage) → flash glissant
    → lignes M2 / arcs M3 → retrait."""
    points, vers_canvas, erreur = _repere(cfg, points_bruts)
    if erreur:
        on_erreur(erreur)
        return
    # courbe dense (1 mm) : la segmentation en lignes/arcs fait elle-même la simplification
    if not deja_echantillonne:                      # chemin calculé sur un relief : points et hauteurs vont ensemble
        points = reechantillonner(points, 1.0)
        points = lisser(points)
    if not points:
        on_erreur("empty path after simplification")
        return

    z_mm = cfg.get("z_depot_mm", 5.0)
    vitesse = cfg.get("vitesse_avance_mm_s", 50.0)
    mat = cfg.get("materiau", {})
    duree_retrait = mat.get("duree_retrait_s", 0.07)
    pause_retrait = mat.get("pause_avant_retrait_s", 0.07)

    # Z variable : un Z par point du chemin brut, interpolé sur le chemin ré-échantillonné comme les tensions
    z_chemin = None
    if z_par_point is not None and len(z_par_point) == len(points_bruts):
        z_chemin = list(z_par_point) if deja_echantillonne else interpoler_tensions(z_par_point, points_bruts, points)

    tensions_interpolees: list[float] | None = None
    if tensions is not None and len(tensions) == len(points_bruts):
        tensions_interpolees = interpoler_tensions(tensions, points_bruts, points)

    # Débit variable : appliqué PENDANT le mouvement, d'après la position estimée du robot (les callbacks
    # par point n'arrivent qu'à la fin d'un tronçon M7, donc trop tard : le débit restait constant).
    suivi_debit = {"k": 0, "v": None, "echecs": 0}
    # petite forme : la marge reste sous une demi-boucle, sinon elle atteint le second passage
    fenetre_mm = min(FENETRE_SUIVI_MM, sum(math.dist(a, b) for a, b in zip(points, points[1:])) / 4)
    pannes: list[str] = []                          # première panne du doseur qui a fait abandonner le cordon

    def _abandonner(message: str) -> None:
        """Panne du doseur pendant le tracé : couper le dosage, empêcher la suite du chemin, arrêter le robot (R4)."""
        if pannes or stop_event.is_set():           # après un ARRÊT, les refus du doseur sont normaux
            return
        pannes.append(message)
        stop_event.set()                            # aucun segment suivant
        _arreter_dosage()
        try:
            robot.arret_urgence()                   # le segment en cours
        except Exception:                           # noqa: BLE001 — la panne d'origine reste le message utile
            pass

    def _regler_debit(v: float) -> None:
        if stop_event.is_set():                 # après ARRÊT, plus aucune écriture de consigne (le suivi de position continue d'arriver)
            return
        if suivi_debit["v"] is not None and abs(v - suivi_debit["v"]) < 0.02:
            return
        try:
            doseur.regler_debit(v)
        except Exception as exc:                # noqa: BLE001
            suivi_debit["echecs"] += 1          # `v` non mémorisé : renvoyé à la prochaine position
            if suivi_debit["echecs"] >= ECHECS_DEBIT_MAX:
                _abandonner(f"flow setpoint could not be written to the dispenser: {exc}")
            return
        suivi_debit["v"], suivi_debit["echecs"] = v, 0

    def _debit_a_la_position(x: float, y: float) -> float | None:
        """Écrit la tension du point atteint ; renvoie la période de suivi voulue (None : la cadence normale)."""
        if tensions_interpolees is None:
            return None
        k = j = suivi_debit["k"]                       # le chemin ne revient pas en arrière
        meilleur = math.hypot(points[k][0] - x, points[k][1] - y)
        au_dela = 0.0                                  # longueur parcourue depuis le meilleur point trouvé
        while j + 1 < len(points) and au_dela <= fenetre_mm:
            au_dela += math.dist(points[j], points[j + 1])
            j += 1
            d = math.hypot(points[j][0] - x, points[j][1] - y)
            if d < meilleur:
                k, meilleur, au_dela = j, d, 0.0
        suivi_debit["k"] = k
        _regler_debit(tensions_interpolees[k])
        return PERIODE_RAMPE_S if _debit_va_changer(k) else None

    def _debit_va_changer(k: int) -> bool:
        reste = vitesse * ANTICIPATION_RAMPE_S
        while k + 1 < len(points) and reste > 0:
            if abs(tensions_interpolees[k + 1] - tensions_interpolees[k]) >= 0.02:
                return True
            reste -= math.dist(points[k], points[k + 1])
            k += 1
        return False

    def _on_position(x: float, y: float) -> float | None:
        periode = _debit_a_la_position(x, y)
        if on_position is not None:
            on_position(*vers_canvas(x, y))
        return periode

    def _on_point(i: int, x: float, y: float) -> None:
        on_point(i, *vers_canvas(x, y))

    _flash_stop = threading.Event()

    def _flash_glissant():
        # le premier flash est lancé par _demarrer_dosage() ; ici on le renouvelle avant qu'il expire
        echecs = 0
        while not _flash_stop.wait(timeout=RENOUVELLEMENT_FLASH_S):
            if stop_event.is_set():             # ARRÊT : le robot peut mettre des secondes à répondre, le dosage ne doit pas se rouvrir
                _arreter_dosage()
                break
            try:
                doseur.doser(DUREE_FLASH_S)
                echecs = 0
            except Exception as exc:            # noqa: BLE001
                if _flash_stop.is_set():        # le cordon vient de finir : le refus (suck-back) est attendu
                    break
                echecs += 1
                if echecs >= ECHECS_DOSAGE_MAX:
                    _abandonner(f"dispensing could not be renewed: {exc}")
                    break

    flash_thread = threading.Thread(target=_flash_glissant, daemon=True)

    def _demarrer_dosage() -> None:
        """Dosage immédiat (avant : premier flash seulement 4 s après le départ = cordon décalé),
        puis `pre_dosage_s` d'avance pour compenser la latence du doseur avant que le robot parte."""
        # tension de départ : celle du 1er point du profil, sinon la tension du matériau (débit constant)
        doseur.attendre_suckback()            # jamais de dosage pendant le suck-back du cordon précédent
        # écriture directe : sans la bonne consigne au départ, on ne dose pas (l'erreur remonte)
        depart_v = tensions_interpolees[0] if tensions_interpolees is not None else mat.get("tension_debit_V", 0.0)
        doseur.regler_debit(depart_v)
        suivi_debit["v"] = depart_v
        doseur.doser(DUREE_FLASH_S)
        flash_thread.start()
        # latence propre au produit (matériau) ; à défaut, le réglage global
        time.sleep(max(0.0, float(mat.get("pre_dosage_s", cfg.get("pre_dosage_s", 0.2)))))

    _dosage_arrete = threading.Event()

    def _arreter_dosage() -> None:
        """Coupe le dosage (idempotent) : arrête le renouvellement des flashs, ouvre le relais et
        vérifie par lecture ; 3 essais."""
        if _dosage_arrete.is_set():
            return
        _dosage_arrete.set()
        _flash_stop.set()
        for _ in range(3):
            try:
                doseur.couper_dosage()
                if not doseur.relay.relais()[doseur.CH_DOSAGE - 1]:
                    return
            except Exception:
                continue

    def _joindre_flash() -> None:
        if flash_thread.is_alive():          # jamais démarré si le robot n'a pas atteint le départ
            flash_thread.join(timeout=1.0)

    try:
        # le dosage ne démarre qu'une fois le robot arrivé au premier point
        robot.executer_chemin(points, z_mm if z_chemin is None else z_chemin, vitesse, _on_point, stop_event,
                              au_depart=_demarrer_dosage if dosage else None, progression=_on_position,
                              vitesse_approche_mm_s=cfg.get("vitesse_approche_mm_s", 30.0),
                              continu=cfg.get("trace_continu_m7", True),
                              arret_dosage=_arreter_dosage,
                              decalage_arret_dosage_s=float(cfg.get("decalage_arret_dosage_s", 0.0)),
                              tolerance_arc_mm=cfg.get("simplification_tolerance_mm", 0.5),
                              **({"sans_arcs": True} if z_chemin is not None else {}))
    except Exception as e:
        _flash_stop.set()
        _joindre_flash()
        try:
            doseur.arret_urgence()
        except Exception:
            pass
        on_erreur(pannes[0] if pannes else str(e))     # la panne du doseur est la cause, l'arrêt du robot l'effet
        return

    _flash_stop.set()
    _joindre_flash()

    if pannes:
        on_erreur(pannes[0])
        return

    if stop_event.is_set():
        on_erreur("stop requested")
        return

    if dosage:                                # essai à blanc : rien n'a été dosé, donc pas de retrait
        try:
            doseur.couper_dosage()
            time.sleep(pause_retrait)
            doseur.retraire(duree_retrait)
        except Exception as exc:
            on_erreur(f"bead drawn but the suck-back failed: {exc}")
            return
    if tensions_interpolees is not None:
        try:
            doseur.regler_debit(mat.get("tension_debit_V", 0.0))
        except Exception as exc:
            on_erreur(f"bead drawn but the flow setpoint could not be reset: {exc}")
            return
    if not retour_origine:                    # cordon d'une liste d'éléments : l'appelant gère le retour et la fin
        return
    retour = getattr(robot, "retour_position_initiale", None)
    if retour is not None:                    # cordon fini : le robot revient d'où il est parti
        try:
            retour(cfg.get("vitesse_approche_mm_s", 30.0))
        except Exception as e:
            on_erreur(f"bead finished but returning to the initial position failed: {e}")
            return
    on_fin()


def executer_point(x: float, y: float, duree_s: float, debit_v: float, z_depot: float, z_deplacement: float,
                   robot, doseur, cfg: dict, stop_event: threading.Event, sans_dosage: bool = False) -> None:
    """Un point de dosage (repère robot) : se placer au-dessus (Z de déplacement), descendre au Z de dépôt, doser
    `duree_s`, retrait, remonter. Un arrêt coupe le dosage et ne remonte pas (le robot est arrêté par R4).
    Les erreurs du doseur (défaut DI2, suck-back trop long) remontent à l'appelant, dosage coupé."""
    v = float(cfg.get("vitesse_approche_mm_s", 30.0))
    mat = cfg.get("materiau", {})
    if stop_event.is_set():
        return
    robot.deplacer_a(x, y, z_deplacement, v, z_en_dernier=False, stop_event=stop_event)
    if stop_event.is_set():
        return
    robot.deplacer_a(x, y, z_depot, v, z_en_dernier=True, stop_event=stop_event)
    if stop_event.is_set():
        return
    if not sans_dosage:
        doseur.attendre_suckback()
        doseur.regler_debit(debit_v)
        interrompu = False
        try:
            doseur.doser(duree_s)
            interrompu = stop_event.wait(max(1, round(duree_s * 10)) / 10)    # durée arrondie comme le relais ; réveil immédiat sur ARRÊT
        finally:
            doseur.couper_dosage()
        if interrompu:
            return
        time.sleep(float(mat.get("pause_avant_retrait_s", 0.07)))
        doseur.retraire(float(mat.get("duree_retrait_s", 0.07)))
        doseur.regler_debit(float(mat.get("tension_debit_V", 0.0)))
    robot.deplacer_a(x, y, z_deplacement, v, z_en_dernier=False, stop_event=stop_event)


# ------------------------------------------------------------------ liste d'éléments (Atelier)

DUREE_POINT_MIN_S, DUREE_POINT_MAX_S = 0.1, 60.0      # le relais travaille au dixième de seconde (0,05 s → 0 → erreur en plein tracé)


TOLERANCE_PIECE_MM = 0.1                     # découpage en lignes d'un chemin calculé sur un relief


def numero_de(e: dict, k: int) -> int:
    """Numéro affiché d'un élément : celui de la forme dans la liste de l'Atelier (`numero`, une forme remplie part en
    plusieurs cordons), sinon son rang `k` (1-based) dans la requête."""
    n = e.get("numero")
    return n if isinstance(n, int) and not isinstance(n, bool) and n >= 1 else k


def valider_projet(elements: list[dict], z_deplacement_mm, cfg: dict) -> str | None:
    """Message d'erreur (rien ne doit bouger) ou None. Vérifie TOUS les éléments avant le premier mouvement."""
    from services.robot import VITESSE_MAX_MM_S
    if not elements:
        return "nothing to run"
    calib = cfg.get("calibration")
    if not calib:
        return "table not calibrated: calibrate (Bench screen) before running a drawing"
    course = cfg.get("limites_robot") or {"x": [0, 300], "y": [0, 320], "z": [0, 100]}
    zmin, zmax = course.get("z", [0, 100])
    if not isinstance(z_deplacement_mm, (int, float)) or isinstance(z_deplacement_mm, bool) or not (zmin <= z_deplacement_mm <= zmax):
        return f"invalid travel Z ({z_deplacement_mm!r}): must be between {zmin} and {zmax} mm"
    for k, e in enumerate(elements, start=1):
        pre = f"element {numero_de(e, k)}: "
        z = e.get("z_depot_mm")
        if not isinstance(z, (int, float)) or not (zmin <= z <= zmax):
            return pre + f"dispense Z {z!r} out of range ({zmin} to {zmax} mm)"
        if z_deplacement_mm >= z:
            return (pre + f"the travel Z ({z_deplacement_mm:g} mm) must be smaller than the dispense Z ({z:g} mm): "
                    "on this robot, Z+ moves the tip down")
        if e.get("type") == "point":
            if not (DUREE_POINT_MIN_S <= e.get("duree_s", 0) <= DUREE_POINT_MAX_S):
                return pre + f"dot duration out of limits ({DUREE_POINT_MIN_S} to {DUREE_POINT_MAX_S:g} s)"
            if not (0.0 <= e.get("debit_v", -1) <= 10.0):
                return pre + "flow out of limits (0 to 10 V)"
            pts = [(e["x"], e["y"])]
        elif e.get("type") == "cordon":
            pts = [tuple(p) for p in e.get("points", [])]
            if len(pts) < 2:
                return pre + "a bead must have at least 2 points"
            tensions = e.get("tensions", [])
            if len(tensions) != len(pts):
                return pre + "flow voltages must be one per point"
            if any(not (0.0 <= v <= 10.0) for v in tensions):
                return pre + "flow voltage out of limits (0 to 10 V)"
            if not (0 < e.get("vitesse_mm_s", 0) <= VITESSE_MAX_MM_S):
                return pre + f"speed out of limits (0 to {VITESSE_MAX_MM_S:g} mm/s)"
            zs = e.get("z_mm")
            if zs is not None:                           # Z variable : une valeur par point, dans la course, plus bas que le Z de déplacement
                if len(zs) != len(pts):
                    return pre + "heights (Z) must be one per point"
                for z_i in zs:
                    if not isinstance(z_i, (int, float)) or not math.isfinite(z_i) or not (zmin <= z_i <= zmax):
                        return pre + f"height Z {z_i!r} out of range ({zmin} to {zmax} mm)"
                    if z_deplacement_mm >= z_i:
                        return (pre + f"the travel Z ({z_deplacement_mm:g} mm) must be smaller than every height Z ({z_i:g} mm): "
                                "on this robot, Z+ moves the tip down")
        else:
            return pre + f"unknown element type: {e.get('type')!r}"
        _, _, erreur = _repere(cfg, pts)
        if erreur:
            return pre + erreur
        erreur = _sous_le_plateau(calib, pts, e)
        if erreur:
            return pre + erreur
    return None


def _sous_le_plateau(calib: dict, pts: list[tuple[float, float]], e: dict) -> str | None:
    """Zéro du plateau mesuré : un Z demandé plus grand que le plateau au même point (Z+ descend) = dans le plateau."""
    from services.plateau import z_plateau
    if not calib.get("plan_z"):
        return None
    zs = e.get("z_mm") or [e["z_depot_mm"]] * len(pts)
    for (u, v), z in zip(pts, zs):
        sol = z_plateau(calib, u, v)
        if z > sol + 1e-6:
            return f"below the table at ({u:.0f}, {v:.0f}) mm: Z {z:.2f} mm, table at Z {sol:.2f} mm"
    return None


def executer_projet(
    elements: list[dict],
    z_deplacement_mm: float,
    robot: "ServiceRobot",
    doseur: "ServiceDoseur",
    cfg: dict,
    on_element: Callable[[int, int, str], None],
    on_position: Callable[[float, float], None],
    on_fin: Callable[[], None],
    on_erreur: Callable[[str], None],
    stop_event: threading.Event,
    sans_dosage: bool = False,
) -> None:
    """Exécute la liste dans l'ordre : pour chaque élément, monter au Z de déplacement puis se déplacer à ce Z, puis
    tracer le cordon (`executer_cordon`, sans retour intermédiaire) ou déposer le point. Retour à la position initiale
    une seule fois, à la fin. Un arrêt ou une erreur interrompt tout (`on_erreur` une seule fois, jamais de `on_fin`)."""
    msg = valider_projet(elements, z_deplacement_mm, cfg)
    if msg:
        on_erreur(msg)
        return
    v_approche = float(cfg.get("vitesse_approche_mm_s", 30.0))
    total = len(elements)
    for k, e in enumerate(elements):
        if stop_event.is_set():
            on_erreur("stop requested")
            return
        on_element(k, total, e["type"])
        try:
            if e["type"] == "point":
                (x, y), = _repere(cfg, [(e["x"], e["y"])])[0]
                executer_point(x, y, e["duree_s"], e["debit_v"], e["z_depot_mm"], z_deplacement_mm,
                               robot, doseur, cfg, stop_event, sans_dosage)
            else:
                pts = [tuple(p) for p in e["points"]]
                x0, y0 = _repere(cfg, pts)[0][0]
                robot.deplacer_a(x0, y0, z_deplacement_mm, v_approche, z_en_dernier=False, stop_event=stop_event)
                erreurs: list[str] = []
                cfg_e = {**cfg, "vitesse_avance_mm_s": e["vitesse_mm_s"], "z_depot_mm": e["z_depot_mm"]}
                exact = bool(e.get("relief")) or bool(e.get("chemin_exact"))
                if exact:                                    # pièce ou passe de remplissage : chemin pris tel quel, découpage fin
                    cfg_e.update(simplification_tolerance_mm=TOLERANCE_PIECE_MM)
                executer_cordon(pts, robot, doseur, cfg_e, lambda *a: None, lambda: None, erreurs.append, stop_event,
                                tensions=None if sans_dosage else e["tensions"],      # à blanc : la consigne de débit n'est pas touchée
                                on_position=on_position, dosage=not sans_dosage,
                                retour_origine=False, z_par_point=e.get("z_mm"), deja_echantillonne=exact)
                if erreurs:
                    on_erreur(f"element {numero_de(e, k + 1)}: {erreurs[0]}" if erreurs[0] != "stop requested" else erreurs[0])
                    return
        except Exception as exc:                  # défaut doseur, liaison robot… : tout s'arrête, dosage coupé
            try:
                doseur.couper_dosage()
            except Exception:
                pass
            on_erreur(f"element {numero_de(e, k + 1)}: {exc}")
            return
    if stop_event.is_set():
        on_erreur("stop requested")
        return
    try:
        robot.retour_position_initiale(v_approche)
    except Exception as exc:
        on_erreur(f"run finished but returning to the initial position failed: {exc}")
        return
    on_fin()
