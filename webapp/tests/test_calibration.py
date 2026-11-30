"""Tests de la calibration du plateau (3 coins -> transformation plateau/robot) et de ses routes."""
import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from services.calibration import (calculer_calibration, canvas_vers_robot, points_hors_limites,
                                  robot_vers_canvas)

COURSE = {"x": [0, 300], "y": [0, 320], "z": [0, 100]}
DIRECT = {"arriere_gauche": (10, 20), "arriere_droit": (110, 20), "avant_gauche": (10, 70)}


def test_orientation_directe():
    c = calculer_calibration(DIRECT)
    assert c["largeur_mm"] == pytest.approx(100.0) and c["profondeur_mm"] == pytest.approx(50.0)
    assert canvas_vers_robot(c, 100, 50) == pytest.approx((110.0, 70.0))
    assert canvas_vers_robot(c, 0, 0) == pytest.approx((10.0, 20.0))


def test_plateau_tourne_et_miroir_aller_retour():
    c = calculer_calibration({"arriere_gauche": (300, 0), "arriere_droit": (300, 100), "avant_gauche": (250, 0)})
    assert c["eu"] == pytest.approx([0.0, 1.0]) and c["ev"] == pytest.approx([-1.0, 0.0])
    x, y = canvas_vers_robot(c, 30, 20)
    assert (x, y) == pytest.approx((280.0, 30.0))
    assert robot_vers_canvas(c, x, y) == pytest.approx((30.0, 20.0), abs=1e-6)


def test_refus_coins_alignes():
    with pytest.raises(ValueError, match="perpendicular|angle"):
        calculer_calibration({"arriere_gauche": (0, 0), "arriere_droit": (100, 0), "avant_gauche": (200, 0)})


def test_refus_coins_confondus():
    with pytest.raises(ValueError, match="distinct|too close"):
        calculer_calibration({"arriere_gauche": (10, 10), "arriere_droit": (10, 10), "avant_gauche": (10, 80)})


def test_refus_angle_non_droit():
    a = math.radians(80)
    avant = (10 + 50 * math.cos(a), 20 + 50 * math.sin(a))
    with pytest.raises(ValueError, match="angle"):
        calculer_calibration({"arriere_gauche": (10, 20), "arriere_droit": (110, 20), "avant_gauche": avant})


def test_refus_coin_hors_course_du_robot():
    with pytest.raises(ValueError, match="travel"):
        calculer_calibration({"arriere_gauche": (250, 20), "arriere_droit": (350, 20), "avant_gauche": (250, 70)},
                             limites_robot=COURSE)


def test_points_hors_limites_plateau_et_course():
    c = calculer_calibration(DIRECT)
    pts = [(50, 25), (120, 25), (50, 60)]                   # le 2e dépasse la largeur, le 3e la profondeur
    assert points_hors_limites(c, pts, COURSE) == [1, 2]
    serre = {"x": [0, 100], "y": [0, 320], "z": [0, 100]}   # l'image robot de (95, 25) est x = 105 > 100
    assert points_hors_limites(c, [(95, 25)], serre) == [0]
    assert points_hors_limites(c, [(95, 25)], COURSE) == []


# ------------------------------------------------------------------ routes
@pytest.fixture
def api_calibration(tmp_path, monkeypatch):
    from api import calibration as api_cal
    from services import config as services_config
    chemin = tmp_path / "config.json"
    monkeypatch.setattr(api_cal, "read_config", lambda: services_config.read_config(chemin))
    monkeypatch.setattr(api_cal, "write_config", lambda d: services_config.write_config(d, chemin))
    monkeypatch.setattr("api.trajectoire._en_cours", False)
    return api_cal


def test_route_enregistre_lit_et_supprime(api_calibration):
    coins = {k: list(v) for k, v in DIRECT.items()}
    rep = api_calibration.enregistrer(api_calibration.CalibrationBody(coins=coins))
    assert rep["largeur_mm"] == pytest.approx(100.0)
    assert api_calibration.lire()["calibration"]["profondeur_mm"] == pytest.approx(50.0)
    api_calibration.supprimer()
    assert api_calibration.lire()["calibration"] is None


def test_route_refuse_coins_invalides_et_cordon_en_cours(api_calibration, monkeypatch):
    from fastapi import HTTPException
    mauvais = {"arriere_gauche": [0, 0], "arriere_droit": [100, 0], "avant_gauche": [200, 0]}
    with pytest.raises(HTTPException) as e:
        api_calibration.enregistrer(api_calibration.CalibrationBody(coins=mauvais))
    assert e.value.status_code == 400
    monkeypatch.setattr("api.trajectoire._en_cours", True)
    with pytest.raises(HTTPException) as e:
        api_calibration.enregistrer(api_calibration.CalibrationBody(coins={k: list(v) for k, v in DIRECT.items()}))
    assert e.value.status_code == 409


def test_page_calibration_servie_avec_ses_boutons():
    from fastapi.testclient import TestClient
    from main import app
    html = TestClient(app).get("/calibration.html").text
    for ident in ("btn-coin-arriere-gauche", "btn-coin-arriere-droit", "btn-coin-avant-gauche",
                  "btn-z", "btn-appliquer", "btn-essai-l"):
        assert f'id="{ident}"' in html
