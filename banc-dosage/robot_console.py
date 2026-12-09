"""Interactive console for the Janome JR3303N-BC robot.

    python robot_console.py --lister
    python robot_console.py --port COM3 --debug
    python robot_console.py --ip 192.168.200.180 --debug   (robot on Ethernet, port 10031)
    python robot_console.py --sim

Read commands are always available.
Action commands (servos, program, home, start, goto, jog) require typing
"arm" first.
"""
from __future__ import annotations

import argparse
import sys
import threading
import time

from banc.janome import Janome, JanomeError
from banc.janome_ethernet import JanomeEthernet, PORT_CONTROLE

AIDE = """
Read (always available):
  info              hardware info and software version (B0)
  status            mode, current program, state code (B1)
  position          current position X Y Z R in mm (N0)
  input T N         I/O of type T number N (K1, T: 0=sysIn 3=sysOut…)
  io T              all I/O of type T (K0)
  error sys         last system error (F1)
  error cycle       last cycle error (F2)
  raw CMD           raw command (whitelist: B0 B1 N0 K0 K1 F1 F2)

Actions (require "arm" first):
  arm               allows actions — robot clear, hand on the e-stop!
  servos            R0: mechanical initialisation (origin search)
  program N         R1: select program N
  home              R2: return to the reference work position
  start             R3: start the current program
  goto X Y Z        M1: PTP move to X Y Z in mm (r=0)
  goto X Y Z R      M1: same with rotation R in degrees
  jog X+ [lvl] [s]  JOG (Ethernet only): axis X/Y/Z and direction +/-, level 0 low (default) to 2 high,
                    duration in seconds (default 1, max 3). M4, M5 every 100 ms, M6

Always available:
  stop              R4: temporary stop
  help / quit
"""

TYPES_ES = {
    "0": "sysIn", "1": "genIn", "2": "handIn",
    "3": "sysOut", "4": "genOut", "5": "handOut",
}


def afficher_statut(s: dict) -> None:
    print(f"  Mode          : {s.get('mode_nom', '?')} ({s.get('mode', '?')})")
    print(f"  Start channel: {s.get('canal_nom', '?')} ({s.get('canal', '?')})")
    print(f"  Program       : {s.get('programme', '?')}")
    print(f"  State         : {s.get('etat_nom', '?')} ({s.get('code_etat', '?')})")
    if "raw" in s:
        print(f"  Raw B1        : {s['raw']}")


def afficher_position(p: dict) -> None:
    if "x_mm" in p:
        print(f"  X={p['x_mm']:9.4f} mm  Y={p['y_mm']:9.4f} mm  "
              f"Z={p['z_mm']:9.4f} mm  R={p['r_deg']:9.4f}°")
    else:
        print(f"  Raw: {p.get('raw', '?')}")


