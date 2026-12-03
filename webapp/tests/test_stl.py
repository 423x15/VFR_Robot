"""Lecture STL (binaire et ASCII), en millimètres."""
import struct
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent))

from pieces_test import boitier_gorge, en_ascii
from services import stl
from services.stl import ErreurPiece, lire_stl


def test_binaire_et_ascii_donnent_les_memes_triangles():
    b = boitier_gorge()
    assert len(lire_stl(b)) == len(lire_stl(en_ascii(b))) > 100


def test_boite_englobante():
    pts = [p for t in lire_stl(boitier_gorge()) for p in t]
    assert [(min(c), max(c)) for c in zip(*pts)] == [(0, 80), (0, 50), (0, 20)]


def test_binaire_dont_l_entete_commence_par_solid():
    b = boitier_gorge()
    assert len(lire_stl(b"solid cao".ljust(80, b" ") + b[80:])) == len(lire_stl(b))


@pytest.mark.parametrize("donnees", [b"", b"bonjour", b"solid x\nendsolid x\n", bytes(84), boitier_gorge()[:-7],
                                     en_ascii(boitier_gorge())[:500]])
def test_fichiers_illisibles_refuses(donnees):
    with pytest.raises(ErreurPiece):
        lire_stl(donnees)


def test_coordonnee_non_finie_refusee():
    b = bytearray(boitier_gorge())
    struct.pack_into("<f", b, 84 + 12, float("nan"))
    with pytest.raises(ErreurPiece, match="invalid coordinate"):
        lire_stl(bytes(b))


def test_limites(monkeypatch):
    monkeypatch.setattr(stl, "TRIANGLES_MAX", 10)
    with pytest.raises(ErreurPiece, match="too many triangles"):
        lire_stl(boitier_gorge())
    monkeypatch.setattr(stl, "TAILLE_MAX", 100)
    with pytest.raises(ErreurPiece, match="too large"):
        lire_stl(boitier_gorge())
