"""Sonde de diagnostic de la liaison Ethernet (LAN) du robot Janome (lecture seule : envoie $B0).

Même protocole que le COM1 ($CMD SCMD donnees SUM CR), transporté sur un socket TCP au lieu
du port série : on ne sait pas encore si le robot écoute du TCP brut sur son port LAN, ni sur
quel port ni avec quelle IP. Rien côté commande n'est inventé — on réutilise `construire_trame`
et `analyser_trame` de banc/janome.py, déjà validés sur le protocole COM1 du manuel JR2000N.

    python robot_sonde_ethernet.py --ip 192.168.250.1                 essaie les ports courants
    python robot_sonde_ethernet.py --ip 192.168.250.1 --port 10000    un port précis
    python robot_sonde_ethernet.py --decouvrir                        ping-scan du sous-réseau du PC
    python robot_sonde_ethernet.py --sim                              essai sans matériel
"""
from __future__ import annotations

import argparse
import ipaddress
import socket
import subprocess
import sys
import time

from banc.janome import analyser_trame, construire_trame

# Ports TCP les plus souvent utilisés par les options "Ethernet / LAN I/F" des automates
# et robots industriels pour un protocole série transporté brut. Rien de confirmé pour le
# JR3303N-BC : simple liste de candidats à éliminer un par un.
PORTS_CANDIDATS = [10000, 9004, 9999, 5000, 23, 502, 8000, 8080,
                    1003, 10003, 10013, 10034]  # hypothèses non confirmées, à éliminer

TIMEOUT_CONNEXION = 1.0
TIMEOUT_LECTURE = 1.5


def decouvrir_hotes(sous_reseau: str, timeout_ms: int = 300) -> list[str]:
    """Ping-scan séquentiel d'un /24 (ou plus petit) ; renvoie les IP qui répondent.

    Lecture seule, ICMP uniquement. Un robot peut ne pas répondre au ping même s'il
    écoute en TCP : ça ne prouve rien dans un sens comme dans l'autre, c'est juste une aide.
    """
    reseau = ipaddress.ip_network(sous_reseau, strict=False)
    trouves = []
    print(f"Ping-scan de {reseau} (ICMP, {timeout_ms} ms de délai)…")
    for ip in reseau.hosts():
        ip_s = str(ip)
        r = subprocess.run(
            ["ping", "-n", "1", "-w", str(timeout_ms), ip_s],
            capture_output=True, text=True,
        )
        if "TTL=" in r.stdout or "ttl=" in r.stdout.lower():
            print(f"  {ip_s} répond au ping")
            trouves.append(ip_s)
    if not trouves:
        print("  aucun hôte n'a répondu au ping (normal si le robot l'ignore).")
    return trouves


def essayer_port(ip: str, port: int) -> tuple[bool, str]:
    """Ouvre un socket TCP, envoie $B0, lit la réponse. Renvoie (succès, message)."""
    trame = construire_trame("B", "0")
    try:
        with socket.create_connection((ip, port), timeout=TIMEOUT_CONNEXION) as s:
            s.settimeout(TIMEOUT_LECTURE)
            s.sendall(trame)
            try:
                recu = s.recv(256)
            except socket.timeout:
                recu = b""
    except (ConnectionRefusedError, OSError) as e:
        return False, f"pas de service TCP sur ce port ({e})"

    if not recu:
        return False, "connecté, mais silence après $B0 (TCP ouvert sans doute pour autre chose)"
    try:
        rep = analyser_trame(recu)
        return True, f"RÉPONSE VALIDE {rep.cmd}{rep.sous_cmd} {rep.donnees}"
    except Exception:
        return False, f"connecté, octets reçus mais illisibles comme trame robot : {recu!r}"


def sonder_tcp(ip: str, ports: list[int]) -> list[tuple[int, str]]:
    trouves = []
    for port in ports:
        etiquette = f"{ip}:{port}"
        ok, msg = essayer_port(ip, port)
        print(f"  {etiquette:<24} {msg}")
        if ok:
            trouves.append((port, msg))
    return trouves


class _FauxSocketJanome:
    """Bouchon minimal pour --sim : simule un robot qui répond $B0 en TCP."""

    def __init__(self):
        from banc.simulation import FauxJanome
        self._faux = FauxJanome()

    def __enter__(self):
        return self

    def __exit__(self, *a):
        self._faux.close()

    def settimeout(self, _):
        pass

    def sendall(self, data: bytes) -> None:
        self._faux.write(data)

    def recv(self, n: int) -> bytes:
        self._faux.timeout = TIMEOUT_LECTURE
        buf = bytearray()
        while True:
            b = self._faux.read(1)
            if not b:
                break
            buf.extend(b)
            if b == b"\r":
                break
        return bytes(buf)


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    p = argparse.ArgumentParser(description="Sonde de la liaison Ethernet (LAN) du robot Janome")
    p.add_argument("--ip", help="adresse IP du robot (trouvée sur le pendant, Administration > LAN Setting)")
    p.add_argument("--port", type=int, help="port TCP précis à tester (sinon on essaie la liste de candidats)")
    p.add_argument("--decouvrir", metavar="CIDR", nargs="?", const="auto",
                   help="ping-scan du sous-réseau (ex. 192.168.250.0/24) ; sans valeur, déduit du PC")
    p.add_argument("--sim", action="store_true", help="essai sans matériel (bouchon local)")
    a = p.parse_args()

    if a.decouvrir:
        sous_reseau = a.decouvrir
        if sous_reseau == "auto":
            p.error("--decouvrir a besoin d'un CIDR explicite, ex. --decouvrir 192.168.250.0/24 "
                     "(déduire automatiquement le sous-réseau du robot n'est pas fiable : "
                     "vérifiez l'adresse réelle du PC avec ipconfig et donnez le /24 correspondant)")
        decouvrir_hotes(sous_reseau)
        return 0

    if a.sim:
        print("Mode SIMULATION (bouchon local, pas de vrai socket).")
        trame = construire_trame("B", "0")
        with _FauxSocketJanome() as s:
            s.sendall(trame)
            recu = s.recv(256)
        try:
            rep = analyser_trame(recu)
            print(f"  RÉPONSE VALIDE {rep.cmd}{rep.sous_cmd} {rep.donnees}")
            return 0
        except Exception as e:
            print(f"  échec simulation : {e}")
            return 1

    if not a.ip:
        p.error("indiquez --ip (trouvée sur le robot), --decouvrir CIDR, ou --sim")

    ports = [a.port] if a.port else PORTS_CANDIDATS
    print(f"Envoi de $B0 (lecture des infos robot) sur {a.ip}, port(s) {ports}…")
    trouves = sonder_tcp(a.ip, ports)
    if trouves:
        print(f"\nÀ retenir : port {trouves[0][0]} répond au protocole robot.")
        return 0
    print("\nAucune réponse exploitable. Vérifiez l'IP/port réels sur le pendant "
          "(Administration > réglage LAN), et que le robot est bien en mode qui autorise "
          "le contrôle externe par ce canal (comme pour COM1).")
    return 1


if __name__ == "__main__":
    sys.exit(main())
