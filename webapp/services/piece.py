"""Géométrie d'une pièce STL (pur) : faces horizontales vers le haut, boucles de bord, trajectoires.

Repère de la pièce : celui du STL (Z vers le haut). Repère LOCAL des trajectoires : origine au centre de la boîte
englobante vue de dessus, u vers la droite, v vers l'avant (donc v = -(y - cy)), comme sur le plateau.
Une face non gérée est refusée (ErreurPiece), jamais approximée.
"""
from __future__ import annotations

import math
from statistics import median

from services.stl import ErreurPiece, Triangle

TOLERANCE_MM = 0.1
ANGLE_FACE_DEG = 0.5
Z_FACE_MM = 0.01
POINTS_MAX_BOUCLE = 3000
FUSION_MM = 1e-3
PAS_CHEMIN_MM = 1.0
_PAS_CONTROLE_MM = 0.5

Point = tuple[float, float]


# ------------------------------------------------------------------ outils 2D

def _aire(boucle: list[Point]) -> float:
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(boucle, boucle[1:] + boucle[:1])) / 2


def _distance_segment(p: Point, a: Point, b: Point) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    l2 = dx * dx + dy * dy
    t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def _distance_boucle(p: Point, boucle: list[Point]) -> float:
    return min(_distance_segment(p, a, b) for a, b in zip(boucle, boucle[1:] + boucle[:1]))


def _echantillons(boucle: list[Point], pas: float) -> list[Point]:
    """Sommets et points intermédiaires d'une boucle fermée, espacés d'au plus `pas`."""
    sortie = []
    for a, b in zip(boucle, boucle[1:] + boucle[:1]):
        n = max(1, math.ceil(math.dist(a, b) / pas - 1e-9))
        sortie += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n)]
    return sortie


def _simplifier(boucle: list[Point]) -> list[Point]:
    """Retire les points confondus et alignés."""
    pts = [p for i, p in enumerate(boucle) if math.dist(p, boucle[i - 1]) > 1e-4]
    sortie = []
    for i, p in enumerate(pts):
        a, b = pts[i - 1], pts[(i + 1) % len(pts)]
        v1, v2 = (p[0] - a[0], p[1] - a[1]), (b[0] - p[0], b[1] - p[1])
        angle = math.atan2(v1[0] * v2[1] - v1[1] * v2[0], v1[0] * v2[0] + v1[1] * v2[1])
        if abs(angle) > math.radians(0.05):
            sortie.append(p)
    return sortie


