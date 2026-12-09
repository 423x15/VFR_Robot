"""Finds the robot's IP address on the Ethernet cable (Windows, run as ADMINISTRATOR).

For each common range, sets the PC's Ethernet adapter to a fixed IP (.250), then sends
a few pings. Stops at the first reply and LEAVES the adapter in that range.
If nothing is found, the adapter is put back to automatic (DHCP).

    python trouver_robot.py                    (command prompt run as administrator)
    python trouver_robot.py --interface "Ethernet 2"
    python trouver_robot.py --dry-run          prints the commands without changing anything
Wi-Fi (192.168.1.x) is never touched or tested.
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


def netsh(args: list[str], dry_run: bool) -> None:
    cmd = ["netsh", "interface", "ip", "set", "address", *args]
    print("   $", " ".join(cmd))
    if not dry_run:
        subprocess.run(cmd, capture_output=True, text=True, check=False)


def pinger(ip: str) -> bool:
    r = subprocess.run(["ping", "-n", "1", "-w", "700", ip], capture_output=True, text=True, check=False)
    return "TTL=" in r.stdout.upper()          # avoids “host unreachable” false positives


def main() -> int:
    p = argparse.ArgumentParser(description="Search for the robot IP on the Ethernet")
    p.add_argument("--interface", default="Ethernet", help='adapter name (default "Ethernet")')
    p.add_argument("--plages", default="", help="ranges to test, e.g. 192.168.0,10.1.1")
    p.add_argument("--dry-run", action="store_true", help="runs nothing, only prints")
    a = p.parse_args()

    if not a.dry_run and not est_admin():
        print("This script must be run from a command prompt 'as administrator'.")
        return 2
    plages = [x.strip() for x in a.plages.split(",") if x.strip()] or PLAGES
    trouve = None
    try:
        for plage in plages:
            if plage.startswith("192.168.1."):
                continue                          # Wi-Fi network: avoided
            print(f"Range {plage}.x: PC at {plage}.{MON_HOTE}")
            netsh([f"name={a.interface}", "static", f"{plage}.{MON_HOTE}", "255.255.255.0"], a.dry_run)
            if a.dry_run:
                continue
            time.sleep(4)
            ips = [f"{plage}.{h}" for h in HOTES]
            with ThreadPoolExecutor(8) as ex:
                reponses = [ip for ip, ok in zip(ips, ex.map(pinger, ips)) if ok]
            if reponses:
                trouve = (plage, reponses)
                break
    finally:
        if trouve is None and not a.dry_run:
            print("Nothing found: adapter put back to automatic (DHCP).")
            netsh([f"name={a.interface}", "dhcp"], False)

    if trouve:
        plage, ips = trouve
        print(f"\nREPLY from: {', '.join(ips)}  (network {plage}.x)")
        print(f"The PC stays at {plage}.{MON_HOTE}. Then test:")
        print(f"   python robot_sonde_ethernet.py --ip {ips[0]}")
        print(f"To go back to automatic: netsh interface ip set address name=\"{a.interface}\" dhcp")
        return 0
    if not a.dry_run:
        print("No reply. Cable on the robot's right LAN port? RJ45 light on? "
              "The robot IP may be in another range: read it in its settings.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
