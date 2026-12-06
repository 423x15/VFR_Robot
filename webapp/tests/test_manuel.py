"""Tests du pilotage manuel (JOG, pas à pas, doseur maintenu) et du WebSocket /ws/manuel, en simulation."""
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from banc.janome import JanomeError
from services.doseur import ServiceDoseur
from services.manuel import ServiceManuel, vitesse_pas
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


def test_vitesse_du_pas_proportionnelle_pour_un_mouvement_doux():
    assert vitesse_pas(0.1, 30.0) == 2.0                            # plancher : 0,1 mm ne descend pas sous 2 mm/s
    assert vitesse_pas(0.5, 30.0) == 2.0
    assert vitesse_pas(1, 30.0) == 4.0                              # ~0,25 s par pas
    assert vitesse_pas(5, 30.0) == 20.0
    assert vitesse_pas(50, 30.0) == 30.0                            # jamais plus vite que la vitesse réglée
    assert vitesse_pas(5, 1.5) == 1.5                               # réglage plus lent que le plancher : le réglage gagne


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
        assert "maximum duration" in (m.etat()["erreur"] or "")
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


# ---------------------------------------------------------------- suivi du pointeur (le point rouge tenu au doigt)
CONFIG_SUIVI = {"limites_robot": {"x": [0, 300], "y": [0, 320], "z": [0, 100]}, "vitesse_approche_mm_s": 30.0}


@pytest.fixture
def manuel_suivi(robot, doseur):
    m = ServiceManuel(robot, doseur, delai_garde_s=0.3, config=lambda: dict(CONFIG_SUIVI), delai_garde_suivi_s=0.5)
    yield m
    m.arreter()


def tenir(manuel, x, y, duree=1.0, periode=0.1):
    """Simule un doigt qui tient le point rouge en (x, y) : la cible est renvoyée toutes les 100 ms."""
    fin = time.monotonic() + duree
    while time.monotonic() < fin:
        manuel.suivre(x, y)
        time.sleep(periode)


def test_suivi_amene_le_robot_a_la_cible_a_z_constant(manuel_suivi, robot):
    z0 = robot._robot.position()["z_mm"]
    tenir(manuel_suivi, 30.0, 20.0, duree=2.0)
    p = robot._robot.position()
    assert (p["x_mm"], p["y_mm"]) == pytest.approx((30.0, 20.0), abs=0.5)      # arrêt à moins de SEUIL_SUIVI_MM de la cible
    assert p["z_mm"] == pytest.approx(z0)


def test_suivi_un_pas_ne_depasse_jamais_la_longueur_maximale(robot):
    from services.robot import PAS_SUIVI_MAX_MM
    robot.suivi_demarrer()
    assert robot.suivi_pas(200.0, 0.0, 30.0, CONFIG_SUIVI["limites_robot"]) is True
    assert robot._robot.position()["x_mm"] == pytest.approx(PAS_SUIVI_MAX_MM, abs=0.01)
    robot.suivi_arreter()


def test_suivi_borne_la_cible_a_la_course(robot):
    robot.suivi_demarrer()
    limites = {"x": (0.0, 20.0), "y": (0.0, 20.0), "z": (0.0, 100.0)}
    for _ in range(10):
        robot.suivi_pas(500.0, -500.0, 30.0, limites)
    p = robot._robot.position()
    assert (p["x_mm"], p["y_mm"]) == pytest.approx((20.0, 0.0), abs=0.01)
    assert robot.suivi_pas(500.0, -500.0, 30.0, limites) is False            # en butée : plus de mouvement
    robot.suivi_arreter()


def test_suivi_s_arrete_sans_nouvelles_du_navigateur(robot, doseur):
    # garde à 0 : dès qu'un tour de boucle passe sans nouvelle cible, la poursuite s'arrête (le simulateur va trop vite pour
    # laisser expirer une vraie garde de 0,5 s avant la cible)
    m = ServiceManuel(robot, doseur, delai_garde_s=0.3, config=lambda: dict(CONFIG_SUIVI), delai_garde_suivi_s=0.0)
    m.suivre(250.0, 0.0)                                                      # une seule cible, puis plus rien
    assert attendre(lambda: m._suivi_thread is not None and not m._suivi_thread.is_alive(), 3.0)
    assert not robot.suivi_actif
    assert x_mm(robot) < 250.0                                                # la poursuite a été coupée avant la cible
    m.arreter()


def test_suivi_relache_arrete_apres_le_pas_en_cours(manuel_suivi, robot):
    manuel_suivi.suivre(250.0, 0.0)
    manuel_suivi.arreter_suivi()
    assert attendre(lambda: not robot.suivi_actif, 3.0)
    assert x_mm(robot) < 30.0


def test_suivi_refuse_un_jog_et_inversement(manuel_suivi, robot):
    manuel_suivi.suivre(100.0, 0.0)
    with pytest.raises(RuntimeError, match="follow"):
        robot.jog_demarrer("X", 1, 0)
    manuel_suivi.arreter_suivi()
    assert attendre(lambda: not robot.suivi_actif, 3.0)
    manuel_suivi.jog("X", 1, 0)
    with pytest.raises(RuntimeError):
        manuel_suivi.suivre(5.0, 5.0)                                         # un JOG est en cours : pas de suivi
    manuel_suivi.arreter()


def test_suivi_refuse_robot_non_arme(manuel_suivi, robot):
    robot.desarmer()
    with pytest.raises(PermissionError):
        manuel_suivi.suivre(10.0, 10.0)
    assert not robot.suivi_actif


def test_suivi_refuse_une_cible_non_finie(manuel_suivi):
    with pytest.raises(ValueError):
        manuel_suivi.suivre(float("nan"), 5.0)


def test_arreter_coupe_le_suivi(manuel_suivi, robot):
    manuel_suivi.suivre(250.0, 0.0)
    manuel_suivi.arreter()
    assert attendre(lambda: not robot.suivi_actif, 3.0)
