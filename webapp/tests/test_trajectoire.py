"""Tests du service trajectoire : Douglas-Peucker + générateurs de formes + API."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))


def test_douglas_peucker_reduit_ligne_droite():
    from services.trajectoire import douglas_peucker
    pts = [(float(i), 0.0) for i in range(100)]
    assert len(douglas_peucker(pts, 0.1)) == 2


def test_douglas_peucker_conserve_points_anguleux():
    from services.trajectoire import douglas_peucker
    pts = [(0.0, 0.0), (50.0, 0.0), (50.0, 50.0), (100.0, 50.0)]
    assert len(douglas_peucker(pts, 0.1)) == 4


def test_douglas_peucker_liste_vide():
    from services.trajectoire import douglas_peucker
    assert douglas_peucker([], 1.0) == []


def test_clamp_points():
    from services.trajectoire import clamp_points
    pts = [(-10.0, 500.0), (200.0, 200.0)]
    result = clamp_points(pts, 0, 400, 0, 400)
    assert result[0] == (0.0, 400.0)
    assert result[1] == (200.0, 200.0)


def test_gen_ligne_longueur():
    from services.trajectoire import gen_ligne
    pts = gen_ligne(100.0, 0.0, 0.0, 0.0)
    assert pts[0] == (0.0, 0.0)
    assert abs(pts[-1][0] - 100.0) < 1.5


def test_gen_ligne_angle_90():
    from services.trajectoire import gen_ligne
    pts = gen_ligne(50.0, 90.0, 0.0, 0.0)
    assert abs(pts[-1][0]) < 1.0
    assert abs(pts[-1][1] - 50.0) < 1.5


def test_gen_cercle_ferme():
    from services.trajectoire import gen_cercle
    pts = gen_cercle(200.0, 200.0, 50.0)
    dx = pts[0][0] - pts[-1][0]
    dy = pts[0][1] - pts[-1][1]
    assert math.sqrt(dx**2 + dy**2) < 2.0


def test_gen_cercle_rayon():
    from services.trajectoire import gen_cercle
    pts = gen_cercle(0.0, 0.0, 30.0)
    for x, y in pts:
        assert abs(math.sqrt(x**2 + y**2) - 30.0) < 1.0


def test_gen_rectangle_ferme():
    from services.trajectoire import gen_rectangle
    pts = gen_rectangle(100.0, 50.0, 0.0, 0.0)
    dx = pts[0][0] - pts[-1][0]
    dy = pts[0][1] - pts[-1][1]
    assert math.sqrt(dx**2 + dy**2) < 2.0


def test_gen_sinusoide_longueur():
    from services.trajectoire import gen_sinusoide
    pts = gen_sinusoide(100.0, 10.0, 0.05, 0.0, 0.0)
    assert pts[0] == (0.0, 0.0)
    assert abs(pts[-1][0] - 100.0) < 1.5


def test_clamp_points_ne_modifie_pas_dans_limites():
    from services.trajectoire import clamp_points
    pts = [(100.0, 100.0), (300.0, 300.0)]
    assert clamp_points(pts, 0, 400, 0, 400) == pts


# ------------------------------------------------------------------ API trajectoire

def _make_client():
    import main
    import api.trajectoire as mod
    mod._en_cours = False
    mod._robot = None
    mod._doseur = None
    from fastapi.testclient import TestClient
    return TestClient(main.app), mod


def test_statut_en_cours_false_par_defaut():
    client, _ = _make_client()
    r = client.get("/api/statut")
    assert r.status_code == 200
    assert r.json()["en_cours"] is False


def test_post_trajectoire_409_si_en_cours():
    client, mod = _make_client()
    mod._en_cours = True
    r = client.post("/api/trajectoire", json={"points": [[0, 0], [10, 0]]})
    assert r.status_code == 409
    mod._en_cours = False


def test_post_stop_retourne_ok():
    client, _ = _make_client()
    r = client.post("/api/stop")
    assert r.status_code == 200
    assert r.json()["ok"] is True
