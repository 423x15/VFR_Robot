"""Cherche l'adresse IP du robot sur le câble Ethernet (Windows, à lancer en ADMINISTRATEUR).

Pour chaque plage courante, met la carte Ethernet du PC en IP fixe (.250), puis envoie
quelques ping. S'arrête à la première réponse et LAISSE la carte dans cette plage.
Si rien n'est trouvé, la carte est remise en automatique (DHCP).

    python trouver_robot.py                    (invite de commandes lancée en administrateur)
    python trouver_robot.py --interface "Ethernet 2"
    python trouver_robot.py --essai            affiche les commandes sans rien modifier
Le Wi-Fi (192.168.1.x) n'est jamais touché ni testé.
"""
from __future__ import annotations

import argparse
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

PLAGES = ["192.168.0", "192.168.2", "192.168.3", "192.168.10", "192.168.100", "10.0.0", "10.0.1",
          "172.16.0", "192.168.127", "192.168.250"]
HOTES = [1, 2, 3, 4, 5, 10, 11, 12, 20, 50, 51, 100, 101, 110, 150, 200, 201]
MON_HOTE = 250


def est_admin() -> bool:
    try:
        import ctypes
        return bool(ctypes.windll.shell32.IsUserAnAdmin())
    except Exception:
        return False


def netsh(args: list[str], essai: bool) -> None:
    cmd = ["netsh", "interface", "ip", "set", "address", *args]
    print("   $", " ".join(cmd))
    if not essai:
        subprocess.run(cmd, capture_output=True, text=True, check=False)


def pinger(ip: str) -> bool:
    r = subprocess.run(["ping", "-n", "1", "-w", "700", ip], capture_output=True, text=True, check=False)
    return "TTL=" in r.stdout.upper()          # évite les faux positifs « hôte inaccessible »


def main() -> int:
    p = argparse.ArgumentParser(description="Recherche de l'IP du robot sur l'Ethernet")
    p.add_argument("--interface", default="Ethernet", help='nom de la carte (défaut « Ethernet »)')
    p.add_argument("--plages", default="", help="plages à tester, ex. 192.168.0,10.1.1")
    p.add_argument("--essai", action="store_true", help="n'exécute rien, affiche seulement")
    a = p.parse_args()

    if not a.essai and not est_admin():
        print("Ce script doit être lancé depuis une invite de commandes « en tant qu'administrateur ».")
        return 2
    plages = [x.strip() for x in a.plages.split(",") if x.strip()] or PLAGES
    trouve = None
    try:
        for plage in plages:
            if plage.startswith("192.168.1."):
                continue                          # réseau du Wi-Fi : on l'évite
            print(f"Plage {plage}.x : PC en {plage}.{MON_HOTE}")
            netsh([f"name={a.interface}", "static", f"{plage}.{MON_HOTE}", "255.255.255.0"], a.essai)
            if a.essai:
                continue
            time.sleep(4)
            ips = [f"{plage}.{h}" for h in HOTES]
            with ThreadPoolExecutor(8) as ex:
                reponses = [ip for ip, ok in zip(ips, ex.map(pinger, ips)) if ok]
            if reponses:
                trouve = (plage, reponses)
                break
    finally:
        if trouve is None and not a.essai:
            print("Rien trouvé : carte remise en automatique (DHCP).")
            netsh([f"name={a.interface}", "dhcp"], False)

    if trouve:
        plage, ips = trouve
        print(f"\nRÉPONSE de : {', '.join(ips)}  (réseau {plage}.x)")
        print(f"Le PC reste en {plage}.{MON_HOTE}. Testez ensuite :")
        print(f"   python robot_sonde_ethernet.py --ip {ips[0]}")
        print(f"Pour revenir à l'automatique : netsh interface ip set address name=\"{a.interface}\" dhcp")
        return 0
    if not a.essai:
        print("Aucune réponse. Câble sur le bon port LAN du robot ? Voyant RJ45 allumé ? "
              "L'IP du robot est peut-être dans une autre plage : lisez-la dans ses réglages.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
