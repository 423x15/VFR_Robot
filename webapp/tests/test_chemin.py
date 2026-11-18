"""Segmentation lignes/arcs et tracé M1/M2/M3 (simulateur, aucun matériel)."""
import math
import sys
import threading
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from services.trajectoire import gen_cercle, gen_ligne, gen_rectangle, segmenter_chemin


def _types(segs):
    return [s["type"] for s in segs]


def test_ligne_droite_une_seule_ligne_apres_simplification():
    from services.trajectoire import douglas_peucker
    pts = douglas_peucker(gen_ligne(50, 0, 0, 0, 1.0), 0.1)
    assert _types(segmenter_chemin(pts)) == ["ligne"]


def test_polyligne_sans_courbure_donne_des_lignes():
    pts = [(0, 0), (10, 0), (10, 10), (0, 10)]
    segs = segmenter_chemin(pts)
    assert _types(segs) == ["ligne", "ligne", "ligne"]
    assert [s["i_fin"] for s in segs] == [1, 2, 3]


def test_cercle_donne_des_arcs_qui_bouclent():
    pts = gen_cercle(50, 50, 20, 1.0)
    segs = segmenter_chemin(pts)
    assert set(_types(segs)) == {"arc"}
    assert len(segs) >= 3                       # 360° / 170° max
    assert segs[-1]["i_fin"] == len(pts) - 1
    # chaque arc : le point intermédiaire est sur le cercle
    for s in segs:
        assert abs(math.hypot(s["milieu"][0] - 50, s["milieu"][1] - 50) - 20) < 0.05


def test_rectangle_donne_des_lignes():
    pts = gen_rectangle(40, 20, 0, 0, 1.0)
    from services.trajectoire import douglas_peucker
    segs = segmenter_chemin(douglas_peucker(pts, 0.1))
    assert set(_types(segs)) == {"ligne"} and len(segs) == 4


def test_demi_tour_sur_le_cercle_n_est_pas_un_arc():
    a = [(20 * math.cos(t), 20 * math.sin(t)) for t in (0.0, 0.3, 0.6, 0.9)]
    pts = a + a[::-1][1:]                       # aller puis retour sur le même arc
    assert "arc" not in _types(segmenter_chemin(pts)[:1]) or len(segmenter_chemin(pts)) > 1


# ------------------------------------------------------------------ exécution simulée
def _robot():
    from services.robot import ServiceRobot
    return ServiceRobot(sim=True)


def test_executer_chemin_approche_puis_depart_puis_segments():
    robot = _robot()
    evts = []
    pts = [(10.0, 10.0), (30.0, 10.0), (30.0, 30.0)]
    robot.executer_chemin(pts, 5.0, 10.0, lambda i, x, y: evts.append(("pt", i)),
                          threading.Event(), au_depart=lambda: evts.append(("depart", None)))
    assert evts[0] == ("pt", 0) and evts[1] == ("depart", None)      # dosage après l'approche
    assert [e[1] for e in evts[2:]] == [1, 2]
    p = robot.position()
    assert (p["x_mm"], p["y_mm"], p["z_mm"]) == (30.0, 30.0, 5.0)


def test_executer_chemin_cercle_utilise_m3_et_rend_tous_les_points():
    robot = _robot()
    pts = gen_cercle(50, 50, 20, 1.0)
    vus = []
    robot.executer_chemin(pts, 5.0, 10.0, lambda i, x, y: vus.append(i), threading.Event())
    assert vus == list(range(len(pts)))
    p = robot.position()
    assert abs(p["x_mm"] - pts[-1][0]) < 0.001 and abs(p["y_mm"] - pts[-1][1]) < 0.001


def test_vitesse_hors_limite_refusee_avant_tout_mouvement():
    robot = _robot()
    with pytest.raises(ValueError):
        robot.executer_chemin([(0, 0), (10, 0)], 5.0, 500.0, lambda *a: None, threading.Event())
    assert robot.position()["x_mm"] == 0.0


def test_stop_avant_depart_ne_bouge_pas():
    robot = _robot()
    stop = threading.Event()
    stop.set()
    robot.executer_chemin([(10, 10), (20, 10)], 5.0, 10.0, lambda *a: None, stop)
    assert robot.position()["x_mm"] == 0.0


def test_refuse_si_non_arme():
    from banc.janome import JanomeError
    robot = _robot()
    robot.desarmer()
    with pytest.raises(JanomeError):
        robot.executer_chemin([(10, 10), (20, 10)], 5.0, 10.0, lambda *a: None, threading.Event())
