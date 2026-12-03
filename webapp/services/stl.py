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
