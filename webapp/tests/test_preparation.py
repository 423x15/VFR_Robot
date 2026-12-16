"""Check-list de démarrage (services/preparation.py), sans matériel."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from services import preparation as prep
from services.robot import ServiceRobot


def _etats(etapes):
    return {e["id"]: e["etat"] for e in etapes}


def test_ping_refuse_une_adresse_invalide():
    with pytest.raises(ValueError):
        prep.ping("192.168.200.180; rm -rf /")
    with pytest.raises(ValueError):
        prep.verifier_ip("pas une ip")


def test_ping_compte_les_reponses_ttl(monkeypatch):
    class R:
        stdout = "Réponse de 1.2.3.4 : octets=32 temps<1ms TTL=64\nDélai d'attente\nRéponse ... TTL=64\n"
    monkeypatch.setattr(prep.subprocess, "run", lambda *a, **k: R())
    r = prep.ping("192.168.200.180", essais=4)
    assert r["recus"] == 2 and r["ok"] is False and r["partiel"] is True


def test_sans_robot_connecte_les_etapes_dependantes_attendent():
    e = _etats(prep.construire_etapes("192.168.200.180", None, None, False, simulation=True))
    assert e["connexion"] == "attente" and e["mode"] == "attente" and e["init"] == "attente"
    assert e["arme"] == "attente" and e["doseur"] == "attente"


def test_tout_vert_en_simulation_quand_tout_est_fait():
    robot = ServiceRobot(sim=True)
    etapes = prep.construire_etapes("192.168.200.180", None, robot, True, simulation=True)
    assert prep.tout_pret(etapes)


def test_non_arme_ou_doseur_absent_empeche_le_vert():
    robot = ServiceRobot(sim=True)
    robot.desarmer()
    etapes = prep.construire_etapes("192.168.200.180", None, robot, True, simulation=True)
    assert _etats(etapes)["arme"] == "attente" and not prep.tout_pret(etapes)
    robot.armer()
    etapes = prep.construire_etapes("192.168.200.180", None, robot, False, simulation=True)
    assert _etats(etapes)["doseur"] == "attente" and not prep.tout_pret(etapes)


def test_robot_en_attente_init_propose_l_initialisation():
    robot = ServiceRobot(sim=True)
    robot.statut = lambda: {"mode": "02", "canal": "04", "code_etat": prep.ETAT_ATTENTE_INIT,
                            "etat_nom": "attente init mécanique"}
    e = {x["id"]: x for x in prep.construire_etapes("192.168.200.180", None, robot, True, simulation=True)}
    assert e["init"]["etat"] == "attente" and e["init"]["action"] == "initialiser"


def test_mauvais_mode_donne_un_conseil_pendant():
    robot = ServiceRobot(sim=True)
    robot.statut = lambda: {"mode": "01", "canal": "04", "code_etat": "00000008", "etat_nom": "standby"}
    e = {x["id"]: x for x in prep.construire_etapes("192.168.200.180", None, robot, True, simulation=True)}
    assert e["mode"]["etat"] == "ko" and "External Run" in e["mode"]["detail"]


def test_robot_en_pause_propose_de_le_ramener_au_depart():
    robot = ServiceRobot(sim=True)
    robot.statut = lambda: {"mode": "02", "canal": "04", "code_etat": prep.ETAT_ARRET_TEMPORAIRE,
                            "etat_nom": "arrêt temporaire"}
    e = {x["id"]: x for x in prep.construire_etapes("192.168.200.180", None, robot, True, simulation=True)}
    assert e["init"]["etat"] == "ko" and e["init"]["action"] == "annuler"


def test_etape_doseur_dit_le_port_reellement_utilise():
    e = {x["id"]: x for x in prep.construire_etapes("192.168.200.180", None, None, True, simulation=True, port_doseur="COM5")}
    assert "COM5" in e["doseur"]["detail"]
    e = {x["id"]: x for x in prep.construire_etapes("192.168.200.180", None, None, True, simulation=True)}
    assert "simulation" in e["doseur"]["detail"]


def test_etape_reseau_ok_nomme_l_adresse_du_pc_et_celle_du_robot(monkeypatch):
    monkeypatch.setattr(prep, "ip_source_vers", lambda ip: "192.168.200.250")
    etapes = prep.construire_etapes("192.168.200.180", None, None, False, simulation=False)
    reseau = next(e for e in etapes if e["id"] == "reseau")
    assert reseau["etat"] == "ok"
    assert "This PC's address on the robot network: 192.168.200.250" in reseau["detail"]
    assert "robot: 192.168.200.180" in reseau["detail"]


# ------------------------------------------------------------------ ping : unité de -W selon l'OS
@pytest.mark.parametrize("plateforme, attente", [("darwin", "1000"), ("linux", "1")])
def test_ping_attente_en_ms_sur_macos_en_secondes_sous_linux(monkeypatch, plateforme, attente):
    appels = []

    class R:
        stdout = "64 bytes from 192.168.200.180: icmp_seq=0 ttl=64 time=2.1 ms\n" * 4

    monkeypatch.setattr(prep, "_plateforme", lambda: plateforme)
    monkeypatch.setattr(prep.subprocess, "run", lambda cmd, **k: appels.append(cmd) or R())
    assert prep.ping("192.168.200.180")["ok"] is True
    assert appels[0] == ["ping", "-c", "4", "-W", attente, "192.168.200.180"]
