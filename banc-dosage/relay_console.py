"""Test console for the Relay (D): see the inputs / outputs and drive a lamp.

Examples:
    python relay_console.py --list              lists the COM ports
    python relay_console.py --port COM5           real module
    python relay_console.py --sim                 without hardware (simulation)
    python relay_console.py --port COM5 --debug   prints the Modbus frames
"""
from __future__ import annotations

import argparse
import sys
import time

from banc import ModbusError, ModbusRTU, RelayD

LAMPE = 1   # relay channel that drives the lamp (CH1)

AIDE = f"""
Commands (channels numbered 1 to 8):
  state                state of the relays and inputs
  watch                prints every change live (Ctrl+C to stop)
  on N / off N         closes / opens relay N
  toggle N             inverts relay N
  flash N S            closes relay N for S seconds (switch-off handled by the module)
  all off              opens all relays
  lamp on|off          lamp on channel {LAMPE}
  lamp flash S         lamp on for S seconds
  blink N              blinks the lamp N times
  modes                mode of each channel (normal, link, toggle, edge)
  mode N NAME          changes the mode of channel N
  info                 module version
  di N 0|1             [simulation] sets or clears input N
  help / quit
"""


def ligne(nom: str, etats: list[bool]) -> str:
    cases = "  ".join(f"{i}:{'[X]' if e else '[ ]'}" for i, e in enumerate(etats, 1))
    return f"{nom:<9}{cases}"


def afficher_etat(relay: RelayD) -> None:
    print(ligne("Relays", relay.relais()))
    print(ligne("Inputs", relay.entrees()))


def surveiller(relay: RelayD, periode: float = 0.1) -> None:
    print("Watching, Ctrl+C to return to the commands.")
    precedent = None
    try:
        while True:
            etat = (relay.relais(), relay.entrees())
            if etat != precedent:
                print(time.strftime("%H:%M:%S"), "|",
                      ligne("Relays", etat[0]), "|", ligne("Inputs", etat[1]))
                precedent = etat
            time.sleep(periode)
    except KeyboardInterrupt:
        print()


def executer(relay: RelayD, faux, mots: list[str]) -> bool:
    """Runs one command. Returns False to quit."""
    cmd, args = mots[0].lower(), mots[1:]

    if cmd in ("quit", "q", "exit"):
        return False
    if cmd in ("help", "?"):
        print(AIDE)
    elif cmd == "state":
        afficher_etat(relay)
    elif cmd == "watch":
        surveiller(relay)
    elif cmd == "on":
        relay.allumer(int(args[0]))
    elif cmd == "off":
        relay.eteindre(int(args[0]))
    elif cmd == "toggle":
        relay.basculer(int(args[0]))
    elif cmd == "flash":
        relay.flash_on(int(args[0]), float(args[1].replace(",", ".")))
    elif cmd == "all" and args[:1] == ["off"]:
        relay.tout_eteindre()
    elif cmd == "lamp":
        if args[0] == "on":
            relay.allumer(LAMPE)
        elif args[0] == "off":
            relay.eteindre(LAMPE)
        elif args[0] == "flash":
            relay.flash_on(LAMPE, float(args[1].replace(",", ".")))
        else:
            raise ValueError("lamp on | off | flash S")
    elif cmd == "blink":
        for _ in range(int(args[0]) if args else 3):
            relay.allumer(LAMPE)
            time.sleep(0.5)
            relay.eteindre(LAMPE)
            time.sleep(0.5)
    elif cmd == "modes":
        for i, m in enumerate(relay.modes(), 1):
            print(f"  channel {i}: {m}")
    elif cmd == "mode":
        relay.regler_mode(int(args[0]), args[1].lower())
    elif cmd == "info":
        print(f"  Relay (D) address {relay.adresse}, software {relay.version()}")
    elif cmd == "di":
        if faux is None:
            print("  Command reserved for simulation (--sim).")
        else:
            faux.simuler_entree(int(args[0]), args[1] == "1")
    else:
        print("  Unknown command. Type 'help'.")
        return True

    if cmd not in ("state", "watch", "help", "?", "modes", "info"):
        afficher_etat(relay)
    return True


def lister_ports() -> None:
    from serial.tools import list_ports
    ports = list(list_ports.comports())
    if not ports:
        print("No serial port detected. Adapter plugged in? FTDI driver installed?")
    for p in ports:
        print(f"  {p.device:<8} {p.description}")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    p = argparse.ArgumentParser(description="Test console for the Waveshare Relay (D)")
    p.add_argument("--port", help="RS485 serial port, e.g. COM5 or /dev/ttyUSB0")
    p.add_argument("--address", type=int, default=1, help="Modbus address (default 1)")
    p.add_argument("--baudrate", type=int, default=9600, help="baud rate (default 9600)")
    p.add_argument("--sim", action="store_true", help="simulation without hardware")
    p.add_argument("--debug", action="store_true", help="prints the frames sent / received")
    p.add_argument("--list", action="store_true", help="lists the serial ports and quits")
    a = p.parse_args()

    if a.list:
        lister_ports()
        return 0
    if not a.sim and not a.port:
        p.error("give --port COMx, or --sim for simulation (--list to see the ports)")

    faux = None
    if a.sim:
        from banc.simulation import FauxRelayD
        faux = FauxRelayD(adresse=a.address)
        bus = ModbusRTU(ser=faux, baudrate=a.baudrate, verbose=a.debug)
        print("SIMULATION mode: no hardware is driven.")
    else:
        bus = ModbusRTU(a.port, baudrate=a.baudrate, verbose=a.debug)

    relay = RelayD(bus, adresse=a.address)
    try:
        print(f"Connecting to the Relay (D), address {a.address}… {relay.version()}")
        relay.tout_eteindre()                    # safety: everything open at start-up
        print("All relays open.")
        afficher_etat(relay)
        print("Type 'help' for the list of commands.")

        while True:
            try:
                saisie = input("relay> ").strip()
            except EOFError:
                break
            if not saisie:
                continue
            try:
                if not executer(relay, faux, saisie.split()):
                    break
            except (IndexError, ValueError) as e:
                print(f"  Incomplete or invalid command ({e}). Type 'help'.")
            except ModbusError as e:
                print(f"  Communication error: {e}")
    except ModbusError as e:
        print(f"The module is not answering: {e}")
        print("Check: module 24 V supply, A/B (try swapping them), "
              "GND, port number, address and baud rate.")
        return 1
    except KeyboardInterrupt:
        print()
    finally:
        try:
            relay.tout_eteindre()                # safety: everything open on exit
            print("All relays open. Goodbye.")
        except ModbusError:
            print("WARNING: could not confirm that the relays are open.")
        bus.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
