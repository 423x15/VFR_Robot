"""Corrections de la revue finale (constats importants 1, 2, 3 et 4)."""
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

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


def robot_sim():
    s = ServiceRobot(sim=True)
    s._robot._sock._interne.DELAI_GARDE_S = 5.0
    return s


# ---- 1. arreter() : le M6 part même si la coupure du doseur échoue
def test_arreter_envoie_m6_meme_si_la_coupure_du_doseur_echoue():
    robot, doseur = robot_sim(), ServiceDoseur(sim=True, suckback_t_r_s=0.0)
    m = ServiceManuel(robot, doseur)
    m.jog("X", 1, 0)
    m.doseur_maintenu(6.0)

    def bus_tombe():
        raise OSError("RS485 débranché")
    doseur.arret_urgence = bus_tombe
    m.arreter()                                       # ne doit pas lever
    assert not robot.jog_actif and m.etat()["jog"] is None
    assert "dispenser" in (m.derniere_erreur or "")


# ---- 2. durée maximale d'un JOG continu (keyup perdu côté navigateur)
def test_jog_continu_coupe_apres_la_duree_maximale_malgre_les_battements():
    robot = robot_sim()
    m = ServiceManuel(robot, None, delai_garde_s=5.0, duree_max_jog_s=0.4)
    m.jog("X", 1, 0)
    fin = time.monotonic() + 1.5
    while time.monotonic() < fin and m.etat()["jog"] is not None:
        m.battement()                                  # le navigateur croit la touche tenue
        time.sleep(0.05)
    assert m.etat()["jog"] is None and not robot.jog_actif
    assert "maximum duration" in (m.derniere_erreur or "")


# ---- 3. WebSocket et requêtes d'écriture : refus des autres origines
def _client():
    from fastapi.testclient import TestClient
    from main import app
    return TestClient(app)


def test_ws_refuse_une_origine_etrangere_et_accepte_la_meme():
    from starlette.websockets import WebSocketDisconnect
    from api import robot as api_robot
    api_robot._service = None
    c = _client()
    with pytest.raises(WebSocketDisconnect):
        with c.websocket_connect("/ws/manuel", headers={"origin": "http://evil.example"}):
            pass
    with c.websocket_connect("/ws/manuel", headers={"origin": "http://testserver"}) as ws:
        assert ws.receive_json()["type"] == "erreur"   # accepté ; ici : robot non connecté


def test_requetes_d_ecriture_d_une_autre_origine_refusees_403():
    c = _client()
    assert c.post("/robot/armer", headers={"origin": "http://evil.example"}).status_code == 403
    assert c.post("/robot/armer", headers={"origin": "null"}).status_code == 403
    assert c.post("/robot/armer", headers={"origin": "http://testserver"}).status_code != 403
    assert c.post("/robot/armer").status_code != 403           # client non navigateur (sans Origin)
    assert c.get("/api/config", headers={"origin": "http://evil.example"}).status_code == 200   # lecture libre


# ---- 4. /api/stop arrête aussi le pilotage manuel
def test_api_stop_arrete_les_pilotages_manuels_actifs():
    from api import trajectoire
    robot, doseur = robot_sim(), ServiceDoseur(sim=True, suckback_t_r_s=0.0)
    m = ServiceManuel(robot, doseur)
    m.jog("X", 1, 0)
    m.doseur_maintenu(6.0)
    trajectoire.stop()
    assert m.etat()["jog"] is None and m.etat()["doseur"] is None
    assert not robot.jog_actif and doseur.relay.relais()[0] is False
