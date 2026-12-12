"""Calibration « Z seul » : le plateau ne bouge pas, ses coins XY restent ; après un changement d'aiguille on ne remesure que Z.
Le robot va lui-même au-dessus de chaque coin enregistré (POST /api/calibration/aller-coin)."""
import copy
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))
sys.path.insert(0, str(Path(__file__).parent))

from api import auth
from api import trajectoire as api_trajectoire
from services import config, plateau
from services.calibration import calculer_calibration
from test_api_relief import Robot
from test_execution_projet import FauxDoseur

COINS = {"arriere_gauche": [20.0, 30.0, 60.0], "arriere_droit": [20.0, 230.0, 61.0], "avant_gauche": [220.0, 30.0, 60.5]}
LIMITES = {"x": [0, 300], "y": [0, 320], "z": [0, 100]}


def calib_mesuree():
    return calculer_calibration({k: tuple(v) for k, v in COINS.items()}, LIMITES)


# ---------------------------------------------------------------- logique pure (services/plateau.py)
def test_oublier_zero_garde_le_z_precedent():
    sans = plateau.oublier_zero(calib_mesuree())
    assert "plan_z" not in sans
    assert sans["coins_robot"]["arriere_droit"] == [20.0, 230.0]
    assert sans["zero_precedent"] == {"arriere_gauche": 60.0, "arriere_droit": 61.0, "avant_gauche": 60.5}


def test_avec_zero_efface_le_z_precedent():
    sans = plateau.oublier_zero(calib_mesuree())
    avec = plateau.avec_zero(sans, {"arriere_gauche": 55, "arriere_droit": 55, "avant_gauche": 55}, LIMITES)
    assert "zero_precedent" not in avec and avec["plan_z"]["z0"] == 55


def test_approche_coin_suivant_au_dessus_du_z_le_plus_haut_mesure():
    sans = plateau.oublier_zero(calib_mesuree())
    a = plateau.approche_coin(sans, "arriere_droit", z_reference=58.0, z_defaut=0.0, limites_robot=LIMITES)
    assert (a["x"], a["y"]) == (20.0, 230.0)
    # marge plus grande que l'écart permis entre coins : la pointe ne peut pas toucher en arrivant
    assert a["z"] == pytest.approx(58.0 - plateau.MARGE_COIN_SUIVANT_MM)
    # un appui sur le plus grand pas du pavé (10 mm) ne doit pas toucher, même avec l'écart maximal entre coins
    assert plateau.MARGE_COIN_SUIVANT_MM > plateau.ECART_COINS_MAX_MM + 10


def test_approche_premier_coin_depuis_l_ancien_zero():
    sans = plateau.oublier_zero(calib_mesuree())
    a = plateau.approche_coin(sans, "avant_gauche", z_reference=None, z_defaut=0.0, limites_robot=LIMITES)
    assert a["z"] == pytest.approx(60.5 - plateau.MARGE_PREMIER_COIN_MM)


def test_approche_sans_aucun_z_connu_a_la_hauteur_de_deplacement():
    calib = calculer_calibration({k: tuple(v[:2]) for k, v in COINS.items()}, LIMITES)
    a = plateau.approche_coin(calib, "arriere_gauche", z_reference=None, z_defaut=5.0, limites_robot=LIMITES)
    assert a["z"] == 5.0


def test_approche_jamais_sous_le_zero_encore_connu_ni_hors_course():
    calib = calib_mesuree()                                   # zéro encore mesuré : plancher
    a = plateau.approche_coin(calib, "arriere_gauche", z_reference=90.0, z_defaut=0.0, limites_robot=LIMITES)
    assert a["z"] <= 60.0 - 1.0
    sans = plateau.oublier_zero(calib)
    a = plateau.approche_coin(sans, "arriere_gauche", z_reference=3.0, z_defaut=0.0, limites_robot=LIMITES)
    assert a["z"] == 0.0                                      # borné à la course


def test_approche_coin_inconnu():
    with pytest.raises(ValueError):
        plateau.approche_coin(calib_mesuree(), "avant_droit", z_reference=None, z_defaut=0.0, limites_robot=LIMITES)


