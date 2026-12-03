"""Tests du pilote Janome Ethernet contre le simulateur (aucun matériel requis)."""
import queue
import threading
import time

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
    with pytest.raises(ValueError, match="reserved"):
        JanomeEthernet(ip="192.168.200.180", port=PORT_LOGICIEL_OFFICIEL)


# ------------------------------------------------------------------ lecture via simulateur
def test_info(robot):
    r = robot.info()
    assert "raw" in r
    assert len(r["raw"]) > 0


def test_statut(robot):
    s = robot.statut()
    assert s["mode"] == "02"
    assert s["code_etat"] == "00000008"
    assert s["canal"] == "04"               # Ethernet (comme sur le robot réel)
    assert s["programme"] == 0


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
    with pytest.raises(JanomeError, match="refused"):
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
    assert s["code_etat"] == "00000008"


def test_aller_a(robot_arme):
    robot_arme.aller_a(150.0, 100.0, 25.0)
    p = robot_arme.position()
    assert p["x_mm"] == pytest.approx(150.0, abs=0.001)
    assert p["y_mm"] == pytest.approx(100.0, abs=0.001)
    assert p["z_mm"] == pytest.approx(25.0, abs=0.001)


# ------------------------------------------------------------------ R4 pendant une action
class SocketLent:
    """Faux socket scripté : R3 reçoit son accusé, mais la réponse finale n'arrive qu'après
    un R4 (comme un robot qui exécute un programme long)."""

    def __init__(self, reponse_r4="ok"):
        self._q = queue.Queue()
        self._tampon = bytearray()
        self.recus: list[str] = []
        self._reponse_r4 = reponse_r4

    def settimeout(self, _):
        pass

    def _pousser(self, cmd, sous, donnees=""):
        self._q.put(construire_trame_eth(cmd, sous, donnees))

    def sendall(self, data: bytes):
        corps = data[6:].decode("ascii")
        self.recus.append(corps)
        if corps == "R3":
            self._pousser("R", "3")
        elif corps == "R4":
            if self._reponse_r4 == "ok":
                self._pousser("R", "4")
                self._pousser("r", "4", "0000")
                self._pousser("r", "3", "FFFF")        # programme interrompu
            else:                                       # e2 : R4 refusé, le programme continue
                self._pousser("e", "2", "00")
                self._pousser("r", "3", "0000")

    def recv(self, n: int) -> bytes:
        if not self._tampon:
            try:
                self._tampon.extend(self._q.get(timeout=3))
            except queue.Empty:
                raise TimeoutError("timed out")
        data = bytes(self._tampon[:n])
        del self._tampon[:n]
        return data

    def close(self):
        pass


def _lancer_r3(robot):
    erreurs = []

    def cible():
        try:
            robot.demarrer()
        except Exception as exc:                        # pragma: no cover
            erreurs.append(exc)

    th = threading.Thread(target=cible)
    th.start()
    t0 = time.time()
    while not robot._action_en_cours and time.time() - t0 < 2:
        time.sleep(0.01)
    time.sleep(0.05)
    return th, erreurs


def test_r4_pendant_action_interrompt_r3():
    sock = SocketLent()
    robot = JanomeEthernet(sock=sock)
    robot.mouvements_autorises = True
    th, erreurs = _lancer_r3(robot)
    robot.arret_temporaire()
    th.join(5)
    assert not th.is_alive() and not erreurs
    assert sock.recus == ["R3", "R4"]
    assert robot.derniere_action_interrompue is True
    assert robot.reponses_r4 == ["acknowledged", "0000"]


def test_r4_refuse_pendant_action_ne_casse_pas_r3():
    sock = SocketLent(reponse_r4="e2")
    robot = JanomeEthernet(sock=sock)
    robot.mouvements_autorises = True
    th, erreurs = _lancer_r3(robot)
    robot.arret_temporaire()
    th.join(5)
    assert not th.is_alive() and not erreurs
    assert robot.derniere_action_interrompue is False
    assert len(robot.reponses_r4) == 1 and "e2" in robot.reponses_r4[0]


def test_ffff_sans_r4_reste_une_erreur():
    sock = SocketLent()
    robot = JanomeEthernet(sock=sock)
    robot.mouvements_autorises = True
    sock._pousser("R", "3")
    sock._pousser("r", "3", "FFFF")
    with pytest.raises(JanomeError):
        robot._action("R", "3")


