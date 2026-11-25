"""Tests des diagnostics de connexion (robot et doseur) en simulation."""
import itertools
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from fastapi import HTTPException

from api import diagnostic as api_diag
from api import doseur as api_doseur
from api import robot as api_robot
from services.diagnostic import diagnostiquer_doseur, diagnostiquer_robot
from services.doseur import ServiceDoseur
from services.robot import ServiceRobot


@pytest.fixture(autouse=True)
def _remise_a_zero():
    api_robot._service = None
    api_doseur._doseur = None
    yield
    api_robot._service = None
    api_doseur._doseur = None


def test_diagnostiquer_robot_sim_tout_ok():
    res = diagnostiquer_robot(ServiceRobot(sim=True))
    assert [r["id"] for r in res] == ["b0", "b1", "n0"]
    assert all(r["etat"] == "ok" for r in res)


def test_diagnostiquer_robot_echec_donne_aide_et_continue():
    service = ServiceRobot(sim=True)

    def boum():
        raise RuntimeError("timeout")
    service._robot.position = boum
    res = {r["id"]: r for r in diagnostiquer_robot(service)}
    assert res["n0"]["etat"] == "echec" and res["n0"]["aide"]
    assert res["b0"]["etat"] == "ok" and res["b1"]["etat"] == "ok"


def test_diagnostiquer_doseur_sim_tout_ok_et_ao5_a_zero():
    doseur = ServiceDoseur(sim=True)
    doseur.regler_debit(4.0)
    res = diagnostiquer_doseur(doseur)
    assert [r["id"] for r in res] == ["relais", "entrees", "defaut_di2", "ao"]
    assert all(r["etat"] == "ok" for r in res)
    assert doseur.ao.lire(ServiceDoseur.AO_DEBIT) == 0.0


def test_defaut_di2_detecte_clignotement():
    doseur = ServiceDoseur(sim=True)
    alterne = itertools.cycle([False, True])
    doseur.relay.entrees = lambda: [False, next(alterne)] + [False] * 6
    res = {r["id"]: r for r in diagnostiquer_doseur(doseur)}
    assert res["defaut_di2"]["etat"] == "echec" and "défaut" in res["defaut_di2"]["detail"].lower()


def test_route_diagnostic_503_sans_connexion():
    with pytest.raises(HTTPException) as e:
        api_diag.diagnostic_robot()
    assert e.value.status_code == 503
    with pytest.raises(HTTPException) as e:
        api_diag.diagnostic_doseur()
    assert e.value.status_code == 503


def test_route_diagnostic_robot_sim():
    api_robot._service = ServiceRobot(sim=True)
    rep = api_diag.diagnostic_robot()
    assert rep["ok"] is True and len(rep["resultats"]) == 3
