"""Lecture d'un fichier STL (binaire ou ASCII), unité : millimètre. Les normales du fichier sont ignorées :
l'ordre des sommets (sens direct vu de l'extérieur) fait foi."""
from __future__ import annotations

import math
import struct

TAILLE_MAX = 10 * 1024 * 1024
TRIANGLES_MAX = 200_000

Sommet = tuple[float, float, float]
Triangle = tuple[Sommet, Sommet, Sommet]


class ErreurPiece(Exception):
    """Pièce refusée (message in English, shown as is)."""


_ILLISIBLE = "unreadable file: export the part as an STL file (binary or ASCII)"


def _binaire(donnees: bytes) -> list[Triangle] | None:
    if len(donnees) < 84:
        return None
    n = struct.unpack_from("<I", donnees, 80)[0]
    if len(donnees) != 84 + 50 * n:
        return None
    _verifier_nombre(n)
    triangles = []
    for k in range(n):
        v = struct.unpack_from("<9f", donnees, 84 + 50 * k + 12)
        triangles.append((v[0:3], v[3:6], v[6:9]))
    return triangles


def _ascii(donnees: bytes) -> list[Triangle]:
    try:
        texte = donnees.decode("ascii")
    except UnicodeDecodeError:
        raise ErreurPiece(_ILLISIBLE) from None
    if not texte.lstrip().startswith("solid") or "endsolid" not in texte:
        raise ErreurPiece(_ILLISIBLE)
    sommets: list[Sommet] = []
    for ligne in texte.splitlines():
        mots = ligne.split()
        if not mots or mots[0] != "vertex":
            continue
        try:
            x, y, z = (float(m) for m in mots[1:])
        except ValueError:
            raise ErreurPiece(_ILLISIBLE) from None
        sommets.append((x, y, z))
        if len(sommets) > 3 * TRIANGLES_MAX:
            _verifier_nombre(TRIANGLES_MAX + 1)
    if len(sommets) % 3:
        raise ErreurPiece(_ILLISIBLE)
    return [tuple(sommets[i:i + 3]) for i in range(0, len(sommets), 3)]


def _verifier_nombre(n: int) -> None:
    if n > TRIANGLES_MAX:
        raise ErreurPiece(f"too many triangles (maximum {TRIANGLES_MAX}): export the part with a coarser mesh")


def lire_stl(donnees: bytes) -> list[Triangle]:
    if len(donnees) > TAILLE_MAX:
        raise ErreurPiece(f"file too large (maximum {TAILLE_MAX // (1024 * 1024)} MB)")
    triangles = _binaire(donnees)
    if triangles is None:
        triangles = _ascii(donnees)
    if not triangles:
        raise ErreurPiece("the file contains no triangle")
    if not all(math.isfinite(c) and abs(c) < 1e5 for t in triangles for p in t for c in p):
        raise ErreurPiece("invalid coordinate in the file")
    return triangles


def ecrire_stl(triangles: list[Triangle]) -> bytes:
    """STL binaire (normales recalculées depuis l'ordre des sommets)."""
    sortie = bytearray(b"VFR oriented part".ljust(80, b" "))
    sortie += struct.pack("<I", len(triangles))
    for a, b, c in triangles:
        u = [b[i] - a[i] for i in range(3)]
        v = [c[i] - a[i] for i in range(3)]
        n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
        lg = math.sqrt(sum(x * x for x in n)) or 1.0
        sortie += struct.pack("<12fH", *(x / lg for x in n), *a, *b, *c, 0)
    return bytes(sortie)


def normale(t: Triangle) -> tuple[float, float, float]:
    """Normale unitaire extérieure (ordre direct des sommets) ; ErreurPiece si le triangle est plat."""
    a, b, c = t
    u = [b[i] - a[i] for i in range(3)]
    v = [c[i] - a[i] for i in range(3)]
    n = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
    lg = math.sqrt(sum(x * x for x in n))
    if lg < 1e-12:
        raise ErreurPiece("this face is degenerate: pick another one")
    return (n[0] / lg, n[1] / lg, n[2] / lg)


def orienter(triangles: list[Triangle], n: tuple[float, float, float]) -> list[Triangle]:
    """Tourne la pièce pour que la face de normale extérieure `n` soit posée sur le plateau (normale vers le bas, -Z),
    puis la remet sur Z = 0. Rotation de Rodrigues de `n` vers (0, 0, -1)."""
    cible = (0.0, 0.0, -1.0)
    ax = (n[1] * cible[2] - n[2] * cible[1], n[2] * cible[0] - n[0] * cible[2], n[0] * cible[1] - n[1] * cible[0])
    s = math.sqrt(sum(x * x for x in ax))
    c = sum(n[i] * cible[i] for i in range(3))
    if s < 1e-9:
        if c > 0:                                   # déjà posée sur cette face
            r = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
        else:                                       # face vers le haut : demi-tour autour de X
            r = [[1, 0, 0], [0, -1, 0], [0, 0, -1]]
    else:
        k = [x / s for x in ax]
        kx = [[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]]
        kk = [[sum(kx[i][m] * kx[m][j] for m in range(3)) for j in range(3)] for i in range(3)]
        r = [[(1 if i == j else 0) + s * kx[i][j] + (1 - c) * kk[i][j] for j in range(3)] for i in range(3)]
    tourner = lambda p: tuple(sum(r[i][j] * p[j] for j in range(3)) for i in range(3))
    sortie = [tuple(tourner(p) for p in t) for t in triangles]
    bas = min(p[2] for t in sortie for p in t)
    return [tuple((p[0], p[1], p[2] - bas) for p in t) for t in sortie]


def face_plane(triangles: list[Triangle], k: int, tolerance_deg: float = 3.0) -> tuple[tuple[float, float, float], list[int]]:
    """Face plane contenant le triangle `k` : triangles voisins (arête commune) de même normale à `tolerance_deg` près.
    Renvoie (normale moyenne pondérée par l'aire, indices des triangles). Évite qu'un clic sur un petit triangle d'un grand
    méplat, ou un maillage irrégulier, donne une orientation de travers."""
    cle = lambda p: tuple(round(c, 3) for c in p)
    par_arete: dict[frozenset, list[int]] = {}
    for i, t in enumerate(triangles):
        for j in range(3):
            par_arete.setdefault(frozenset((cle(t[j]), cle(t[(j + 1) % 3]))), []).append(i)
    n0 = normale(triangles[k])
    seuil = math.cos(math.radians(tolerance_deg))
    vus, pile, somme = {k}, [k], [0.0, 0.0, 0.0]
    while pile:
        i = pile.pop()
        a, b, c = triangles[i]
        u = [b[m] - a[m] for m in range(3)]
        v = [c[m] - a[m] for m in range(3)]
        n = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
        somme = [somme[m] + n[m] for m in range(3)]                    # |n| = 2 × aire : pondération par l'aire
        for j in range(3):
            for voisin in par_arete[frozenset((cle(triangles[i][j]), cle(triangles[i][(j + 1) % 3])))]:
                if voisin in vus:
                    continue
                try:
                    nv = normale(triangles[voisin])
                except ErreurPiece:
                    continue
                if sum(nv[m] * n0[m] for m in range(3)) >= seuil:
                    vus.add(voisin); pile.append(voisin)
    lg = math.sqrt(sum(x * x for x in somme)) or 1.0
    return (somme[0] / lg, somme[1] / lg, somme[2] / lg), sorted(vus)