def test_refus_immediat_ffff_leve_tout_de_suite():
    """Constaté sur le robot : R3 refusé -> directement `r3FFFF`, sans accusé `R3`."""
    class SocketRefus(SocketLent):
        def sendall(self, data):
            corps = data[6:].decode("ascii")
            self.recus.append(corps)
            if corps == "R3":
                self._pousser("r", "3", "FFFF")
            elif corps == "B1":                               # relecture de diagnostic : standby, mode 02, canal Ethernet
                self._pousser("b", "1", "020004000001" "00000008")
            elif corps in ("F1", "F2"):
                self._pousser("f", corps[1], "0016")

    robot = JanomeEthernet(sock=SocketRefus())
    robot.mouvements_autorises = True
    t0 = time.time()
    with pytest.raises(JanomeError, match="FFFF") as exc:
        robot.demarrer()
    assert time.time() - t0 < 1.0
    # le message dit la vraie cause : état du robot et codes d'erreur relus, pas seulement « vérifier le mode »
    assert "F1 = 0016" in str(exc.value) and "F2 = 0016" in str(exc.value) and "R3" in str(exc.value)


def test_r4_accepte_sans_reponse_finale_termine_l_action(monkeypatch):
    """Constaté sur le robot : après `r40000` plus aucune réponse (robot en pause)."""
    import banc.janome_ethernet as mod
    monkeypatch.setattr(mod, "DELAI_APRES_R4", 0.3)

    class SocketPause(SocketLent):
        def sendall(self, data):
            corps = data[6:].decode("ascii")
            self.recus.append(corps)
            if corps == "R3":
                self._pousser("R", "3")
            elif corps == "R4":
                self._pousser("r", "4", "0000")        # et rien d'autre

    sock = SocketPause()
    robot = JanomeEthernet(sock=sock)
    robot.mouvements_autorises = True
    th, erreurs = _lancer_r3(robot)
    robot.arret_temporaire()
    th.join(5)
    assert not th.is_alive() and not erreurs
    assert robot.derniere_action_interrompue is True


# ------------------------------------------------------------------ M2 / M3 (format du manuel, validé sur le robot réel le 2026-11-18)
def test_encodage_vitesse():
    assert JanomeEthernet._encoder_vitesse(20.0) == "00C8"
    assert JanomeEthernet._encoder_vitesse(15.5) == "009B"
    assert JanomeEthernet._encoder_vitesse(10.0) == "0064"
    with pytest.raises(ValueError):
        JanomeEthernet._encoder_vitesse(0.0)


def test_trame_m2_exemple_notebooklm():
    """Exemple chiffré fourni : 20 mm/s vers X100 Y150 Z15 R10 (avec MT1=MT2=1, que nous
    n'utilisons pas : on compare la partie commune)."""
    d = JanomeEthernet._encoder_vitesse(20.0) + JanomeEthernet._encoder_position(100, 150, 15, 10)
    assert d.startswith("00C8" "00000001" "00030D40" "000493E0" "00007530" "00004E20")
    assert len(d) == 60


def test_trame_m3_exemple_notebooklm():
    pos_fin = JanomeEthernet._encoder_position(50, 50, 0, -10)
    assert pos_fin.startswith("00000001" "000186A0" "000186A0" "00000000" "FFFFB1E0")
    d = (JanomeEthernet._encoder_vitesse(10) + JanomeEthernet._encoder_position(10, 10, 0, 10)
         + JanomeEthernet._encoder_vitesse(10) + pos_fin)
    assert len(d) == 120


def test_m1_inchange_apres_refactor(robot_arme, faux):
    robot_arme.aller_a(5.0, 0.0, 0.0)
    assert faux._interne._position["x"] == 5.0


def test_ligne_a_sim(robot_arme, faux):
    robot_arme.ligne_a(10.0, 5.0, 2.0, vitesse_mm_s=10.0)
    p = robot_arme.position()
    assert (p["x_mm"], p["y_mm"], p["z_mm"]) == (10.0, 5.0, 2.0)


def test_arc_par_sim_arrive_au_point_final(robot_arme):
    robot_arme.arc_par(milieu=(5.0, 5.0, 0.0), fin=(10.0, 0.0, 0.0), vitesse_mm_s=10.0)
    p = robot_arme.position()
    assert (p["x_mm"], p["y_mm"]) == (10.0, 0.0)


def test_m2_m3_refuses_sans_armement(robot):
    with pytest.raises(JanomeError):
        robot.ligne_a(1, 1, 1, 10.0)
    with pytest.raises(JanomeError):
        robot.arc_par((1, 1, 0), (2, 0, 0), 10.0)


# ------------------------------------------------------------------ M7 (chemin continu)
def _robot_arme():
    from banc.simulation import FauxJanomeEthernet
    r = JanomeEthernet(sock=FauxJanomeEthernet())
    r.mouvements_autorises = True
    return r