def _se_croise(boucle: list[Point]) -> bool:
    def sens(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    segments = list(zip(boucle, boucle[1:] + boucle[:1]))
    n = len(segments)
    for i in range(n):
        a, b = segments[i]
        for j in range(i + 2, n if i else n - 1):
            c, d = segments[j]
            if sens(a, b, c) * sens(a, b, d) < 0 and sens(c, d, a) * sens(c, d, b) < 0:
                return True
    return False


_TROP_GRAND = "inset too large for this outline: the path would cross itself or leave the face"


def decaler(boucle: list[Point], d: float) -> list[Point]:
    """Décalage de `d` mm vers l'intérieur (résultat en sens direct). Chaque arête est translatée ; une arête qui
    s'inverse (arrondi de rayon inférieur à `d`) disparaît au profit de l'intersection de ses voisines."""
    pts = _simplifier([(float(x), float(y)) for x, y in boucle])
    if len(pts) < 3:
        raise ErreurPiece("outline too small or degenerate")
    if len(pts) > POINTS_MAX_BOUCLE:
        raise ErreurPiece(f"outline too detailed (more than {POINTS_MAX_BOUCLE} points): export a coarser mesh")
    if _aire(pts) < 0:
        pts.reverse()
    if d == 0:
        return pts
    aretes = []                                              # (point de la droite décalée, direction unitaire)
    for a, b in zip(pts, pts[1:] + pts[:1]):
        l = math.dist(a, b)
        t = ((b[0] - a[0]) / l, (b[1] - a[1]) / l)
        aretes.append(((a[0] - t[1] * d, a[1] + t[0] * d), t))

    def croisement(e1, e2) -> Point:
        (p, t), (q, s) = e1, e2
        det = t[0] * s[1] - t[1] * s[0]
        if abs(det) < 1e-9:
            if t[0] * s[0] + t[1] * s[1] < 0:
                raise ErreurPiece(_TROP_GRAND)
            return q
        k = ((q[0] - p[0]) * s[1] - (q[1] - p[1]) * s[0]) / det
        return (p[0] + k * t[0], p[1] + k * t[1])

    while True:
        n = len(aretes)
        if n < 3:
            raise ErreurPiece(_TROP_GRAND)
        sommets = [croisement(aretes[i - 1], aretes[i]) for i in range(n)]
        longueurs = [(sommets[(i + 1) % n][0] - sommets[i][0]) * aretes[i][1][0]
                     + (sommets[(i + 1) % n][1] - sommets[i][1]) * aretes[i][1][1] for i in range(n)]
        pire = min(range(n), key=longueurs.__getitem__)
        if longueurs[pire] > -1e-9:
            break
        del aretes[pire]
    sommets = [p for i, p in enumerate(sommets) if math.dist(p, sommets[i - 1]) > 1e-6]
    if (len(sommets) < 3 or _aire(sommets) <= 1e-6 or _se_croise(sommets)
            or any(_distance_boucle(q, pts) < d - TOLERANCE_MM for q in _echantillons(sommets, _PAS_CONTROLE_MM))):
        raise ErreurPiece(_TROP_GRAND)
    return sommets


# ------------------------------------------------------------------ faces

def _horizontale(a, b, c) -> float | None:
    """Aire du triangle s'il est horizontal et tourné vers le haut, sinon None."""
    ux, uy, uz = (b[i] - a[i] for i in range(3))
    vx, vy, vz = (c[i] - a[i] for i in range(3))
    n = (uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
    norme = math.hypot(*n)
    if norme < 1e-9 or n[2] / norme < math.cos(math.radians(ANGLE_FACE_DEG)):
        return None
    if max(a[2], b[2], c[2]) - min(a[2], b[2], c[2]) > Z_FACE_MM:
        return None
    return norme / 2


def _boucles(indices: list[tuple[int, int, int]]) -> list[list[int]] | None:
    """Boucles de bord d'un groupe de triangles ; None si le bord se pince (sommet partagé par deux boucles)."""
    orientees = {(t[i], t[(i + 1) % 3]) for t in indices for i in range(3)}
    suivant: dict[int, int] = {}
    for a, b in orientees:
        if (b, a) not in orientees:
            if a in suivant:
                return None
            suivant[a] = b
    boucles = []
    while suivant:
        depart = min(suivant)
        boucle, s = [], depart
        while s in suivant:
            boucle.append(s)
            s = suivant.pop(s)
        if s != depart:
            return None
        boucles.append(boucle)
    return boucles


def analyser(triangles: list[Triangle]) -> dict:
    sommets: list[list[float]] = []
    exacts: dict[tuple, int] = {}
    cases: dict[tuple, list[int]] = {}

    def rang(p) -> int:
        """Fusion à FUSION_MM près (bruit des flottants) : on cherche dans la case du point et ses voisines."""
        if p in exacts:
            return exacts[p]
        case = tuple(math.floor(c / FUSION_MM) for c in p)
        for dx in (0, -1, 1):
            for dy in (0, -1, 1):
                for dz in (0, -1, 1):
                    for k in cases.get((case[0] + dx, case[1] + dy, case[2] + dz), ()):
                        if all(abs(sommets[k][i] - p[i]) <= FUSION_MM for i in range(3)):
                            exacts[p] = k
                            return k
        exacts[p] = len(sommets)
        cases.setdefault(case, []).append(len(sommets))
        sommets.append([round(c, 4) for c in p])
        return exacts[p]

    indices = [(rang(a), rang(b), rang(c)) for a, b, c in triangles]
    bornes = [(min(c), max(c)) for c in zip(*sommets)]

    aires = {}
    for k, t in enumerate(indices):
        if len(set(t)) == 3:
            a = _horizontale(*(sommets[i] for i in t))
            if a is not None:
                aires[k] = a
    par_arete: dict[frozenset, list[int]] = {}
    for k in aires:
        t = indices[k]
        for i in range(3):
            par_arete.setdefault(frozenset((t[i], t[(i + 1) % 3])), []).append(k)

    toutes = {(t[i], t[(i + 1) % 3]) for t in indices for i in range(3)}
    vus: set[int] = set()
    faces = []
    for germe in aires:
        if germe in vus:
            continue
        z = sommets[indices[germe][0]][2]
        groupe, pile = [], [germe]
        vus.add(germe)
        while pile:
            k = pile.pop()
            groupe.append(k)
            t = indices[k]
            for i in range(3):
                for voisin in par_arete[frozenset((t[i], t[(i + 1) % 3]))]:
                    if voisin not in vus and abs(sommets[indices[voisin][0]][2] - z) <= Z_FACE_MM:
                        vus.add(voisin)
                        pile.append(voisin)
        faces.append(_face(groupe, indices, sommets, aires, z, bornes[2][1], toutes))
    faces.sort(key=lambda f: -f["aire_mm2"])
    for i, f in enumerate(faces):
        f["id"] = i
    return {"dimensions": [round(h - b, 4) for b, h in bornes], "sommets": sommets,
            "triangles": [list(t) for t in indices], "faces": faces}


def _face(groupe, indices, sommets, aires, z, z_max, toutes) -> dict:
    brutes = _boucles([indices[k] for k in groupe])
    # chaque arête du bord doit être reprise par un triangle voisin (paroi) : sinon le maillage est ouvert ou la face est
    # coupée par une jonction en T, et un « bord » traverserait la vraie face
    if brutes and any((b[(i + 1) % len(b)], b[i]) not in toutes for b in brutes for i in range(len(b))):
        brutes = None
    boucles = [_simplifier([tuple(sommets[i][:2]) for i in b]) for b in brutes or []]
    boucles = [b if _aire(b) > 0 else b[::-1] for b in boucles if len(b) >= 3]
    boucles.sort(key=lambda b: -_aire(b))
    nature = "other" if brutes is None or len(boucles) != len(brutes) else {1: "solid", 2: "ring"}.get(len(boucles), "other")
    largeur = None
    if nature == "ring" and sum(map(len, boucles)) <= 2 * POINTS_MAX_BOUCLE:
        largeur = round(median(_distance_boucle(p, boucles[0]) for p in boucles[1]), 4)
    return {"id": 0, "z": round(z, 4), "profondeur_mm": round(z_max - z, 4),
            "aire_mm2": round(sum(aires[k] for k in groupe), 3), "nature": nature, "largeur_mm": largeur,
            "triangles": sorted(groupe), "boucles": [[list(p) for p in b] for b in boucles]}


# ------------------------------------------------------------------ trajectoires

def _face_demandee(piece: dict, face_id: int) -> dict:
    face = next((f for f in piece["faces"] if f["id"] == face_id), None)
    if face is None:
        raise ErreurPiece("unknown face")
    if face["nature"] == "other":
        raise ErreurPiece("this face is not supported: only a plain face or a ring (one hole) of a closed mesh can be used")
    return face


def _trajectoire(piece: dict, face: dict, boucle: list[Point]) -> dict:
    xs, ys = ([s[i] for s in piece["sommets"]] for i in (0, 1))
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2

    def local(p) -> list[float]:
        return [round(p[0] - cx, 4), round(cy - p[1], 4)]

    # chemin dense : le débit est évalué à chaque point (profils, pinceau)
    dense = [local(p) for p in _echantillons(boucle, PAS_CHEMIN_MM)]
    dense.append(list(dense[0]))
    empreinte = [local(p) for p in ((min(xs), min(ys)), (max(xs), min(ys)), (max(xs), max(ys)), (min(xs), max(ys)))]
    return {"chemin_local": dense, "empreinte": empreinte,
            "longueur_mm": round(sum(math.dist(a, b) for a, b in zip(boucle, boucle[1:] + boucle[:1])), 3),
            "largeur_mm": face["largeur_mm"], "hauteur_piece_mm": piece["dimensions"][2],
            "profondeur_face_mm": face["profondeur_mm"]}


def ligne_mediane(piece: dict, face_id: int) -> dict:
    """Milieu d'une gorge : face en anneau de largeur constante."""
    face = _face_demandee(piece, face_id)
    if face["nature"] != "ring" or not face["largeur_mm"]:
        raise ErreurPiece("a centerline needs a ring face (a groove floor or a rim): use an outline for this face")
    exterieure, interieure = ([tuple(p) for p in b] for b in face["boucles"])
    d = face["largeur_mm"] / 2
    mediane = decaler(exterieure, d)
    # largeur constante : tout le bord intérieur doit être à `d` de la ligne (le bord extérieur l'est par construction)
    if any(abs(_distance_boucle(q, mediane) - d) > TOLERANCE_MM for q in _echantillons(interieure, _PAS_CONTROLE_MM)):
        raise ErreurPiece("this ring does not have a constant width: no centerline can be drawn")
    return _trajectoire(piece, face, mediane)


def contour(piece: dict, face_id: int, retrait_mm: float) -> dict:
    """Bord extérieur d'une face, en retrait de `retrait_mm` vers l'intérieur."""
    face = _face_demandee(piece, face_id)
    if not (math.isfinite(retrait_mm) and retrait_mm >= 0):
        raise ErreurPiece("the inset must be zero or a positive number of millimetres")
    boucles = [[tuple(p) for p in b] for b in face["boucles"]]
    chemin = decaler(boucles[0], retrait_mm)
    # anneau : la ligne doit rester entre le bord extérieur et le trou, quel que soit l'endroit
    if retrait_mm > 0 and any(_distance_boucle(q, boucles[0]) < retrait_mm + TOLERANCE_MM
                              for trou in boucles[1:] for q in _echantillons(trou, _PAS_CONTROLE_MM)):
        raise ErreurPiece("inset too large for this ring: the path would reach the inner edge or leave the face")
    return _trajectoire(piece, face, chemin)


# ------------------------------------------------------------------ régions lisses (faces inclinées ou courbes)

PENTE_REGION_MAX_DEG = 80.0
AIRE_REGION_MIN_MM2 = 4.0
REGIONS_MAX = 40


def regions(piece: dict, angle_max_deg: float = 20.0) -> list[dict]:
    """Zones lisses tournées vers le haut : triangles voisins dont les normales diffèrent de moins de `angle_max_deg`.
    `bord` = contour extérieur vu de dessus, repère local, fermé ; None si le maillage n'y est pas fermé."""
    sommets, triangles = piece["sommets"], piece["triangles"]
    normales, aires = {}, {}
    seuil_haut, seuil_lisse = math.cos(math.radians(PENTE_REGION_MAX_DEG)), math.cos(math.radians(angle_max_deg))
    for k, t in enumerate(triangles):
        if len(set(t)) < 3:
            continue
        a, b, c = (sommets[i] for i in t)
        u, v = [b[i] - a[i] for i in range(3)], [c[i] - a[i] for i in range(3)]
        n = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
        l = math.hypot(*n)
        if l > 1e-9 and n[2] / l > seuil_haut:
            normales[k], aires[k] = tuple(x / l for x in n), l / 2
    par_arete: dict[frozenset, list[int]] = {}
    for k in normales:
        t = triangles[k]
        for i in range(3):
            par_arete.setdefault(frozenset((t[i], t[(i + 1) % 3])), []).append(k)
    toutes = {(t[i], t[(i + 1) % 3]) for t in triangles for i in range(3)}
    groupes, vus = [], set()
    for germe in normales:
        if germe in vus:
            continue
        groupe, pile = [], [germe]
        vus.add(germe)
        while pile:
            k = pile.pop()
            groupe.append(k)
            t = triangles[k]
            for i in range(3):
                for v in par_arete[frozenset((t[i], t[(i + 1) % 3]))]:
                    if v not in vus and sum(x * y for x, y in zip(normales[k], normales[v])) >= seuil_lisse:
                        vus.add(v)
                        pile.append(v)
        groupes.append((sum(aires[k] for k in groupe), groupe))
    groupes.sort(key=lambda g: -g[0])
    xs, ys = ([s[i] for s in sommets] for i in (0, 1))
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    sortie = []
    for aire, groupe in groupes[:REGIONS_MAX]:
        if aire < AIRE_REGION_MIN_MM2:
            break
        sortie.append({"id": len(sortie), "triangles": sorted(groupe), "aire_mm2": round(aire, 2),
                       "bord": _bord_region([triangles[k] for k in groupe], sommets, toutes, cx, cy)})
    return sortie


def _bord_region(indices, sommets, toutes, cx, cy) -> list | None:
    boucles = _boucles(indices)
    if not boucles or any((b[(i + 1) % len(b)], b[i]) not in toutes for b in boucles for i in range(len(b))):
        return None
    plans = [_simplifier([tuple(sommets[i][:2]) for i in b]) for b in boucles]
    plans = [b for b in plans if len(b) >= 3]
    if not plans:
        return None
    exterieure = max(plans, key=lambda b: abs(_aire(b)))
    if len(exterieure) > POINTS_MAX_BOUCLE:
        return None
    dense = [[round(x - cx, 4), round(cy - y, 4)] for x, y in _echantillons(exterieure, PAS_CHEMIN_MM)]
    return dense + [list(dense[0])]


def aretes_ouvertes(piece: dict) -> int:
    """Arêtes sans triangle voisin. Sur un maillage ouvert, la surface manquante passerait pour du vide."""
    arete = {(t[i], t[(i + 1) % 3]) for t in piece["triangles"] if len(set(t)) == 3 for i in range(3)}
    return sum(1 for a, b in arete if (b, a) not in arete)
