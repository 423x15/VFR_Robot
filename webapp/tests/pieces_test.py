"""Pièces de test générées (aucun fichier client) : boîtier à gorge, plaque en L. Triangles orientés vers l'extérieur."""
from __future__ import annotations

import math
import struct


def _boucle(x0, y0, x1, y1, rayon, segments):
    """Rectangle à coins arrondis, sens direct, `segments + 1` points par coin (répétés si rayon = 0)."""
    centres = ((x1 - rayon, y0 + rayon, -90), (x1 - rayon, y1 - rayon, 0),
               (x0 + rayon, y1 - rayon, 90), (x0 + rayon, y0 + rayon, 180))
    pts = []
    for cx, cy, debut in centres:
        for k in range(segments + 1):
            a = math.radians(debut + 90 * k / segments)
            pts.append((round(cx + rayon * math.cos(a), 6), round(cy + rayon * math.sin(a), 6)))
    return pts


def _a(p, z):
    return (p[0], p[1], z)


def _anneau(ext, int_, z):
    """Face horizontale (normale +Z) entre deux boucles de même nombre de points."""
    n = len(ext)
    for i in range(n):
        j = (i + 1) % n
        yield (_a(ext[i], z), _a(ext[j], z), _a(int_[j], z))
        yield (_a(ext[i], z), _a(int_[j], z), _a(int_[i], z))


def _paroi(boucle, z0, z1, vers_interieur=False):
    n = len(boucle)
    for i in range(n):
        p, q = boucle[i], boucle[(i + 1) % n]
        if vers_interieur:
            p, q = q, p
        yield (_a(p, z0), _a(q, z0), _a(q, z1))
        yield (_a(p, z0), _a(q, z1), _a(p, z1))


def _eventail(boucle, centre, z, vers_le_haut=True):
    n = len(boucle)
    for i in range(n):
        p, q = boucle[i], boucle[(i + 1) % n]
        if not vers_le_haut:
            p, q = q, p
        yield (_a(centre, z), _a(p, z), _a(q, z))


def _binaire(triangles) -> bytes:
    utiles = [t for t in triangles if len(set(t)) == 3]
    corps = b"".join(struct.pack("<12fH", 0, 0, 0, *(c for p in t for c in p), 0) for t in utiles)
    return b"piece de test".ljust(80, b" ") + struct.pack("<I", len(utiles)) + corps


def boitier_gorge(rayon_ext: float = 6.0, rayon_int: float = 3.0, segments: int = 24) -> bytes:
    """Boîte 80 × 50 × 20 ; gorge de 3 de large et 2 de profondeur, bord extérieur à 4 du bord de la boîte."""
    boite = _boucle(0, 0, 80, 50, 0, segments)
    gorge_ext = _boucle(4, 4, 76, 46, rayon_ext, segments)
    gorge_int = _boucle(7, 7, 73, 43, rayon_int, segments)
    centre = (40, 25)
    return _binaire([
        *_anneau(boite, gorge_ext, 20), *_anneau(gorge_ext, gorge_int, 18), *_eventail(gorge_int, centre, 20),
        *_paroi(gorge_ext, 18, 20, vers_interieur=True), *_paroi(gorge_int, 18, 20), *_paroi(boite, 0, 20),
        *_eventail(boite, centre, 0, vers_le_haut=False)])


def plaque_l() -> bytes:
    """Prisme en L, z 0..5 : pièce asymétrique pour détecter un miroir."""
    c = [(0, 0), (40, 0), (40, 10), (10, 10), (10, 30), (0, 30)]
    faces = [(0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 5)]
    haut = [tuple(_a(c[i], 5) for i in f) for f in faces]
    bas = [tuple(_a(c[i], 0) for i in reversed(f)) for f in faces]
    return _binaire([*haut, *bas, *_paroi(c, 0, 5)])


def en_ascii(binaire: bytes) -> bytes:
    n = struct.unpack_from("<I", binaire, 80)[0]
    lignes = ["solid test"]
    for k in range(n):
        v = struct.unpack_from("<12f", binaire, 84 + 50 * k)
        lignes += [" facet normal 0 0 0", "  outer loop",
                   *[f"   vertex {v[i]!r} {v[i + 1]!r} {v[i + 2]!r}" for i in (3, 6, 9)], "  endloop", " endfacet"]
    return "\n".join(lignes + ["endsolid test", ""]).encode("ascii")


# ---------------------------------------------------------------- pièces en relief

def _quad(a, b, c, d):
    yield (a, b, c)
    yield (a, c, d)


def plan_incline(angle_deg: float = 30.0) -> bytes:
    """Coin : base 60 × 40, dessus incliné de `angle_deg`, point haut côté x = 60."""
    h = 60 * math.tan(math.radians(angle_deg))
    a, b, c, d = (0, 0, 0), (60, 0, 0), (60, 40, 0), (0, 40, 0)
    e, f = (60, 0, h), (60, 40, h)
    return _binaire([*_quad(a, e, f, d), *_quad(a, d, c, b), *_quad(b, c, f, e), (a, b, e), (d, f, c)])


