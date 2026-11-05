"""Tests du pilote Janome Ethernet contre le simulateur (aucun matériel requis)."""
import pytest

from banc.janome import JanomeError
from banc.janome_ethernet import (
    JanomeEthernet, PORT_LOGICIEL_OFFICIEL,
    construire_trame_eth, analyser_trame_eth,
)
from banc.simulation import FauxJanomeEthernet


# ------------------------------------------------------------------ fixtures
@pytest.fixture
def faux():
    return FauxJanomeEthernet()


@pytest.fixture
def robot(faux):
    return JanomeEthernet(sock=faux)


@pytest.fixture
def robot_arme(faux):
    r = JanomeEthernet(sock=faux)
    r.mouvements_autorises = True
    return r


# ------------------------------------------------------------------ trames de référence (matériel réel)
def test_trame_r0():
    # vérifié sur le robot réel : $...SUM...CR -> longueur 4o BE + 0x0303 + ASCII
    assert construire_trame_eth("R", "0") == b"\x00\x00\x00\x08\x03\x03R0"


def test_trame_decodage_reponse_reelle():
    # réponse finale réelle à R0 observée sur le robot : r0 + 0000 (succès)
    rep = analyser_trame_eth(b"\x00\x00\x00\x0c\x03\x03r00000")
    assert rep.cmd == "r"
    assert rep.sous_cmd == "0"
    assert rep.donnees == "0000"
    assert rep.ok is True


def test_trame_trop_courte():
    with pytest.raises(ValueError):
        analyser_trame_eth(b"\x00\x00\x00\x06\x03\x03")


def test_port_officiel_refuse():
    with pytest.raises(ValueError, match="réservé"):
        JanomeEthernet(ip="192.168.200.180", port=PORT_LOGICIEL_OFFICIEL)


# ------------------------------------------------------------------ lecture via simulateur
def test_info(robot):
    r = robot.info()
    assert "raw" in r
    assert len(r["raw"]) > 0


def test_statut(robot):
    s = robot.statut()
    assert s["mode"] == "02"
    assert s["code_etat"] == "00080000"


def test_position_initiale(robot):
    p = robot.position()
    assert p["x_mm"] == 0.0
    assert p["y_mm"] == 0.0


def test_lire_entree(robot):
    etat = robot.lire_entree(0, 1)
    assert isinstance(etat, bool)


def test_lire_es(robot):
    brut = robot.lire_es(3)
    assert isinstance(brut, str)


def test_brut_autorise(robot):
    r = robot.brut("B0")
    assert len(r) > 0


def test_brut_refuse(robot):
    with pytest.raises(JanomeError, match="refusée"):
        robot.brut("R3")


# ------------------------------------------------------------------ armement
def test_action_sans_armement(robot):
    with pytest.raises(JanomeError, match="armer"):
        robot.servos_on()
    with pytest.raises(JanomeError, match="armer"):
        robot.demarrer()
    with pytest.raises(JanomeError, match="armer"):
        robot.aller_a(10, 20, 5)


def test_arret_temporaire_toujours_permis(robot):
    robot.arret_temporaire()


# ------------------------------------------------------------------ actions (simulateur)
def test_servos_on(robot_arme):
    robot_arme.servos_on()
    assert robot_arme._sock._interne._servos_init is True


def test_changer_programme(robot_arme):
    robot_arme.changer_programme(5)
    s = robot_arme.statut()
    assert s["programme"] == 5


def test_demarrer(robot_arme):
    robot_arme.changer_programme(1)
    robot_arme.demarrer()
    s = robot_arme.statut()
    assert s["code_etat"] == "00080000"


def test_aller_a(robot_arme):
    robot_arme.aller_a(150.0, 100.0, 25.0)
    p = robot_arme.position()
    assert p["x_mm"] == pytest.approx(150.0, abs=0.001)
    assert p["y_mm"] == pytest.approx(100.0, abs=0.001)
    assert p["z_mm"] == pytest.approx(25.0, abs=0.001)