def executer(robot: Janome, mots: list[str]) -> bool:
    cmd, args = mots[0].lower(), mots[1:]

    if cmd in ("quit", "q", "exit"):
        return False
    if cmd in ("help", "?"):
        print(AIDE)

    elif cmd == "info":
        r = robot.info()
        print(f"  Robot info (B0) : {r.get('raw', '?')}")

    elif cmd == "status":
        afficher_statut(robot.statut())

    elif cmd == "position":
        afficher_position(robot.position())

    elif cmd == "input":
        if len(args) < 2:
            raise ValueError("usage: input TYPE NUMBER")
        t, n = int(args[0]), int(args[1])
        etat = robot.lire_entree(t, n)
        print(f"  K1 type={t} num={n} → {'ON' if etat else 'OFF'}")

    elif cmd == "io":
        if not args:
            raise ValueError("usage: io TYPE  (0=sysIn, 3=sysOut…)")
        t = int(args[0])
        nom = TYPES_ES.get(args[0], str(t))
        print(f"  K0 type={t} ({nom}) → {robot.lire_es(t)}")

    elif cmd == "error":
        if not args:
            raise ValueError("usage: error sys   or   error cycle")
        if args[0] == "sys":
            print(f"  F1 system error  : {robot.lire_erreur_systeme()}")
        elif args[0] == "cycle":
            print(f"  F2 cycle error   : {robot.lire_erreur_cycle()}")
        else:
            raise ValueError("usage: error sys  or  error cycle")

    elif cmd == "raw":
        if not args:
            raise ValueError("usage: raw CMD  (e.g. raw B0)")
        print(f"  → {robot.brut(args[0])}")

    elif cmd == "arm":
        print("  *** ARMING ***")
        print("  Robot clear? Area free? Hand on the emergency stop?")
        rep = input("  Confirm (yes / no): ").strip().lower()
        if rep in ("yes", "y"):
            robot.mouvements_autorises = True
            print("  Movements allowed.")
        else:
            print("  Arming cancelled.")

    elif cmd == "servos":
        print("  R0: mechanical initialisation in progress…")
        robot.servos_on()
        print("  Initialisation done.")
        afficher_statut(robot.statut())

    elif cmd == "program":
        if not args:
            raise ValueError("usage: program N")
        n = int(args[0])
        robot.changer_programme(n)
        print(f"  Program {n} selected.")
        afficher_statut(robot.statut())

    elif cmd == "home":
        print("  R2: returning home…")
        robot.retour_home()
        print("  Home reached.")
        afficher_position(robot.position())

    elif cmd == "start":
        s = robot.statut()
        print(f"  Starting program {s.get('programme', '?')}…")
        if hasattr(robot, "_action_en_cours"):
            # Ethernet: R3 runs in a thread, "stop" (R4) stays usable meanwhile.
            def _lancer() -> None:
                try:
                    robot.demarrer()
                    fin = " (interrupted by R4)" if robot.derniere_action_interrompue else ""
                    print()
                    print(f"  Program finished{fin}.  R4: {robot.reponses_r4 or 'no reply'}")
                except JanomeError as e:
                    print()
                    print(f"  Robot error during the program: {e}")
            threading.Thread(target=_lancer, daemon=True).start()
            print("  Program started. Type 'stop' for R4; other commands wait until it ends.")
        else:
            robot.demarrer()
            print("  Program finished.")
            afficher_statut(robot.statut())

    elif cmd == "stop":
        robot.arret_temporaire()
        print("  Temporary stop sent.")
        if not getattr(robot, "_action_en_cours", False):
            afficher_statut(robot.statut())

    elif cmd == "goto":
        if len(args) < 3:
            raise ValueError("usage: goto X Y Z [R]")
        x, y, z = float(args[0]), float(args[1]), float(args[2])
        r = float(args[3]) if len(args) >= 4 else 0.0
        print(f"  M1: moving to X={x} Y={y} Z={z} R={r}…")
        robot.aller_a(x, y, z, r)
        print("  Position reached.")
        afficher_position(robot.position())

    elif cmd == "jog":
        if not hasattr(robot, "jog_demarrer"):
            raise ValueError("JOG: Ethernet only (--ip or --sim-eth)")
        axe, sens = args[0][0].upper(), {"+": 1, "-": -1}[args[0][1]]
        niveau = int(args[1]) if len(args) >= 2 else 0
        duree = min(float(args[2]) if len(args) >= 3 else 1.0, 3.0)
        afficher_position(robot.position())
        print(f"  M4: JOG {axe}{'+' if sens > 0 else '-'} level {niveau} for {duree} s…")
        robot.jog_demarrer(axe, sens, niveau)
        try:
            fin = time.monotonic() + duree
            while time.monotonic() < fin:
                robot.jog_entretenir()
                time.sleep(0.1)
        finally:
            confirme = robot.jog_arreter()
            print(f"  M6 sent ({'confirmed' if confirme else 'FFFF reply: no active JOG'}).")
        afficher_position(robot.position())

    else:
        print("  Unknown command. Type 'help'.")
    return True


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    p = argparse.ArgumentParser(description="Janome JR3303N-BC robot console")
    p.add_argument("--port", help="RS232 serial port, e.g. COM3 or /dev/ttyUSB1")
    p.add_argument("--baudrate", type=int, default=9600)
    p.add_argument("--rtscts", action="store_true",
                   help="enable RTS/CTS flow control (try if there is no reply)")
    p.add_argument("--ip", help="robot IP on Ethernet (Start Channel must be set "
                                "to Ethernet, External Run mode)")
    p.add_argument("--port-tcp", type=int, default=PORT_CONTROLE,
                   help=f"TCP control port (default {PORT_CONTROLE}; never 10030, "
                        "reserved for the official Janome software)")
    p.add_argument("--sim", action="store_true", help="simulation without hardware (COM1 link)")
    p.add_argument("--sim-eth", action="store_true", help="simulation without hardware (Ethernet link, with JOG)")
    p.add_argument("--debug", action="store_true", help="print the frames")
    p.add_argument("--lister", action="store_true", help="list the available serial ports")
    a = p.parse_args()

    if a.lister:
        from serial.tools import list_ports
        for port in list_ports.comports():
            print(f"  {port.device:<12} {port.description}")
        return 0

    if not a.sim and not a.sim_eth and not a.port and not a.ip:
        p.error("give --port (COM1), --ip (Ethernet), or --sim for simulation")

    if a.sim:
        from banc.simulation import FauxJanome
        robot = Janome(ser=FauxJanome(), verbose=a.debug)
        print("SIMULATION mode.")
    elif a.sim_eth:
        from banc.simulation import FauxJanomeEthernet
        robot = JanomeEthernet(sock=FauxJanomeEthernet(), verbose=a.debug)
        print("SIMULATION mode (Ethernet).")
    elif a.ip:
        robot = JanomeEthernet(ip=a.ip, port=a.port_tcp, verbose=a.debug)
        print(f"Connected over Ethernet to {a.ip}:{a.port_tcp}.")
    else:
        robot = Janome(port=a.port, vitesse=a.baudrate,
                       rtscts=a.rtscts, verbose=a.debug)

    try:
        print("Read-only until you type 'arm'.")
        print("Type 'help' for the list of commands.\n")

        while True:
            try:
                saisie = input("robot> ").strip()
            except EOFError:
                break
            if not saisie:
                continue
            try:
                if not executer(robot, saisie.split()):
                    break
            except (IndexError, ValueError) as e:
                print(f"  Invalid parameter: {e}")
            except JanomeError as e:
                print(f"  Robot error: {e}")

    except JanomeError as e:
        print(f"Robot is not answering: {e}")
        return 1
    except KeyboardInterrupt:
        print()
    finally:
        try:
            if robot.mouvements_autorises:
                robot.arret_temporaire()
                print("Temporary stop sent. Goodbye.")
        except JanomeError:
            print("WARNING: could not send the temporary stop.")
        robot.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