# ---------------------------------------------------------------- routes
@pytest.fixture
def banc(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient
    from main import app
    monkeypatch.setattr(auth, "PIN", None)
    monkeypatch.setattr(config, "_CHEMIN_DEFAUT", tmp_path / "config.json")      # jamais la vraie config du banc
    cfg = config.read_config()
    cfg.update({"limites_robot": LIMITES, "calibration": calib_mesuree(), "z_deplacement_mm": 0.0})
    config.write_config(cfg)
    robot = Robot()
    vus = []
    robot.aller_par_le_haut = lambda x, y, z, z_passage, v: vus.append((x, y, z, z_passage))
    for nom, valeur in (("_robot", robot), ("_doseur", FauxDoseur([])), ("_en_cours", False)):
        monkeypatch.setattr(api_trajectoire, nom, valeur, raising=False)
    return TestClient(app), robot, vus


def test_route_oublier_le_zero_garde_le_xy(banc):
    c, _, _ = banc
    r = c.delete("/api/calibration/zero")
    assert r.status_code == 200, r.text
    calib = config.read_config()["calibration"]
    assert "plan_z" not in calib and calib["coins_robot"]["avant_gauche"] == [220.0, 30.0]


def test_route_aller_coin(banc):
    c, _, vus = banc
    c.delete("/api/calibration/zero")
    r = c.post("/api/calibration/aller-coin", json={"coin": "arriere_droit"})
    assert r.status_code == 200, r.text
    assert vus == [(20.0, 230.0, pytest.approx(61.0 - plateau.MARGE_PREMIER_COIN_MM), 0.0)]   # traversée en haut (Z 0)
    r = c.post("/api/calibration/aller-coin", json={"coin": "avant_gauche", "z_reference_mm": 59.0})
    assert vus[-1][2] == pytest.approx(59.0 - plateau.MARGE_COIN_SUIVANT_MM)
    assert r.json()["z_mm"] == pytest.approx(vus[-1][2])


def test_route_aller_coin_refusee(banc, monkeypatch):
    c, robot, vus = banc
    assert c.post("/api/calibration/aller-coin", json={"coin": "nulle_part"}).status_code == 422
    monkeypatch.setattr(api_trajectoire, "_en_cours", True)
    assert c.post("/api/calibration/aller-coin", json={"coin": "arriere_gauche"}).status_code == 409
    monkeypatch.setattr(api_trajectoire, "_en_cours", False)
    def pas_arme(): raise PermissionError("robot not armed")
    robot.verifier_pret_a_tracer = pas_arme
    assert c.post("/api/calibration/aller-coin", json={"coin": "arriere_gauche"}).status_code == 403
    monkeypatch.setattr(api_trajectoire, "_robot", None)
    assert c.post("/api/calibration/aller-coin", json={"coin": "arriere_gauche"}).status_code == 503
    assert not vus


def test_route_aller_coin_sans_calibration(banc):
    c, _, vus = banc
    c.delete("/api/calibration")
    assert c.post("/api/calibration/aller-coin", json={"coin": "arriere_gauche"}).status_code == 422
    assert c.delete("/api/calibration/zero").status_code == 422
    assert not vus


def test_route_restaurer_le_zero_apres_abandon(banc):
    c, _, _ = banc
    c.delete("/api/calibration/zero")
    assert not plateau.zero_mesure(config.read_config())
    r = c.post("/api/calibration/zero/restaurer")
    assert r.status_code == 200, r.text
    calib = config.read_config()["calibration"]
    assert calib["plan_z"]["z0"] == 60.0 and calib["coins_robot"]["arriere_droit"] == [20.0, 230.0, 61.0]
    assert c.post("/api/calibration/zero/restaurer").status_code == 200       # déjà en vigueur : rien ne change


def test_route_restaurer_sans_ancien_zero(banc):
    c, _, _ = banc
    cfg = config.read_config()
    cfg["calibration"] = calculer_calibration({k: tuple(v[:2]) for k, v in COINS.items()}, LIMITES)
    config.write_config(cfg)
    assert c.post("/api/calibration/zero/restaurer").status_code == 422


def test_routes_refusees_pendant_un_cordon(banc, monkeypatch):
    c, _, vus = banc
    monkeypatch.setattr(api_trajectoire, "_en_cours", True)
    assert c.delete("/api/calibration/zero").status_code == 409
    assert c.post("/api/calibration/zero/restaurer").status_code == 409
    assert plateau.zero_mesure(config.read_config()) and not vus


def test_route_aller_coin_reference_hors_course(banc):
    c, _, vus = banc
    assert c.post("/api/calibration/aller-coin", json={"coin": "arriere_gauche", "z_reference_mm": 150}).status_code == 422
    assert not vus


# ---------------------------------------------------------------- plateau = course du robot (coins fixes, une fois pour toutes)
def test_coins_de_la_course():
    from services.calibration import coins_course
    assert coins_course(LIMITES) == {"arriere_gauche": (0.0, 0.0), "arriere_droit": (0.0, 320.0), "avant_gauche": (300.0, 0.0)}


def test_route_plateau_course_garde_les_anciens_z_pour_l_approche(banc):
    c, _, _ = banc
    r = c.post("/api/calibration/course")
    assert r.status_code == 200, r.text
    calib = config.read_config()["calibration"]
    assert calib["coins_robot"] == {"arriere_gauche": [0.0, 0.0], "arriere_droit": [0.0, 320.0], "avant_gauche": [300.0, 0.0]}
    assert (calib["largeur_mm"], calib["profondeur_mm"]) == (320.0, 300.0)
    assert "plan_z" not in calib                                   # le zéro se mesure ensuite (Needle height)
    assert calib["zero_precedent"] == {"arriere_gauche": 60.0, "arriere_droit": 61.0, "avant_gauche": 60.5}


def test_route_plateau_course_refusee_pendant_un_cordon(banc, monkeypatch):
    c, _, _ = banc
    monkeypatch.setattr(api_trajectoire, "_en_cours", True)
    assert c.post("/api/calibration/course").status_code == 409
