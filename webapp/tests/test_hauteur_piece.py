"""Contrôles de hauteur d'un cordon issu d'une pièce (Z+ fait descendre la pointe) et lissage du chemin."""
import math
import sys
import threading
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))
sys.path.insert(0, str(Path(__file__).parent))

from pieces_test import boitier_gorge
from test_execution_projet import CFG_CAL, FauxDoseur, FauxRobot, Journal, cordon, point
from services.piece import analyser, ligne_mediane
from services.stl import lire_stl
from services.trajectoire import (executer_projet, lisser, reechantillonner, valider_projet, verifier_hauteur_piece)

PIECE = {"hauteur_piece_mm": 20.0, "profondeur_face_mm": 2.0}


@pytest.mark.parametrize("z_dep, z_depots, refus", [
    (31, [38], None), (31.5, [38], "does not clear the part"), (20, [40], None),
    (20, [40.1], "into the part"), (20, [56], "into the part"), (20, [38, 41], "into the part")])
def test_verifier_hauteur(z_dep, z_depots, refus):
    msg = verifier_hauteur_piece(z_dep, z_depots, 20.0, 2.0, {"z_depot_mm": 56.0})
    assert (msg is None) if refus is None else (refus in msg)


def test_piece_trop_haute():
    assert "too tall" in verifier_hauteur_piece(0.0, [1.0], 60.0, 0.0, {"z_depot_mm": 56.0})


def test_valider_projet_applique_la_regle_aux_seules_pieces():
    libre = cordon([(10, 10), (20, 10)])
    assert valider_projet([libre], 46.0, CFG_CAL) is None
    sur_piece = cordon([(10, 10), (20, 10)], z_depot_mm=38.0, **PIECE)
    assert valider_projet([sur_piece], 20.0, CFG_CAL) is None
    assert "element 2" in (m := valider_projet([libre, sur_piece], 35.0, CFG_CAL)) and "does not clear" in m
    assert "into the part" in valider_projet([cordon([(10, 10), (20, 10)], z_depot_mm=56.0, **PIECE)], 20.0, CFG_CAL)
    assert "into the part" in valider_projet([{**sur_piece, "z_mm": [38.0, 45.0]}], 20.0, CFG_CAL)


def _chemin_piece(rayons):
    p = analyser(lire_stl(boitier_gorge(*rayons)))
    fond = next(f for f in p["faces"] if f["z"] == 18.0)
    return [(u + 150, v + 150) for u, v in ligne_mediane(p, fond["id"])["chemin_local"]]


def _distance_polyligne(q, pts):
    def seg(a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        t = max(0.0, min(1.0, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy or 1)))
        return math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy)
    return min(seg(a, b) for a, b in zip(pts, pts[1:]))


@pytest.mark.parametrize("rayons, tolerance", [((6, 3), 0.3), ((0, 0), 0.5)])
def test_le_lissage_a_l_execution_reste_dans_la_gorge(rayons, tolerance):
    chemin = _chemin_piece(rayons)
    envoye = lisser(reechantillonner(chemin, 1.0))
    assert max(_distance_polyligne(q, chemin) for q in envoye) <= tolerance
    assert max(_distance_polyligne(q, envoye) for q in chemin) <= tolerance


def test_execution_d_un_cordon_de_piece_jusqu_au_bout():
    chemin = _chemin_piece((6, 3))
    j, fins, erreurs = Journal(), [], []
    executer_projet([cordon(chemin, z_depot_mm=38.0, **PIECE)], 20.0, FauxRobot(j), FauxDoseur(j), CFG_CAL,
                    lambda *a: None, lambda *a: None, lambda: fins.append(1), erreurs.append, threading.Event(),
                    sans_dosage=True)
    assert fins and not erreurs, erreurs


def test_element_point_inchange():
    assert valider_projet([point(10, 10)], 46.0, CFG_CAL) is None
