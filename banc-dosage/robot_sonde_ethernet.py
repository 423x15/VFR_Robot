"""Diagnostic probe for the Janome robot Ethernet (LAN) link (read-only: sends $B0).

Same protocol as COM1 ($CMD SCMD data SUM CR), carried over a TCP socket instead of the
serial port: we do not yet know whether the robot listens to raw TCP on its LAN port, nor on
which port or with which IP. Nothing is invented on the command side — we reuse `construire_trame`
and `analyser_trame` from banc/janome.py, already validated on the COM1 protocol of the JR2000N manual.

    python robot_sonde_ethernet.py --ip 192.168.250.1                 tries the usual ports
    python robot_sonde_ethernet.py --ip 192.168.250.1 --port 10000    one given port
    python robot_sonde_ethernet.py --discover                        ping-scan of the PC's subnet
    python robot_sonde_ethernet.py --sim                              trial without hardware
"""
from __future__ import annotations

import argparse
import ipaddress
import socket
import subprocess
import sys
import time

from banc.janome import analyser_trame, construire_trame

# TCP ports most often used by the "Ethernet / LAN I/F" options of PLCs
# and industrial robots for a serial protocol carried raw. Nothing confirmed for the
# JR3303N-BC: just a list of candidates to eliminate one by one.
PORTS_CANDIDATS = [10000, 9004, 9999, 5000, 23, 502, 8000, 8080,
                    1003, 10003, 10013, 10034]  # unconfirmed guesses, to be eliminated

TIMEOUT_CONNEXION = 1.0
TIMEOUT_LECTURE = 1.5


def decouvrir_hotes(sous_reseau: str, timeout_ms: int = 300) -> list[str]:
    """Sequential ping-scan of a /24 (or smaller); returns the IPs that answer.

    Read-only, ICMP only. A robot may ignore ping even if it
    listens on TCP: it proves nothing either way, it is only a hint.
    """
    reseau = ipaddress.ip_network(sous_reseau, strict=False)
    trouves = []
    print(f"Ping-scan of {reseau} (ICMP, {timeout_ms} ms timeout)…")
    for ip in reseau.hosts():
        ip_s = str(ip)
        r = subprocess.run(
            ["ping", "-n", "1", "-w", str(timeout_ms), ip_s],
            capture_output=True, text=True,
        )
        if "TTL=" in r.stdout or "ttl=" in r.stdout.lower():
            print(f"  {ip_s} answers ping")
            trouves.append(ip_s)
    if not trouves:
        print("  no host answered ping (normal if the robot ignores it).")
    return trouves


def essayer_port(ip: str, port: int) -> tuple[bool, str]:
    """Opens a TCP socket, sends $B0, reads the reply. Returns (success, message)."""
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
        return False, f"no TCP service on this port ({e})"

    if not recu:
        return False, "connected, but silence after $B0 (TCP probably open for something else)"
    try:
        rep = analyser_trame(recu)
        return True, f"VALID REPLY {rep.cmd}{rep.sous_cmd} {rep.donnees}"
    except Exception:
        return False, f"connected, bytes received but unreadable as a robot frame: {recu!r}"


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
    """Minimal stub for --sim: simulates a robot answering $B0 over TCP."""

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

    p = argparse.ArgumentParser(description="Probe for the Janome robot Ethernet (LAN) link")
    p.add_argument("--ip", help="robot IP address (found on the pendant, Administration > LAN Setting)")
    p.add_argument("--port", type=int, help="specific TCP port to test (otherwise the candidate list is tried)")
    p.add_argument("--discover", metavar="CIDR", nargs="?", const="auto",
                   help="ping-scan of the subnet (e.g. 192.168.250.0/24); without a value, deduced from the PC")
    p.add_argument("--sim", action="store_true", help="trial without hardware (bouchon local)")
    a = p.parse_args()

    if a.discover:
        sous_reseau = a.discover
        if sous_reseau == "auto":
            p.error("--discover needs an explicit CIDR, e.g. --discover 192.168.250.0/24 "
                     "(deducing the robot subnet automatically is unreliable: "
                     "check the PC's real address with ipconfig and give the matching /24)")
        decouvrir_hotes(sous_reseau)
        return 0

    if a.sim:
        print("SIMULATION mode (local stub, no real socket).")
        trame = construire_trame("B", "0")
        with _FauxSocketJanome() as s:
            s.sendall(trame)
            recu = s.recv(256)
        try:
            rep = analyser_trame(recu)
            print(f"  VALID REPLY {rep.cmd}{rep.sous_cmd} {rep.donnees}")
            return 0
        except Exception as e:
            print(f"  simulation failed: {e}")
            return 1

    if not a.ip:
        p.error("give --ip (found on the robot), --discover CIDR, or --sim")

    ports = [a.port] if a.port else PORTS_CANDIDATS
    print(f"Sending $B0 (read robot info) to {a.ip}, port(s) {ports}…")
    trouves = sonder_tcp(a.ip, ports)
    if trouves:
        print(f"\nKeep: port {trouves[0][0]} answers the robot protocol.")
        return 0
    print("\nNo usable reply. Check the real IP / port on the pendant "
          "(Administration > LAN setting), and that the robot is in a mode that allows "
          "external control through this channel (as for COM1).")
    return 1


if __name__ == "__main__":
    sys.exit(main())
