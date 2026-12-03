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
