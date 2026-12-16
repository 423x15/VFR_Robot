"""Check-list de démarrage : l'état de chaque étape est lu sur la réalité (réseau, robot, doseur),
jamais mémorisé côté navigateur.

Étapes (dans l'ordre) : reseau, ping, connexion, mode, arme, init, doseur.
Chaque étape : {"id", "titre", "etat": ok|ko|attente|en_cours, "detail", "action"}.
`action` = nom de l'action que le bouton de la page peut lancer (ou None).
"""
from __future__ import annotations

import ipaddress
import os
import socket
import subprocess
import sys

ETAT_ATTENTE_INIT = "00000002"
ETAT_INIT_EN_COURS = "00000003"
ETAT_ARRET_TEMPORAIRE = "00000028"


# ------------------------------------------------------------------ vérifications réseau
def _plateforme() -> str:
    return "win32" if os.name == "nt" else sys.platform


def ip_source_vers(ip_robot: str) -> str | None:
    """Adresse IP que le PC utiliserait pour joindre le robot (aucun paquet n'est envoyé)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect((ip_robot, 9))
        return s.getsockname()[0]
    except OSError:
        return None
    finally:
        s.close()


def verifier_ip(ip: str) -> str:
    """Valide une adresse IPv4 (évite d'injecter autre chose dans la commande ping)."""
    return str(ipaddress.IPv4Address(ip))


def ping(ip: str, essais: int = 4, delai_ms: int = 1000) -> dict:
    """Ping système. Une réponse = une ligne contenant TTL= (identique en français/anglais)."""
    ip = verifier_ip(ip)
    plateforme = _plateforme()
    if plateforme == "win32":
        cmd = ["ping", "-n", str(essais), "-w", str(delai_ms), ip]
    elif plateforme == "darwin":  # sous macOS, -W est en millisecondes (en secondes sous Linux)
        cmd = ["ping", "-c", str(essais), "-W", str(delai_ms), ip]
    else:
        cmd = ["ping", "-c", str(essais), "-W", str(max(1, delai_ms // 1000)), ip]
    try:
        sortie = subprocess.run(cmd, capture_output=True, text=True, errors="replace",
                                timeout=essais * delai_ms / 1000 + 5).stdout
    except (OSError, subprocess.TimeoutExpired) as exc:
        return {"ok": False, "recus": 0, "envoyes": essais, "detail": f"ping failed: {exc}"}
    recus = sortie.upper().count("TTL=")
    return {"ok": recus == essais, "partiel": 0 < recus < essais,
            "recus": recus, "envoyes": essais,
            "detail": f"{recus}/{essais} replies from {ip}"}


# ------------------------------------------------------------------ assemblage des étapes
def _etape(id_: str, titre: str, etat: str, detail: str, action: str | None = None,
           libelle: str | None = None) -> dict:
    return {"id": id_, "titre": titre, "etat": etat, "detail": detail,
            "action": action, "libelle": libelle}


def construire_etapes(ip_robot: str, dernier_ping: dict | None, service, doseur_connecte: bool,
                      simulation: bool = False, port_doseur: str | None = None) -> list[dict]:
    """Calcule l'état des 7 étapes. `service` = ServiceRobot connecté, ou None."""
    etapes: list[dict] = []

    # 1. réseau du PC
    source = ip_source_vers(ip_robot)
    if simulation:
        etapes.append(_etape("reseau", "PC network", "ok", "Simulation mode: network not checked."))
        etapes.append(_etape("ping", "Robot answers ping", "ok", "Simulation mode: no ping."))
        source = None
    prefixe = ".".join(ip_robot.split(".")[:3]) + "."
    if simulation:
        pass
    elif source and source.startswith(prefixe):
        etapes.append(_etape("reseau", "PC network", "ok", f"This PC's address on the robot network: {source} (robot: {ip_robot}). Same network: OK."))
    else:
        etapes.append(_etape(
            "reseau", "PC network", "ko",
            f"The PC does not use the {prefixe}x network (address used: {source or 'none'}). "
            f"Set a static IP 192.168.200.250 / 255.255.255.0 on the Ethernet adapter "
            f"(administrator prompt: netsh interface ip set address name=\"Ethernet\" static "
            f"192.168.200.250 255.255.255.0). Also check that the cable is plugged into the robot LAN port "
            f"and that the robot is powered on (otherwise the Ethernet adapter shows “cable unplugged”).",
            "reseau", "Check again"))

    # 2. ping
    if simulation:
        pass
    elif dernier_ping is None:
        etapes.append(_etape("ping", "Robot answers ping", "attente",
                             "Robot on, pendant in External Run Mode and Start Channel = Ethernet: "
                             "run the test.", "ping", "Run ping"))
    elif dernier_ping["ok"]:
        etapes.append(_etape("ping", "Robot answers ping", "ok", dernier_ping["detail"],
                             "ping", "Repeat"))
    else:
        conseil = ("Unstable link: check the cable and wait for the robot to finish starting. "
                   if dernier_ping.get("partiel") else
                   "No answer: robot off or still starting, RJ45 cable, "
                   "External Run Mode and Start Channel = Ethernet on the pendant. ")
        etapes.append(_etape("ping", "Robot answers ping", "ko",
                             f"{dernier_ping['detail']}. {conseil}", "ping", "Ping again"))

    # 3. connexion
    statut = None
    if service is None:
        etapes.append(_etape("connexion", "Robot connection", "attente",
                             "Opens the TCP link (the robot accepts only ONE connection: close any "
                             "robot_console.py console).", "connecter", "Connect"))
    else:
        statut = service.statut()
        if "erreur" in statut:
            etapes.append(_etape("connexion", "Robot connection", "ko",
                                 f"Link open but the robot does not answer: {statut['erreur']}",
                                 "connecter", "Reconnect"))
        else:
            etapes.append(_etape("connexion", "Robot connection", "ok", f"Connected to {ip_robot}."))

    # 4. mode du robot
    if statut is None or "erreur" in statut:
        etapes.append(_etape("mode", "External Run mode + Ethernet channel", "attente",
                             "Available once connected."))
    elif statut.get("mode") == "02" and statut.get("canal") == "04":
        etapes.append(_etape("mode", "External Run mode + Ethernet channel", "ok",
                             "Run mode (external), start channel Ethernet."))
    else:
        etapes.append(_etape(
            "mode", "External Run mode + Ethernet channel", "ko",
            f"B1 reports mode {statut.get('mode')} / channel {statut.get('canal')} (expected 02 / 04). "
            "On the pendant: MODE → External Run Mode, then Administration → Administration Settings Mode → "
            "Start Channel = Ethernet. Without this the robot refuses starts.",
            "recontrole", "Re-read status"))

    # 5. armement (R0 exige le robot armé)
    if service is None:
        etapes.append(_etape("arme", "Arm the robot", "attente", "Available once connected."))
    elif service.arme:
        etapes.append(_etape("arme", "Arm the robot", "ok", "Movements allowed.",
                             "desarmer", "Disarm"))
    else:
        etapes.append(_etape("arme", "Arm the robot", "attente",
                             "Allows movements from the webapp. Operator present, area clear, "
                             "hand on the emergency stop. The hardware emergency stop remains the only real safety.",
                             "armer", "Arm"))

    # 6. initialisation mécanique
    code = (statut or {}).get("code_etat")
    exec_ = service.execution() if service is not None else {}
    if statut is None or "erreur" in statut:
        etapes.append(_etape("init", "Mechanical initialisation (R0)", "attente", "Available once connected."))
    elif exec_.get("en_cours") and exec_.get("action") == "init":
        etapes.append(_etape("init", "Mechanical initialisation (R0)", "en_cours",
                             "The robot is searching for its origins, do not touch…"))
    elif code == ETAT_INIT_EN_COURS:
        etapes.append(_etape("init", "Mechanical initialisation (R0)", "en_cours", "Initialisation in progress."))
    elif code == ETAT_ATTENTE_INIT:
        etapes.append(_etape("init", "Mechanical initialisation (R0)", "attente",
                             "The robot is not initialised (armed in the previous step). ⚠ It will MOVE to its end stops: area clear, "
                             "hand on the emergency stop.", "initialiser", "Initialise the robot"))
    elif code == ETAT_ARRET_TEMPORAIRE:
        etapes.append(_etape("init", "Mechanical initialisation (R0)", "ko",
                             "Robot in temporary stop (after a stop). It will return to its start "
                             "point, moving: area clear.", "annuler", "Return to start"))
    elif exec_.get("erreur"):
        etapes.append(_etape("init", "Mechanical initialisation (R0)", "ko",
                             f"Error: {exec_['erreur']}", "initialiser", "Retry"))
    else:
        etapes.append(_etape("init", "Mechanical initialisation (R0)", "ok",
                             f"Robot initialised ({(statut or {}).get('etat_nom', code)})."))

    # 7. doseur
    if doseur_connecte:
        sur = f"on {port_doseur}" if port_doseur else "in simulation"
        etapes.append(_etape("doseur", "Dispenser (EC200 2.0)", "ok", f"Dispenser connected {sur}. To change port or switch from simulation to the real dispenser: choose the port and reconnect.",
                             "doseur", "Reconnecter"))
    else:
        etapes.append(_etape("doseur", "Dispenser (EC200 2.0)", "attente",
                             "Choose the COM port of the RS485 adapter (or simulation to try without a "
                             "dispenser). Everything is reset to zero on connection.", "doseur", "Connect the dispenser"))
    return etapes


def tout_pret(etapes: list[dict]) -> bool:
    return all(e["etat"] == "ok" for e in etapes)
