"""Tests du pilote Janome contre le simulateur (aucun matériel requis)."""
import pytest

from banc.janome import (
    Janome, JanomeError,
    construire_trame, analyser_trame,
)
from banc.simulation import FauxJanome


# ------------------------------------------------------------------ fixtures
@pytest.fixture
def faux():
    return FauxJanome()


@pytest.fixture
def robot(faux):
    return Janome(ser=faux)


@pytest.fixture
def robot_arme(faux):
    r = Janome(ser=faux)
    r.mouvements_autorises = True
    return r


# ------------------------------------------------------------------ trames de référence
def test_trame_b0():
    assert construire_trame("B", "0") == b"$B072\r"


def test_trame_b1():
    assert construire_trame("B", "1") == b"$B173\r"


def test_trame_r3():
    assert construire_trame("R", "3") == b"$R385\r"


def test_trame_r1_prog12():
    # programme 12 = 0x000C
    assert construire_trame("R", "1", "000C") == b"$R1000C56\r"


def test_trame_r1_prog76():
    # programme 76 = 0x004C
    assert construire_trame("R", "1", "004C") == b"$R1004C5A\r"


def test_trame_n0():
    assert construire_trame("N", "0") == b"$N07E\r"


def test_trame_r2():
    assert construire_trame("R", "2") == b"$R284\r"


# ------------------------------------------------------------------ SUM
def test_sum_verification():
    # SUM calculé sur le corps minuscule : _sum('b0') = (0x62+0x30)&0xFF = 0x92
    rep = analyser_trame(b"$b092\r")
    assert rep.ok is True
    assert rep.cmd == "b"
    assert rep.sous_cmd == "0"


def test_sum_invalide():
    rep = analyser_trame(b"$b099\r")   # SUM 99 ≠ 72
    assert rep.ok is False


def test_trame_malformee():
    with pytest.raises(ValueError):
        analyser_trame(b"$b0\r")       # trop court (< 4 chars après $)


# ------------------------------------------------------------------ lecture via simulateur
def test_info(robot):
    r = robot.info()
    assert "raw" in r
    assert len(r["raw"]) > 0


def test_statut(robot):
    s = robot.statut()
    assert "mode" in s
    assert "programme" in s
    assert "code_etat" in s
    assert s["mode"] == "02"              # External Run dans le simulateur
    assert s["code_etat"] == "00080000"   # standby


def test_position_initiale(robot):
    p = robot.position()
    assert p["x_mm"] == 0.0
    assert p["y_mm"] == 0.0
    assert p["z_mm"] == 0.0


def test_lire_entree(robot):
    etat = robot.lire_entree(0, 1)
    assert isinstance(etat, bool)


def test_lire_es(robot):
    brut = robot.lire_es(3)
    assert isinstance(brut, str)


def test_erreur_systeme(robot):
    r = robot.lire_erreur_systeme()
    assert isinstance(r, str)


def test_brut_autorise(robot):
    r = robot.brut("B0")
    assert len(r) > 0


def test_brut_refuse(robot):
    with pytest.raises(JanomeError, match="refusée"):
        robot.brut("R3")   # commande d'action non autorisée en brut


# ------------------------------------------------------------------ armement
def test_action_sans_armement(robot):
    with pytest.raises(JanomeError, match="armer"):
        robot.servos_on()

    with pytest.raises(JanomeError, match="armer"):
        robot.demarrer()

    with pytest.raises(JanomeError, match="armer"):
        robot.aller_a(10, 20, 5)


def test_arret_temporaire_toujours_permis(robot):
    """R4 ne nécessite pas d'armement."""
    robot.arret_temporaire()   # ne doit pas lever d'exception


# ------------------------------------------------------------------ actions (simulateur)
def test_servos_on(robot_arme):
    robot_arme.servos_on()
    assert robot_arme._ser._servos_init is True


def test_changer_programme(robot_arme):
    robot_arme.changer_programme(5)
    s = robot_arme.statut()
    assert s["programme"] == 5


def test_demarrer(robot_arme):
    robot_arme.changer_programme(1)
    robot_arme.demarrer()
    s = robot_arme.statut()
    assert s["code_etat"] == "00080000"   # standby après fin programme


def test_retour_home(robot_arme):
    robot_arme.aller_a(50.0, 30.0, 10.0)
    robot_arme.retour_home()
    p = robot_arme.position()
    assert p["x_mm"] == 0.0
    assert p["y_mm"] == 0.0
    assert p["z_mm"] == 0.0


def test_aller_a(robot_arme):
    robot_arme.aller_a(150.0, 100.0, 25.0)
    p = robot_arme.position()
    assert p["x_mm"] == pytest.approx(150.0, abs=0.001)
    assert p["y_mm"] == pytest.approx(100.0, abs=0.001)
    assert p["z_mm"] == pytest.approx(25.0, abs=0.001)


def test_aller_a_negatif(robot_arme):
    robot_arme.aller_a(-50.0, -30.0, 0.0)
    p = robot_arme.position()
    assert p["x_mm"] == pytest.approx(-50.0, abs=0.001)
    assert p["y_mm"] == pytest.approx(-30.0, abs=0.001)


# ------------------------------------------------------------------ erreurs simulateur
def test_erreur_sum_invalide(faux):
    """Le simulateur renvoie e4 si le SUM est mauvais."""
    reponse = faux._traiter(b"$B099\r")   # SUM 99 au lieu de 72
    assert reponse == faux._rep("e", "4")


def test_erreur_commande_inconnue(faux):
    """Le simulateur renvoie e2 pour une commande non implémentée."""
    reponse = faux._traiter(construire_trame("Z", "9"))
    assert reponse == faux._rep("e", "2")
