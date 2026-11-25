"""Tests du pilotage manuel (JOG, pas à pas, doseur maintenu) et du WebSocket /ws/manuel, en simulation."""
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from banc.janome import JanomeError
from services.doseur import ServiceDoseur
from services.manuel import ServiceManuel
from services.robot import ServiceRobot


def attendre(condition, delai=2.0):
    fin = time.monotonic() + delai
    while time.monotonic() < fin:
        if condition():
            return True
        time.sleep(0.02)
    return condition()


def sim_jog(service) -> object:
    """Le FauxJanome interne ; chien de garde du simulateur élargi pour ne pas dépendre de la gigue de la CI."""
    interne = service._robot._sock._interne
    interne.DELAI_GARDE_S = 2.0
    return interne


@pytest.fixture
def robot():
    s = ServiceRobot(sim=True)
    sim_jog(s)
    return s


@pytest.fixture
def doseur():
    d = ServiceDoseur(sim=True)
    yield d
    d.fermer()


@pytest.fixture
def manuel(robot, doseur):
    m = ServiceManuel(robot, doseur, delai_garde_s=0.3)
    yield m
    m.arreter()


def x_mm(robot) -> float:
    return robot._robot.position()["x_mm"]


def test_jog_avance_tant_que_battement(manuel, robot):
    manuel.jog("X", 1, 0)
    fin = time.monotonic() + 3.0
    while x_mm(robot) < 3.0 and time.monotonic() < fin:
        manuel.battement()
        time.sleep(0.05)
    assert x_mm(robot) >= 3.0
    manuel.arreter()
    arret = x_mm(robot)
    time.sleep(0.4)
    assert x_mm(robot) == arret
    assert manuel.etat()["jog"] is None


def test_chien_de_garde_sans_battement_coupe_jog_et_doseur(manuel, robot, doseur):
    manuel.jog("X", 1, 0)
    manuel.doseur_maintenu(6.0)
    assert doseur.relay.relais()[0] is True
    assert attendre(lambda: manuel.etat()["jog"] is None, 2.0)      # plus de battement : arrêt tout seul
    assert manuel.etat()["doseur"] is None
    assert doseur.relay.relais()[0] is False and doseur.ao.lire(ServiceDoseur.AO_DEBIT) == 0.0
    assert not robot.jog_actif


def test_second_jog_refuse_et_le_premier_continue(manuel):
    manuel.jog("X", 1, 0)
    with pytest.raises(RuntimeError):
        manuel.jog("Y", 1, 0)
    assert manuel.etat()["jog"]["axe"] == "X"


def test_jog_refuse_non_arme(manuel, robot):
    robot.desarmer()
    with pytest.raises(PermissionError):
        manuel.jog("X", 1, 0)


def test_jog_m4_refuse_pas_de_boucle(manuel, robot):
    sim_jog(robot).refuser_jog = True
    with pytest.raises(JanomeError):
        manuel.jog("X", 1, 0)
    assert manuel.etat()["jog"] is None and not robot.jog_actif
    assert manuel._thread is None or not manuel._thread.is_alive()


def test_pas_borne_aux_limites(manuel, robot):
    sim_jog(robot)._position["x"] = 299.0
    manuel.pas("X", 1, 10)
    assert attendre(lambda: not robot.execution()["en_cours"])
    assert x_mm(robot) == 300.0                                     # borné à la course, pas de FFFF
    with pytest.raises(ValueError):
        manuel.pas("X", 1, 10)                                      # déjà en butée : aucun déplacement


def test_pas_refuse_pendant_un_jog(manuel):
    manuel.jog("X", 1, 0)
    with pytest.raises(RuntimeError):
        manuel.pas("Y", 1, 1)


def test_doseur_maintenu_regle_ao_et_flash(manuel, doseur):
    manuel.doseur_maintenu(6.0)
    assert doseur.ao.lire(ServiceDoseur.AO_DEBIT) == 6.0
    assert doseur.relay.relais()[0] is True
    manuel.doseur_relache()
    assert doseur.relay.relais()[0] is False and manuel.etat()["doseur"] is None