def dome(pas: float = 2.0) -> bytes:
    """Base 80 × 80 ; dessus bombé de 2 (bords) à 12 (centre)."""
    def haut(x, y):
        return (x, y, 2 + 10 * max(0.0, 1 - ((x - 40) ** 2 + (y - 40) ** 2) / 900))
    n = round(80 / pas)
    t = []
    for i in range(n):
        for j in range(n):
            t += _quad(haut(i * pas, j * pas), haut((i + 1) * pas, j * pas), haut((i + 1) * pas, (j + 1) * pas), haut(i * pas, (j + 1) * pas))
    for i in range(n):
        a, b = i * pas, (i + 1) * pas
        for p, q in (((a, 0), (b, 0)), ((80, a), (80, b)), ((b, 80), (a, 80)), ((0, b), (0, a))):
            t += _quad((*p, 0), (*q, 0), haut(*q), haut(*p))
    bord = ([(i * pas, 0) for i in range(n)] + [(80, i * pas) for i in range(n)]       # dessous fermé, sans jonction en T
            + [(80 - i * pas, 80) for i in range(n)] + [(0, 80 - i * pas) for i in range(n)])
    t += _eventail(bord, (40, 40), 0, vers_le_haut=False)
    return _binaire(t)


def _extrusion(profil, largeur, bouchons):
    """Profil (x, z) en sens direct extrudé le long de y ; `bouchons` = rectangles (x0, z0, x1, z1) des extrémités."""
    t = []
    for (x0, z0), (x1, z1) in zip(profil, profil[1:] + profil[:1]):
        t += _quad((x0, 0, z0), (x0, largeur, z0), (x1, largeur, z1), (x1, 0, z1))
    for x0, z0, x1, z1 in bouchons:
        t += _quad((x0, 0, z0), (x1, 0, z0), (x1, 0, z1), (x0, 0, z1))
        t += _quad((x0, largeur, z0), (x0, largeur, z1), (x1, largeur, z1), (x1, largeur, z0))
    return _binaire(t)


def marche(bas: float = 5, haut: float = 15) -> bytes:
    """40 × 40 : moitié gauche haute de `bas`, moitié droite de `haut`."""
    profil = [(0, 0), (20, 0), (40, 0), (40, haut), (20, haut), (20, bas), (0, bas)]
    cotes = _extrusion(profil, 40, [])
    t = [struct.unpack_from("<9f", cotes, 96 + 50 * k) for k in range(struct.unpack_from("<I", cotes, 80)[0])]
    t = [(v[0:3], v[3:6], v[6:9]) for v in t]
    # extrémités sans jonction en T : le maillage doit être fermé
    for polygone in ([(0, 0), (20, 0), (20, bas), (0, bas)], [(40, 0), (40, haut), (20, haut), (20, bas), (20, 0)]):
        for p, q in zip(polygone[1:], polygone[2:]):
            a = polygone[0]
            t.append(((a[0], 0, a[1]), (p[0], 0, p[1]), (q[0], 0, q[1])))
            t.append(((a[0], 40, a[1]), (q[0], 40, q[1]), (p[0], 40, p[1])))
    return _binaire(t)


def rainure_etroite() -> bytes:
    """Bloc 40 × 40 × 20 avec une rainure de 1,2 de large et 15 de profondeur au milieu."""
    return _extrusion([(0, 0), (40, 0), (40, 20), (20.6, 20), (20.6, 5), (19.4, 5), (19.4, 20), (0, 20)], 40,
                      [(0, 0, 19.4, 20), (19.4, 0, 20.6, 5), (20.6, 0, 40, 20)])


def plaque_trouee() -> bytes:
    """Plaque 40 × 40 × 5 avec un trou traversant 10 × 10 au centre."""
    ext, trou = [(0, 0), (40, 0), (40, 40), (0, 40)], [(15, 15), (25, 15), (25, 25), (15, 25)]
    t = []
    for i in range(4):
        j = (i + 1) % 4
        t += _quad((*ext[i], 5), (*ext[j], 5), (*trou[j], 5), (*trou[i], 5))
        t += _quad((*ext[i], 0), (*trou[i], 0), (*trou[j], 0), (*ext[j], 0))
        t += _quad((*ext[i], 0), (*ext[j], 0), (*ext[j], 5), (*ext[i], 5))
        t += _quad((*trou[j], 0), (*trou[i], 0), (*trou[i], 5), (*trou[j], 5))
    return _binaire(t)


def paroi(distance: float, hauteur: float = 20.0) -> bytes:
    """Dalle 80 × 40 × 1 avec un muret de 5 dont la face proche est à `distance` à droite du milieu (x = 40)."""
    a, b = 40 + distance, 45 + distance
    profil = [(0, 0), (a, 0), (b, 0), (80, 0), (80, 1), (b, 1), (b, hauteur), (a, hauteur), (a, 1), (0, 1)]
    return _extrusion(profil, 40, [(0, 0, a, 1), (a, 0, b, 1), (b, 0, 80, 1), (a, 1, b, hauteur)])
