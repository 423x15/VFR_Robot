"""Check-list de démarrage : l'état de chaque étape est lu sur la réalité (réseau, robot, doseur),
jamais mémorisé côté navigateur.

Étapes (dans l'ordre) : reseau, ping, connexion, mode, arme, init, doseur.
Chaque étape : {"id", "titre", "etat": ok|ko|attente|en_cours, "detail", "action"}.
`action` = nom de l'action que le bouton de la page peut lancer (ou None).
"""
from __future__ import annotations

import ipaddress
import os
import re
import socket
import subprocess
import sys
import time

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


# ------------------------------------------------------------------ aide quand l'adresse du PC ne va pas
def _sortie(cmd: list[str]) -> str:
    r = subprocess.run(cmd, capture_output=True, encoding="utf-8", errors="replace", timeout=4)
    if r.returncode != 0:
        raise OSError(f"{cmd[0]} exited with {r.returncode}")
    return r.stdout


def _carte_active_macos(carte: str) -> bool:
    try:
        return "status: active" in _sortie(["ifconfig", carte])
    except OSError:  # adaptateur USB retiré : macOS garde le service mais l'interface n'existe plus
        return False


def _lire_adaptateurs() -> list[tuple[str, bool]] | None:
    """Cartes Ethernet filaires : (nom à utiliser dans la commande, câble branché). None = impossible à savoir."""
    plateforme = _plateforme()
    try:
        if plateforme == "win32":
            sortie = _sortie(["powershell", "-NoProfile", "-Command",
                              # sinon PowerShell 5 écrit en page de code OEM et les noms accentués arrivent faux
                              "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; "
                              "Get-NetAdapter -Physical | Where-Object MediaType -eq '802.3' | "
                              "ForEach-Object { $_.Status + '|' + $_.Name }"])
            lignes = [l.strip().split("|", 1) for l in sortie.splitlines() if "|" in l]
            return [(nom, etat == "Up") for etat, nom in lignes]
        if plateforme == "darwin":
            sortie = _sortie(["networksetup", "-listnetworkserviceorder"])
            cartes = []
            for nom, port, carte in re.findall(r"^\(\d+\) (.+)\n\(Hardware Port: (.*), Device: (en\d+)\)", sortie, re.M):
                if re.search(r"wi-?fi|iphone|ipad", port, re.I):
                    continue
                cartes.append((nom, _carte_active_macos(carte)))
            return cartes
    except (OSError, subprocess.SubprocessError):
        pass
    return None


_cache_adaptateurs: tuple[float, list[tuple[str, bool]] | None] | None = None


def adaptateurs_ethernet() -> list[tuple[str, bool]] | None:
    """Comme `_lire_adaptateurs`, gardé 5 s : la page interroge la check-list toutes les 2,5 s."""
    global _cache_adaptateurs
    maintenant = time.monotonic()
    if _cache_adaptateurs is None or maintenant - _cache_adaptateurs[0] > 5:
        _cache_adaptateurs = (maintenant, _lire_adaptateurs())
    return _cache_adaptateurs[1]


def ip_conseillee(ip_robot: str) -> str:
    debut, _, dernier = ip_robot.rpartition(".")
    return f"{debut}.{251 if dernier == '250' else 250}"


def aide_reseau(ip_robot: str, source: str | None) -> tuple[str, str | None]:
    """(texte, commande à copier ou None) pour l'étape réseau en échec."""
    prefixe = ip_robot.rpartition(".")[0]
    ip_pc = ip_conseillee(ip_robot)
    probleme = f"The computer does not use the {prefixe}.x network (address used: {source or 'none'}). "
    cartes = adaptateurs_ethernet()
    branchees = [nom for nom, active in cartes or [] if active]
    if cartes is not None and not branchees:
        return (probleme + "No Ethernet link is detected: check that the cable is plugged into the computer and "
                "into the robot LAN port, and that the robot is powered on. A static IP that is already set "
                "comes back by itself once the link is up.", None)
    texte = probleme
    if cartes is None:
        texte += "Check first that the cable is plugged in and that the robot is powered on. "
    texte += f"Set a static IP {ip_pc} / 255.255.255.0 on the Ethernet adapter"
    plateforme = _plateforme()
    if plateforme not in ("win32", "darwin"):
        return texte + ".", None
    if len(branchees) > 1:
        texte += f". Several adapters are connected ({', '.join(branchees)}): check the name in the command"
    # Le nom vient du système et finit dans une commande que l'opérateur colle : caractères simples seulement.
    nom = branchees[0] if branchees else "Ethernet"
    if not re.fullmatch(r"[\w .()#/+-]+", nom):
        return texte + f" (“{nom}”), by hand: its name cannot be used safely in a command.", None
    if branchees:
        texte += f". Run the command only if “{nom}” is the adapter connected to the robot"
    if plateforme == "win32":
        return (texte + ". Paste this in PowerShell as administrator:",
                f'netsh interface ip set address name="{nom}" static {ip_pc} 255.255.255.0')
    return texte + ". Paste this in Terminal:", f'networksetup -setmanual "{nom}" {ip_pc} 255.255.255.0 ""'


# ------------------------------------------------------------------ assemblage des étapes
def _etape(id_: str, titre: str, etat: str, detail: str, action: str | None = None,
           libelle: str | None = None, commande: str | None = None) -> dict:
    return {"id": id_, "titre": titre, "etat": etat, "detail": detail,
            "action": action, "libelle": libelle, "commande": commande}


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
        detail, commande = aide_reseau(ip_robot, source)
        etapes.append(_etape("reseau", "PC network", "ko", detail, "reseau", "Check again", commande))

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
