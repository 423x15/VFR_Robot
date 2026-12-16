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


# ------------------------------------------------------------------ aide IP : commande par OS, câble débranché
def _reseau_ko(monkeypatch, plateforme, adaptateurs):
    monkeypatch.setattr(prep, "ip_source_vers", lambda ip: "192.168.1.42")
    monkeypatch.setattr(prep, "_plateforme", lambda: plateforme)
    monkeypatch.setattr(prep, "adaptateurs_ethernet", lambda: adaptateurs)
    etapes = prep.construire_etapes("192.168.200.180", None, None, False)
    return next(e for e in etapes if e["id"] == "reseau")


def test_commande_windows_avec_le_vrai_nom_de_la_carte_branchee(monkeypatch):
    e = _reseau_ko(monkeypatch, "win32", [("Ethernet", False), ("Ethernet 2", True)])
    assert e["etat"] == "ko"
    assert e["commande"] == 'netsh interface ip set address name="Ethernet 2" static 192.168.200.250 255.255.255.0'
    assert "PowerShell as administrator" in e["detail"]
    assert "netsh" not in e["detail"]


def test_commande_mac(monkeypatch):
    e = _reseau_ko(monkeypatch, "darwin", [("USB 10/100/1000 LAN", True)])
    assert e["commande"] == 'networksetup -setmanual "USB 10/100/1000 LAN" 192.168.200.250 255.255.255.0 ""'
    assert "Terminal" in e["detail"]


@pytest.mark.parametrize("adaptateurs", [[], [("Ethernet", False)]])
def test_aucune_carte_active_parle_du_cable_sans_proposer_de_commande(monkeypatch, adaptateurs):
    e = _reseau_ko(monkeypatch, "win32", adaptateurs)
    assert e["etat"] == "ko" and e["commande"] is None
    assert "cable" in e["detail"] and "powered on" in e["detail"]


def test_cartes_illisibles_propose_quand_meme_la_commande(monkeypatch):
    e = _reseau_ko(monkeypatch, "win32", None)
    assert 'name="Ethernet"' in e["commande"]
    assert "cable" in e["detail"]


def test_plusieurs_cartes_branchees_demande_de_verifier_le_nom(monkeypatch):
    e = _reseau_ko(monkeypatch, "win32", [("Ethernet", True), ("Ethernet 2", True)])
    assert "Several" in e["detail"] and "Ethernet 2" in e["detail"]


@pytest.mark.parametrize("nom", ['x"; calc; "', "Ethernet de l'atelier"])
def test_nom_de_carte_refuse_aucune_commande_plutot_qu_une_autre_carte(monkeypatch, nom):
    e = _reseau_ko(monkeypatch, "win32", [("Ethernet", False), (nom, True)])
    assert e["commande"] is None and "by hand" in e["detail"]


def test_la_commande_nomme_la_carte_et_demande_de_verifier_que_c_est_celle_du_robot(monkeypatch):
    e = _reseau_ko(monkeypatch, "win32", [("Ethernet", True)])
    assert "only if “Ethernet” is the adapter connected to the robot" in e["detail"]


def test_autre_os_pas_de_commande(monkeypatch):
    e = _reseau_ko(monkeypatch, "linux", None)
    assert e["commande"] is None and "192.168.200.250" in e["detail"]


def test_adresse_proposee_suit_le_reseau_du_robot_sans_prendre_la_sienne(monkeypatch):
    assert prep.ip_conseillee("10.0.0.5") == "10.0.0.250"
    assert prep.ip_conseillee("10.0.0.250") == "10.0.0.251"


def _sorties(monkeypatch, plateforme, par_commande):
    class R:
        def __init__(self, s): self.stdout, self.returncode = s, 0

    def run(cmd, **k):
        return R(par_commande[cmd[-1]])

    monkeypatch.setattr(prep, "_plateforme", lambda: plateforme)
    monkeypatch.setattr(prep.subprocess, "run", run)


def test_lecture_des_cartes_sous_macos(monkeypatch):
    ordre = """An asterisk (*) denotes that a network service is disabled.
(1) USB 10/100/1000 LAN
(Hardware Port: USB 10/100/1000 LAN, Device: en7)

(2) Thunderbolt Bridge
(Hardware Port: Thunderbolt Bridge, Device: bridge0)

(3) Wi-Fi
(Hardware Port: Wi-Fi, Device: en0)

(4) Adaptateur atelier
(Hardware Port: AX88179A, Device: en8)
"""
    _sorties(monkeypatch, "darwin", {"-listnetworkserviceorder": ordre,
                                     "en7": "\tstatus: active\n", "en8": "\tstatus: inactive\n"})
    assert prep._lire_adaptateurs() == [("USB 10/100/1000 LAN", True), ("Adaptateur atelier", False)]


def test_lecture_des_cartes_sous_windows(monkeypatch):
    class R:
        stdout, returncode = "Disconnected|Ethernet\nUp|Ethernet 2\n", 0

    monkeypatch.setattr(prep, "_plateforme", lambda: "win32")
    monkeypatch.setattr(prep.subprocess, "run", lambda cmd, **k: R())
    assert prep._lire_adaptateurs() == [("Ethernet", False), ("Ethernet 2", True)]


def test_lecture_des_cartes_en_echec_donne_none(monkeypatch):
    def run(cmd, **k):
        raise prep.subprocess.TimeoutExpired(cmd, 4)

    monkeypatch.setattr(prep, "_plateforme", lambda: "win32")
    monkeypatch.setattr(prep.subprocess, "run", run)
    assert prep._lire_adaptateurs() is None


def test_macos_adaptateur_usb_retire_compte_comme_debranche_et_iphone_ignore(monkeypatch):
    ordre = """(1) USB 10/100/1000 LAN
(Hardware Port: USB 10/100/1000 LAN, Device: en5)

(2) iPhone USB
(Hardware Port: iPhone USB, Device: en14)
"""

    class R:
        def __init__(self, s, code): self.stdout, self.returncode = s, code

    def run(cmd, **k):
        return R(ordre, 0) if cmd[0] == "networksetup" else R("", 1)

    monkeypatch.setattr(prep, "_plateforme", lambda: "darwin")
    monkeypatch.setattr(prep.subprocess, "run", run)
    assert prep._lire_adaptateurs() == [("USB 10/100/1000 LAN", False)]


def test_windows_noms_accentues_lus_en_utf8(monkeypatch):
    appels = []

    class R:
        stdout, returncode = "Up|Réseau atelier\n", 0

    def run(cmd, **k):
        appels.append((cmd, k))
        return R()

    monkeypatch.setattr(prep, "_plateforme", lambda: "win32")
    monkeypatch.setattr(prep.subprocess, "run", run)
    assert prep._lire_adaptateurs() == [("Réseau atelier", True)]
    assert "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8" in appels[0][0][-1]
    assert appels[0][1]["encoding"] == "utf-8"


def test_macos_filtre_sur_le_port_materiel_pas_sur_le_nom_du_service(monkeypatch):
    ordre = """(1) Maison
(Hardware Port: Wi-Fi, Device: en0)

(2) Tablette
(Hardware Port: iPad USB, Device: en9)
"""
    _sorties(monkeypatch, "darwin", {"-listnetworkserviceorder": ordre,
                                     "en0": "status: active", "en9": "status: active"})
    assert prep._lire_adaptateurs() == []
