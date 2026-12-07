"""Zéro du plateau : plan Z à trois coins, inclinaison, plancher (Z max permis) et route de remesure."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from services import plateau
from services.calibration import calculer_calibration, canvas_vers_robot

# plateau 100 x 50 mm ; Z+ fait descendre : l'arrière-droit est 0,3 mm plus bas, l'avant-gauche 0,1 mm plus haut
COINS_Z = {"arriere_gauche": (10, 20, 50.0), "arriere_droit": (110, 20, 50.3), "avant_gauche": (10, 70, 49.9)}
COINS_XY = {k: v[:2] for k, v in COINS_Z.items()}


def test_plan_exact_aux_coins_et_inclinaison():
    c = calculer_calibration(COINS_Z)
    assert plateau.z_plateau(c, 0, 0) == pytest.approx(50.0)
    assert plateau.z_plateau(c, 100, 0) == pytest.approx(50.3)
    assert plateau.z_plateau(c, 0, 50) == pytest.approx(49.9)
    assert plateau.z_plateau(c, 100, 50) == pytest.approx(50.2)           # 4e coin déduit
    assert plateau.inclinaison_mm(c) == pytest.approx(0.4)
    assert plateau.z_haut_du_plateau(c) == pytest.approx(49.9)            # plus petit Z = point le plus haut
    assert c["coins_robot"]["arriere_droit"] == [110.0, 20.0, 50.3]


def test_calibration_sans_z_reste_valable_pour_xy():
    c = calculer_calibration(COINS_XY)
    assert "plan_z" not in c
    assert plateau.z_plateau(c, 10, 10) is None and plateau.inclinaison_mm(c) is None
    assert not plateau.zero_mesure({"calibration": c})


def test_un_seul_coin_sans_z_donne_pas_de_plan():
    coins = {**COINS_Z, "avant_gauche": (10, 70)}
    assert "plan_z" not in calculer_calibration(coins)


def test_plancher_au_point_robot():
    c = calculer_calibration(COINS_Z)
    cfg = {"calibration": c, "limites_robot": {"x": [0, 300], "y": [0, 320], "z": [0, 100]}}
    x, y = canvas_vers_robot(c, 100, 0)
    assert plateau.plancher(cfg, x, y) == pytest.approx(50.3)
    assert plateau.zero_mesure(cfg)
    assert plateau.plancher({"calibration": calculer_calibration(COINS_XY)}, x, y) == 100   # pas de plan : la course
    assert plateau.plancher({}, 0, 0) == 100
    serre = {**cfg, "limites_robot": {"x": [0, 300], "y": [0, 320], "z": [0, 50.1]}}
    assert plateau.plancher(serre, x, y) == pytest.approx(50.1)          # jamais au-delà de la course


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


def test_route_enregistre_z_et_donne_l_inclinaison(api_calibration):
    api_calibration.enregistrer(api_calibration.CalibrationBody(coins={k: list(v) for k, v in COINS_Z.items()}))
    lu = api_calibration.lire()
    assert lu["inclinaison_mm"] == pytest.approx(0.4)
    assert lu["calibration"]["plan_z"]["z0"] == pytest.approx(50.0)


def test_route_remesure_seulement_les_z(api_calibration):
    from fastapi import HTTPException
    with pytest.raises(HTTPException) as e:                              # pas de calibration XY : rien à compléter
        api_calibration.zero(api_calibration.ZeroBody(z={"arriere_gauche": 40, "arriere_droit": 40, "avant_gauche": 40}))
    assert e.value.status_code == 422
    api_calibration.enregistrer(api_calibration.CalibrationBody(coins={k: list(v) for k, v in COINS_XY.items()}))
    api_calibration.zero(api_calibration.ZeroBody(z={"arriere_gauche": 40, "arriere_droit": 40.2, "avant_gauche": 40}))
    c = api_calibration.lire()["calibration"]
    assert c["coins_robot"]["arriere_gauche"] == [10.0, 20.0, 40.0]
    assert plateau.z_plateau(c, 100, 0) == pytest.approx(40.2)
    assert c["largeur_mm"] == pytest.approx(100.0)                       # XY inchangé
    with pytest.raises(HTTPException) as e:
        api_calibration.zero(api_calibration.ZeroBody(z={"arriere_gauche": 40, "arriere_droit": 140, "avant_gauche": 40}))
    assert e.value.status_code == 400                                    # hors course


def test_oublier_le_zero_garde_le_xy():
    c = calculer_calibration(COINS_Z)
    sans = plateau.oublier_zero(c)
    assert "plan_z" not in sans and sans["coins_robot"]["arriere_droit"] == [110.0, 20.0]
    assert sans["largeur_mm"] == c["largeur_mm"]


# ---- Zéro aberrant : un coin enregistré sans que la pointe touche (constaté au banc le 2026-12-08 : Z 70 / 0 / 70)
def test_avec_zero_refuse_un_coin_pris_sans_toucher_le_plateau():
    calib = calculer_calibration(COINS_XY)
    with pytest.raises(ValueError, match=r"rear-right corner.*70\.0 mm.*Record it again"):
        plateau.avec_zero(calib, {"arriere_gauche": 70.0, "arriere_droit": 0.0, "avant_gauche": 70.0})


def test_calculer_calibration_refuse_un_zero_aberrant():
    coins = {"arriere_gauche": (10, 20, 70.0), "arriere_droit": (110, 20, 70.0), "avant_gauche": (10, 70, 60.0)}
    with pytest.raises(ValueError, match="front-left corner"):
        calculer_calibration(coins)


def test_avec_zero_accepte_un_plateau_un_peu_penche():
    calib = calculer_calibration(COINS_XY)
    z = {"arriere_gauche": 70.0, "arriere_droit": 72.5, "avant_gauche": 69.0}       # 3,5 mm d'écart : plausible
    assert plateau.avec_zero(calib, z)["plan_z"]["z0"] == 70.0