def test_m7_bloc_conforme_a_l_exemple_constructeur():
    r = _robot_arme()
    # bloc P2 de l'exemple du manuel : 50 mm/s, passage, X=100 Y=0 Z=10 R=10 deg
    bloc = r._encoder_vitesse(50) + "0000" + r._encoder_position(100, 0, 10, 10)
    assert bloc.startswith("01F40000" + "00000001" + "00030D40" + "00000000" + "00004E20" + "00004E20")
    assert len(bloc) == 64


def test_m7_chemin_continu_arrive_au_dernier_point():
    r = _robot_arme()
    r.chemin_continu([(100, 0, 10, 0), (100, 100, 20, 1), (0, 100, 15, 0), (0, 0, 0, 2)], 50)
    p = r.position()
    assert (p["x_mm"], p["y_mm"], p["z_mm"]) == (0.0, 0.0, 0.0)


def test_m7_refuse_un_chemin_mal_forme():
    import pytest
    r = _robot_arme()
    with pytest.raises(ValueError):
        r.chemin_continu([(1, 1, 0, 0)], 50)                      # pas de point FIN
    with pytest.raises(ValueError):
        r.chemin_continu([(1, 1, 0, 1), (2, 2, 0, 1), (3, 3, 0, 2)], 50)   # arc suivi d'un arc
    with pytest.raises(ValueError):
        r.chemin_continu([(i, 0, 0, 0) for i in range(249)] + [(0, 0, 0, 2)], 50)   # > 250 points


# ------------------------------------------------------------------ JOG (M4/M5/M6)
from banc.janome import construire_trame


def _donnees_m4_manuel() -> str:
    # format confirmé au banc : réservé 00, axe X (00), sens + (00), vitesse haute (02), outil = 56 zéros
    return "00" + "00" + "00" + "02" + "0" * 56


def test_trame_m4_exemple_manuel():
    donnees = _donnees_m4_manuel()
    assert construire_trame("M", "4", donnees) == b"$M4" + donnees.encode() + b"83\r"
    assert JanomeEthernet._donnees_m4("X", 1, 2) == donnees


def test_donnees_m4_axes_et_sens():
    assert JanomeEthernet._donnees_m4("Y", 1, 0) == "00" + "01" + "00" + "00" + "0" * 56
    assert JanomeEthernet._donnees_m4("Z", -1, 1) == "00" + "02" + "01" + "01" + "0" * 56


def test_trames_m5_m6_manuel():
    assert construire_trame("M", "5", "02") == b"$M502E4\r"
    assert construire_trame("M", "6") == b"$M683\r"


def test_jog_refuse_sans_armement(robot):
    with pytest.raises(JanomeError):
        robot.jog_demarrer("X", 1, 0)
    assert robot.jog_arreter() is False       # toujours permis, rien à arrêter


def test_jog_axe_r_refuse(robot_arme):
    with pytest.raises(ValueError):
        robot_arme.jog_demarrer("R", 1)


def test_jog_deplace_puis_arrete(robot_arme):
    robot_arme.jog_demarrer("X", 1, 0)
    for _ in range(5):
        robot_arme.jog_entretenir()
    assert robot_arme.position()["x_mm"] == 5.0
    assert robot_arme.jog_arreter() is True


def test_jog_y_z_et_sens_negatif(robot_arme):
    for axe, sens, cle in (("Y", 1, "y_mm"), ("Z", -1, "z_mm"), ("X", -1, "x_mm")):
        robot_arme.aller_a(10, 10, 10)
        robot_arme.jog_demarrer(axe, sens, 0)
        robot_arme.jog_entretenir()
        assert robot_arme.position()[cle] == 10 + sens * 1.0
        robot_arme.jog_arreter()


def test_m5_sans_m4_tolere(robot_arme):
    robot_arme.jog_entretenir()                # le robot répond m5 FFFF, non sollicité
    assert robot_arme.position()["x_mm"] == 0.0


def test_limite_de_course_m6_non_sollicite(robot_arme, faux):
    faux._interne._position["x"] = 299.5
    robot_arme.jog_demarrer("X", 1, 0)
    robot_arme.jog_entretenir()                # atteint la butée : m6 non sollicité
    assert robot_arme.position()["x_mm"] == 300.0
    robot_arme.jog_arreter()                   # ne lève pas


def test_chien_de_garde_simule(robot_arme, faux):
    horloge = [0.0]
    faux._interne.horloge = lambda: horloge[0]
    robot_arme.jog_demarrer("X", 1, 0)
    horloge[0] = 0.2                           # plus de 150 ms sans M5
    robot_arme.jog_entretenir()
    assert robot_arme.position()["x_mm"] == 0.0
    assert faux._interne._jog is None


def test_m4_refuse_leve_erreur(robot_arme, faux):
    faux._interne.refuser_jog = True
    with pytest.raises(JanomeError, match="External Run"):
        robot_arme.jog_demarrer("X", 1, 0)