def test_retrait_refuse_pendant_le_dosage(manuel):
    manuel.doseur_maintenu(6.0)
    with pytest.raises(RuntimeError):
        manuel.retrait()


def test_dosage_coupe_apres_duree_maximale(robot, doseur):
    m = ServiceManuel(robot, doseur, delai_garde_s=0.3, duree_max_dosage_s=0.3)
    try:
        m.doseur_maintenu(5.0)
        assert attendre(lambda: (m.battement() or True) and m.etat()["doseur"] is None, 2.0)
        assert "durée maximale" in (m.etat()["erreur"] or "")
        assert doseur.relay.relais()[0] is False
    finally:
        m.arreter()


def test_dosage_sous_la_limite_continue(robot, doseur):
    m = ServiceManuel(robot, doseur, delai_garde_s=0.3, duree_max_dosage_s=30.0)
    try:
        m.doseur_maintenu(5.0)
        for _ in range(6):
            m.battement()
            time.sleep(0.05)
        assert m.etat()["doseur"] == 5.0
    finally:
        m.arreter()


# ------------------------------------------------------------------ WebSocket
def _client(robot, doseur):
    from fastapi.testclient import TestClient
    from api import doseur as api_doseur
    from api import robot as api_robot
    from main import app
    api_robot._service = robot
    api_doseur._doseur = doseur
    return TestClient(app)


def test_ws_fermeture_arrete_tout(robot, doseur):
    client = _client(robot, doseur)
    with client.websocket_connect("/ws/manuel") as ws:
        ws.send_json({"type": "jog", "axe": "X", "sens": 1, "niveau": 0})
        assert attendre(lambda: robot.jog_actif)
        ws.send_json({"type": "doseur", "tension_v": 5.0})
        assert attendre(lambda: doseur.relay.relais()[0])
    assert attendre(lambda: not robot.jog_actif and not doseur.relay.relais()[0])


def test_arreter_jog_ne_coupe_pas_le_dosage(manuel, robot, doseur):
    manuel.jog("X", 1, 0)
    manuel.doseur_maintenu(5.0)
    manuel.arreter_jog()
    assert manuel.etat()["jog"] is None and not robot.jog_actif
    assert manuel.etat()["doseur"] == 5.0
    manuel.battement()
    assert doseur.relay.relais()[0] is True


def test_ws_jog_stop_ne_coupe_que_le_robot(robot, doseur):
    client = _client(robot, doseur)
    with client.websocket_connect("/ws/manuel") as ws:
        ws.send_json({"type": "doseur", "tension_v": 5.0})
        assert attendre(lambda: doseur.relay.relais()[0])
        ws.send_json({"type": "jog", "axe": "X", "sens": 1, "niveau": 0})
        assert attendre(lambda: robot.jog_actif)
        ws.send_json({"type": "jog_stop"})
        assert attendre(lambda: not robot.jog_actif)
        for _ in range(4):
            ws.send_json({"type": "battement"})
            time.sleep(0.05)
        assert doseur.relay.relais()[0] is True


def test_ws_message_invalide_ne_ferme_pas(robot, doseur):
    client = _client(robot, doseur)
    with client.websocket_connect("/ws/manuel") as ws:
        ws.send_json({"type": "jog", "axe": "R", "sens": 1, "niveau": 0})
        for _ in range(20):
            msg = ws.receive_json()
            if msg["type"] == "erreur":
                break
        assert msg["type"] == "erreur" and "R" in msg["msg"]
        ws.send_json({"type": "battement"})                         # la socket est toujours vivante
        assert ws.receive_json()["type"] in ("etat", "erreur")


def test_ws_sans_robot_connecte_signale_et_ferme(doseur):
    from fastapi.testclient import TestClient
    from api import robot as api_robot
    from main import app
    api_robot._service = None
    with TestClient(app).websocket_connect("/ws/manuel") as ws:
        assert ws.receive_json()["type"] == "erreur"
