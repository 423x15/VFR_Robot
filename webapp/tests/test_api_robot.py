"""Tests des routes robot, en appelant les fonctions directement (pas de TestClient/httpx)."""
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from fastapi import HTTPException

from api import robot as api_robot


@pytest.fixture(autouse=True)
def _remise_a_zero():
    api_robot._service = None
    yield
    if api_robot._service is not None:
        api_robot._service.close()
    api_robot._service = None


def test_503_si_non_connecte():
    with pytest.raises(HTTPException) as e:
        api_robot.etat()
    assert e.value.status_code == 503


def test_connecter_sim_puis_etat_et_injection_trajectoire():
    from api import trajectoire
    assert api_robot.connecter(api_robot.ConnexionRobot(sim=True))["ok"] is True
    assert trajectoire._robot is api_robot._service
    etat = api_robot.etat()
    assert etat["connecte"] and etat["arme"] and etat["statut"]["code_etat"] == "00000008"


def test_connecter_sans_ip_utilise_l_ip_de_la_config_et_signale_l_echec(monkeypatch):
    """Sans IP : IP par défaut de la config ; échec réseau -> 400. Aucune connexion réelle (ServiceRobot simulé)."""
    import services.robot as services_robot
    vues = []

    def faux_service(ip=None, sim=False):
        vues.append(ip)
        raise OSError("injoignable")

    monkeypatch.setattr(services_robot, "ServiceRobot", faux_service)
    with pytest.raises(HTTPException) as e:
        api_robot.connecter(api_robot.ConnexionRobot(sim=False))
    assert e.value.status_code == 400
    assert vues and vues[0]


def test_lancer_programme_403_si_non_arme_puis_ok():
    api_robot.connecter(api_robot.ConnexionRobot(sim=True))
    api_robot.desarmer()
    with pytest.raises(HTTPException) as e:
        api_robot.lancer_programme(api_robot.ProgrammeBody(numero=12))
    assert e.value.status_code == 403
    api_robot.armer()
    assert api_robot.lancer_programme(api_robot.ProgrammeBody(numero=12))["programme"] == 12
    t0 = time.time()
    while api_robot.etat()["execution"]["en_cours"] and time.time() - t0 < 3:
        time.sleep(0.01)
    assert api_robot.etat()["execution"]["erreur"] is None


def test_arret_ok_et_mouvements_non_valides_501():
    api_robot.connecter(api_robot.ConnexionRobot(sim=True))
    assert api_robot.arret()["ok"] is True
    for route in (api_robot.home, api_robot.aller_a, api_robot.executer_chemin):
        with pytest.raises(HTTPException) as e:
            route()
        assert e.value.status_code == 501
