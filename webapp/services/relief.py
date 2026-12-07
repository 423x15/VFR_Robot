"""Relief d'une pièce posée sur le plateau (pur) : hauteur de la surface au-dessus du dessous de la pièce.

Repère local : centre de la boîte englobante vue de dessus, u à droite, v vers l'avant (v = cy - y du STL), comme
`services/piece.py` et le front. La pose {u, v, angle_deg} place ce repère sur le plateau (angle positif = sens horaire à l'écran).
"""
from __future__ import annotations

import math

from services.stl import Triangle

CASE_MM = 2.0
CASES_GRILLE_MAX = 200_000
_EPS = 1e-9


class Relief:
    def __init__(self, triangles: list[Triangle], pose: dict):
        xs, ys, zs = ([p[i] for t in triangles for p in t] for i in range(3))
        cx, cy, bas = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, min(zs)
        self.largeur, self.profondeur = max(xs) - min(xs), max(ys) - min(ys)
        self.hauteur_max = max(zs) - bas
        self.pose = {k: float(pose[k]) for k in ("u", "v", "angle_deg")}
        a = math.radians(self.pose["angle_deg"])
        self._cos, self._sin = math.cos(a), math.sin(a)
        # chaque case garde ses triangles du plus haut au plus bas : la recherche s'arrête dès que rien ne peut dépasser
        cases: dict[tuple[int, int], list] = {}
        haut, aire_haute = None, -1.0
        for t in triangles:
            p = tuple((x - cx, cy - y, z - bas) for x, y, z in t)
            hz = max(q[2] for q in p)
            (ax, ay, az), (bx, by, bz), (ex, ey, ez) = p
            det = (bx - ax) * (ey - ay) - (ex - ax) * (by - ay)
            if abs(det) > _EPS:
                gx = ((bz - az) * (ey - ay) - (ez - az) * (by - ay)) / det
                gy = ((ez - az) * (bx - ax) - (bz - az) * (ex - ax)) / det
            else:
                gx = gy = None                                  # triangle vertical : seules ses arêtes comptent
            boite = (min(ax, bx, ex) - 1e-6, max(ax, bx, ex) + 1e-6, min(ay, by, ey) - 1e-6, max(ay, by, ey) + 1e-6)
            fiche = (hz, p, det, gx, gy, boite)
            if min(q[2] for q in p) >= self.hauteur_max - 1e-6 and abs(det) > aire_haute:
                aire_haute, haut = abs(det), (sum(q[0] for q in p) / 3, sum(q[1] for q in p) / 3)
            for i in range(int(min(q[0] for q in p) // CASE_MM), int(max(q[0] for q in p) // CASE_MM) + 1):
                for j in range(int(min(q[1] for q in p) // CASE_MM), int(max(q[1] for q in p) // CASE_MM) + 1):
                    cases.setdefault((i, j), []).append(fiche)
        for liste in cases.values():
            liste.sort(key=lambda f: -f[0])
        self._cases = cases
        if haut is None:                                        # pas de plat au sommet : le sommet le plus haut
            sommet = max((q for t in triangles for q in t), key=lambda q: q[2])
            haut = (sommet[0] - cx, cy - sommet[1])
        self.point_haut_local = [haut[0], haut[1]]
        demi_l, demi_p = self.largeur / 2, self.profondeur / 2
        self.empreinte_locale = [[-demi_l, -demi_p], [demi_l, -demi_p], [demi_l, demi_p], [-demi_l, demi_p]]

    # ------------------------------------------------------------------ repères
    def vers_plateau(self, x: float, y: float) -> tuple[float, float]:
        return (self.pose["u"] + x * self._cos - y * self._sin, self.pose["v"] + x * self._sin + y * self._cos)

    def vers_local(self, u: float, v: float) -> tuple[float, float]:
        du, dv = u - self.pose["u"], v - self.pose["v"]
        return (du * self._cos + dv * self._sin, -du * self._sin + dv * self._cos)

    @property
    def point_haut(self) -> tuple[float, float]:
        return self.vers_plateau(*self.point_haut_local)

    @property
    def empreinte(self) -> list[list[float]]:
        return [list(self.vers_plateau(*p)) for p in self.empreinte_locale]

    # ------------------------------------------------------------------ hauteurs
    def hauteur(self, u: float, v: float, rayon: float = 0.0) -> float:
        """Maximum EXACT de la surface sur le disque de centre (u, v) et de rayon `rayon` ; 0 s'il n'y a rien."""
        return self._local(*self.vers_local(u, v), rayon)

    def depasse(self, u: float, v: float, rayon: float, seuil: float) -> bool:
        """La surface dépasse-t-elle `seuil` quelque part sur le disque ? Même réponse que `hauteur(…) > seuil`
        (seuil positif), mais ne regarde que les triangles assez hauts et s'arrête au premier qui dépasse."""
        x, y = self.vers_local(u, v)
        for i in range(int((x - rayon) // CASE_MM), int((x + rayon) // CASE_MM) + 1):
            for j in range(int((y - rayon) // CASE_MM), int((y + rayon) // CASE_MM) + 1):
                for fiche in self._cases.get((i, j), ()):
                    if fiche[0] <= seuil:
                        break
                    if _max_sur_disque(fiche, x, y, rayon) > seuil:
                        return True
        return False

    def _local(self, x: float, y: float, r: float) -> float:
        meilleur = 0.0
        for i in range(int((x - r) // CASE_MM), int((x + r) // CASE_MM) + 1):
            for j in range(int((y - r) // CASE_MM), int((y + r) // CASE_MM) + 1):
                for fiche in self._cases.get((i, j), ()):
                    if fiche[0] <= meilleur + _EPS:
                        break
                    z = _max_sur_disque(fiche, x, y, r)
                    if z > meilleur:
                        meilleur = z
        return meilleur

    def grille(self, pas: float) -> dict:
        """Hauteurs aux centres des cases, en repère local (image du relief sur le plateau)."""
        pas = max(pas, math.sqrt(self.largeur * self.profondeur / CASES_GRILLE_MAX) * 1.01, 0.01)
        nx, ny = max(1, math.ceil(self.largeur / pas - 1e-6)), max(1, math.ceil(self.profondeur / pas - 1e-6))
        while nx * ny > CASES_GRILLE_MAX:
            pas *= 1.05
            nx, ny = max(1, math.ceil(self.largeur / pas - 1e-6)), max(1, math.ceil(self.profondeur / pas - 1e-6))
        u0, v0 = -self.largeur / 2, -self.profondeur / 2
        h = [round(self._local(u0 + (i + 0.5) * pas, v0 + (j + 0.5) * pas, 0.0), 3) for j in range(ny) for i in range(nx)]
        return {"pas": pas, "u0": u0, "v0": v0, "nx": nx, "ny": ny, "h": h}


def _dedans(p, det: float, x: float, y: float) -> bool:
    for k in range(3):
        a, b = p[k], p[(k + 1) % 3]
        if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) * (1 if det > 0 else -1) < -1e-7:
            return False
    return True


def _max_sur_disque(fiche, x: float, y: float, r: float) -> float:
    """Maximum du triangle sur le disque : le maximum d'un plan sur (disque ∩ triangle) est atteint au centre (r = 0),
    à un sommet dans le disque, sur une arête coupant le cercle, ou sur le cercle dans le sens de la pente."""
    _, p, det, gx, gy, (x0, x1, y0, y1) = fiche
    meilleur = -math.inf
    if x + r < x0 or x - r > x1 or y + r < y0 or y - r > y1:      # rien de ce triangle sous le disque
        return meilleur
    plan = gx is not None
    if plan and _dedans(p, det, x, y):
        meilleur = p[0][2] + gx * (x - p[0][0]) + gy * (y - p[0][1])
    if r <= 0:
        return meilleur
    for k in range(3):
        a, b = p[k], p[(k + 1) % 3]
        ax, ay = a[0] - x, a[1] - y
        if ax * ax + ay * ay <= r * r and a[2] > meilleur:
            meilleur = a[2]
        dx, dy = b[0] - a[0], b[1] - a[1]
        qa, qb, qc = dx * dx + dy * dy, 2 * (ax * dx + ay * dy), ax * ax + ay * ay - r * r
        delta = qb * qb - 4 * qa * qc
        if qa > _EPS and delta > 0:
            racine = math.sqrt(delta)
            for s in ((-qb - racine) / (2 * qa), (-qb + racine) / (2 * qa)):
                if 0 <= s <= 1:
                    z = a[2] + s * (b[2] - a[2])
                    if z > meilleur:
                        meilleur = z
    if plan:
        g = math.hypot(gx, gy)
        if g > _EPS:
            qx, qy = x + r * gx / g, y + r * gy / g
            if _dedans(p, det, qx, qy):
                meilleur = max(meilleur, p[0][2] + gx * (qx - p[0][0]) + gy * (qy - p[0][1]))
    return meilleur


class ReliefPlat:
    """Pièce plate sans STL (boîte, cale, feuilles) ou plateau nu : hauteur constante partout. Même interface que `Relief`
    pour `trajectoire_relief.geometrie` et `trajet.construire` (aperçu 3D)."""

    def __init__(self, epaisseur_mm: float = 0.0):
        self.hauteur_max = float(epaisseur_mm)
        self.point_haut = (0.0, 0.0)

    def hauteur(self, u: float, v: float, rayon: float = 0.0) -> float:
        return self.hauteur_max

    def depasse(self, u: float, v: float, rayon: float, seuil: float) -> bool:
        return self.hauteur_max > seuil
