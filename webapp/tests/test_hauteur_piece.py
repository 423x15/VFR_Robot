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


# ---------------------------------------------------------------- relecture finale

def _chemin_robot(rayons, **cfg_en_plus):
    """Ce que le robot reçoit réellement : points passés à executer_chemin, découpés en lignes / arcs, redessinés."""
    from services.trajectoire import segmenter_chemin
    recu = {}

    class Robot(FauxRobot):
        def executer_chemin(self, points, z_mm, vitesse_mm_s, callback, stop_event, au_depart=None, **kw):
            recu.update(points=points, tolerance=kw["tolerance_arc_mm"])

    chemin = _chemin_piece(rayons)
    erreurs = []
    executer_projet([cordon(chemin, z_depot_mm=38.0, **PIECE)], 20.0, Robot(Journal()), FauxDoseur(Journal()),
                    {**CFG_CAL, "simplification_tolerance_mm": 0.8, **cfg_en_plus}, lambda *a: None, lambda *a: None,
                    lambda: None, erreurs.append, threading.Event(), sans_dosage=True)
    assert not erreurs, erreurs
    pts, trace = recu["points"], [recu["points"][0]]
    for s in segmenter_chemin(pts, recu["tolerance"]):
        trace += _redessiner(trace[-1], s)
    return chemin, trace


def _redessiner(a, s):
    b = s["fin"]
    if s["type"] == "ligne":
        return [(a[0] + (b[0] - a[0]) * k / 200, a[1] + (b[1] - a[1]) * k / 200) for k in range(1, 201)]
    m = s["milieu"]
    d = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1]))
    n = [p[0] ** 2 + p[1] ** 2 for p in (a, m, b)]
    cx = (n[0] * (m[1] - b[1]) + n[1] * (b[1] - a[1]) + n[2] * (a[1] - m[1])) / d
    cy = (n[0] * (b[0] - m[0]) + n[1] * (a[0] - b[0]) + n[2] * (m[0] - a[0])) / d
    t0, tm, t1 = (math.atan2(p[1] - cy, p[0] - cx) for p in (a, m, b))
    balayage = (t1 - t0) % (2 * math.pi)
    if (tm - t0) % (2 * math.pi) > balayage:
        balayage -= 2 * math.pi
    r = math.hypot(a[0] - cx, a[1] - cy)
    return [(cx + r * math.cos(t0 + balayage * k / 200), cy + r * math.sin(t0 + balayage * k / 200)) for k in range(1, 201)]


@pytest.mark.parametrize("rayons", [(6, 3), (12, 9), (0, 0)])
def test_le_chemin_envoye_au_robot_suit_la_ligne_mediane(rayons):
    chemin, trace = _chemin_robot(rayons)
    assert max(_distance_polyligne(q, chemin) for q in trace) <= 0.2


@pytest.mark.parametrize("h, d", [(1.6, 0.0), (20.0, 18.5)])
def test_face_mince_le_z_du_plateau_reste_refuse(h, d):
    assert "into the part" in verifier_hauteur_piece(10.0, [40.0], h, d, {"z_depot_mm": 40.0})


EMPREINTE = [(100.0, 100.0), (180.0, 100.0), (180.0, 150.0), (100.0, 150.0)]


@pytest.mark.parametrize("autre, refus", [
    (point(140, 125), True), (point(97, 125), True), (point(90, 125), False),
    (cordon([(50, 125), (250, 125)]), True),                       # extrémités hors de la pièce, trait au travers
    (cordon([(50, 200), (250, 200)]), False),
    (point(140, 125, z_depot_mm=38.0), False),                     # dosage posé SUR la pièce, à la bonne hauteur
])
def test_les_autres_elements_ne_descendent_pas_dans_la_piece(autre, refus):
    piece_ = cordon([(110, 110), (170, 110)], z_depot_mm=38.0, empreinte_piece=EMPREINTE, **PIECE)
    for liste in ([piece_, autre], [autre, piece_]):
        msg = valider_projet(liste, 20.0, CFG_CAL)
        assert ("goes over the part" in (msg or "")) is refus, msg
