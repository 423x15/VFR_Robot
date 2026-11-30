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

ETAT_ATTENTE_INIT = "00000002"
ETAT_INIT_EN_COURS = "00000003"
ETAT_ARRET_TEMPORAIRE = "00000028"


# ------------------------------------------------------------------ vérifications réseau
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
    if os.name == "nt":
        cmd = ["ping", "-n", str(essais), "-w", str(delai_ms), ip]
    else:
        cmd = ["ping", "-c", str(essais), "-W", str(max(1, delai_ms // 1000)), ip]
    try:
        sortie = subprocess.run(cmd, capture_output=True, text=True, errors="replace",
                                timeout=essais * delai_ms / 1000 + 5).stdout
    except (OSError, subprocess.TimeoutExpired) as exc:
        return {"ok": False, "recus": 0, "envoyes": essais, "detail": f"ping impossible : {exc}"}
    recus = sortie.upper().count("TTL=")
    return {"ok": recus == essais, "partiel": 0 < recus < essais,
            "recus": recus, "envoyes": essais,
            "detail": f"{recus}/{essais} réponses de {ip}"}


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
        etapes.append(_etape("reseau", "Réseau du PC", "ok", "Mode simulation : réseau non vérifié."))
        etapes.append(_etape("ping", "Le robot répond au ping", "ok", "Mode simulation : pas de ping."))
        source = None
    prefixe = ".".join(ip_robot.split(".")[:3]) + "."
    if simulation:
        pass
    elif source and source.startswith(prefixe):
        etapes.append(_etape("reseau", "Réseau du PC", "ok", f"PC en {source}, même réseau que le robot."))
    else:
        etapes.append(_etape(
            "reseau", "Réseau du PC", "ko",
            f"Le PC ne passe pas par le réseau {prefixe}x (adresse utilisée : {source or 'aucune'}). "
            f"Mettre une IP statique 192.168.200.250 / 255.255.255.0 sur la carte Ethernet "
            f"(invite administrateur : netsh interface ip set address name=\"Ethernet\" static "
            f"192.168.200.250 255.255.255.0). Vérifier aussi que le câble est branché au port LAN du robot "
            f"et que le robot est allumé (carte Ethernet « câble débranché » sinon).",
            "reseau", "Revérifier"))

    # 2. ping
    if simulation:
        pass
    elif dernier_ping is None:
        etapes.append(_etape("ping", "Le robot répond au ping", "attente",
                             "Robot allumé, pendant en External Run Mode et Start Channel = Ethernet : "
                             "lancer le test.", "ping", "Lancer le ping"))
    elif dernier_ping["ok"]:
        etapes.append(_etape("ping", "Le robot répond au ping", "ok", dernier_ping["detail"],
                             "ping", "Refaire"))
    else:
        conseil = ("Liaison instable : vérifier le câble et attendre la fin du démarrage du robot. "
                   if dernier_ping.get("partiel") else
                   "Aucune réponse : robot éteint ou en cours de démarrage, câble RJ45, "
                   "External Run Mode et Start Channel = Ethernet au pendant. ")
        etapes.append(_etape("ping", "Le robot répond au ping", "ko",
                             f"{dernier_ping['detail']}. {conseil}", "ping", "Refaire le ping"))

    # 3. connexion
    statut = None
    if service is None:
        etapes.append(_etape("connexion", "Connexion au robot", "attente",
                             "Ouvre la liaison TCP (le robot n'accepte qu'UNE connexion : fermer toute "
                             "console robot_console.py).", "connecter", "Se connecter"))
    else:
        statut = service.statut()
        if "erreur" in statut:
            etapes.append(_etape("connexion", "Connexion au robot", "ko",
                                 f"Liaison ouverte mais le robot ne répond pas : {statut['erreur']}",
                                 "connecter", "Se reconnecter"))
        else:
            etapes.append(_etape("connexion", "Connexion au robot", "ok", f"Connecté à {ip_robot}."))

    # 4. mode du robot
    if statut is None or "erreur" in statut:
        etapes.append(_etape("mode", "Mode External Run + canal Ethernet", "attente",
                             "Disponible une fois connecté."))
    elif statut.get("mode") == "02" and statut.get("canal") == "04":
        etapes.append(_etape("mode", "Mode External Run + canal Ethernet", "ok",
                             "Mode Run (externe), canal de départ Ethernet."))
    else:
        etapes.append(_etape(
            "mode", "Mode External Run + canal Ethernet", "ko",
            f"B1 indique mode {statut.get('mode')} / canal {statut.get('canal')} (attendu 02 / 04). "
            "Au pendant : MODE → External Run Mode, puis Administration → Administration Settings Mode → "
            "Start Channel = Ethernet. Sans ça le robot refuse les départs.",
            "recontrole", "Relire le statut"))

    # 5. armement (R0 exige le robot armé)
    if service is None:
        etapes.append(_etape("arme", "Armer le robot", "attente", "Disponible une fois connecté."))
    elif service.arme:
        etapes.append(_etape("arme", "Armer le robot", "ok", "Mouvements autorisés.",
                             "desarmer", "Désarmer"))
    else:
        etapes.append(_etape("arme", "Armer le robot", "attente",
                             "Autorise les mouvements depuis la webapp. Opérateur présent, zone dégagée, "
                             "main sur l'arrêt d'urgence. L'arrêt d'urgence matériel reste la seule vraie sécurité.",
                             "armer", "Armer"))

    # 6. initialisation mécanique
    code = (statut or {}).get("code_etat")
    exec_ = service.execution() if service is not None else {}
    if statut is None or "erreur" in statut:
        etapes.append(_etape("init", "Initialisation mécanique (R0)", "attente", "Disponible une fois connecté."))
    elif exec_.get("en_cours") and exec_.get("action") == "init":
        etapes.append(_etape("init", "Initialisation mécanique (R0)", "en_cours",
                             "Le robot cherche ses origines, ne pas toucher…"))
    elif code == ETAT_INIT_EN_COURS:
        etapes.append(_etape("init", "Initialisation mécanique (R0)", "en_cours", "Initialisation en cours."))
    elif code == ETAT_ATTENTE_INIT:
        etapes.append(_etape("init", "Initialisation mécanique (R0)", "attente",
                             "Le robot n'est pas initialisé (robot armé à l'étape précédente). ⚠ Il va BOUGER vers ses butées : zone dégagée, "
                             "main sur l'arrêt d'urgence.", "initialiser", "Initialiser le robot"))
    elif code == ETAT_ARRET_TEMPORAIRE:
        etapes.append(_etape("init", "Initialisation mécanique (R0)", "ko",
                             "Robot en arrêt temporaire (après un arrêt). Il va retourner à son point de "
                             "départ en bougeant : zone dégagée.", "annuler", "Ramener au départ"))
    elif exec_.get("erreur"):
        etapes.append(_etape("init", "Initialisation mécanique (R0)", "ko",
                             f"Erreur : {exec_['erreur']}", "initialiser", "Réessayer"))
    else:
        etapes.append(_etape("init", "Initialisation mécanique (R0)", "ok",
                             f"Robot initialisé ({(statut or {}).get('etat_nom', code)})."))

    # 7. doseur
    if doseur_connecte:
        sur = f"sur {port_doseur}" if port_doseur else "en simulation"
        etapes.append(_etape("doseur", "Doseur (EC200 2.0)", "ok", f"Doseur connecté {sur}. Pour changer de port ou passer de la simulation au vrai doseur : choisir le port et reconnecter.",
                             "doseur", "Reconnecter"))
    else:
        etapes.append(_etape("doseur", "Doseur (EC200 2.0)", "attente",
                             "Choisir le port COM de l'adaptateur RS485 (ou simulation pour essayer sans "
                             "doseur). Tout est mis à zéro à la connexion.", "doseur", "Connecter le doseur"))
    return etapes


def tout_pret(etapes: list[dict]) -> bool:
    return all(e["etat"] == "ok" for e in etapes)
