"""Dispensing console: motor speed + dispense/suck-back cycle + fault detection.

    python dosage_console.py --port /dev/cu.usbmodem5C682229601
    python dosage_console.py --sim
"""
from __future__ import annotations

import argparse
import collections
import sys
import termios
import threading
import time
import tty

from banc import AoB, ModbusError, ModbusRTU, RelayD

CH_DOSAGE = 1
CH_RETRAIT = 2
DI_DEFAUT = 2       # DI2, pink wire, blinks every 0.5 s on a fault
AO_DEBIT = 5        # AO5, green wire, 0-10 V setpoint
PAUSE_RETRAIT_S = 0.070  # 70 ms, safe for every eco-PEN model

PAS_VITESSE = 0.5   # arrow-key step in live mode (V)

AIDE = f"""
Commands:
  speed V            flow setpoint V volts (0.0 to 10.0) on AO{AO_DEBIT}
  dose S             dispense for S seconds (relay CH{CH_DOSAGE}, switch-off handled by the module)
  suck S             suck-back for S seconds (relay CH{CH_RETRAIT}, after a {int(PAUSE_RETRAIT_S*1000)} ms pause)
  cycle S_dose S_ret dispense then suck-back in sequence (S_ret < S_dose required)
  live [S_dose S_ret] keyboard mode: ↑↓ speed | s dose | d stop | r suck-back | q quit
  state              state of the relays, inputs and AO{AO_DEBIT} setpoint
  watch              prints every change live (Ctrl+C to return)
  help / quit
"""


class SurveilleurDefaut:
    """Reads DI2 every 150 ms; 3 state changes within 1.5 s = fault."""

    def __init__(self, relay: RelayD, callback):
        self._relay = relay
        self._callback = callback
        self._actif = False
        self._defaut_declenche = False
        self._thread: threading.Thread | None = None

    def demarrer(self):
        self._actif = True
        self._thread = threading.Thread(target=self._boucle, daemon=True)
        self._thread.start()

    def arreter(self):
        self._actif = False

    def _boucle(self):
        historique: collections.deque[float] = collections.deque()
        precedent: bool | None = None
        while self._actif:
            try:
                val = self._relay.entrees()[DI_DEFAUT - 1]
                maintenant = time.monotonic()
                if precedent is not None and val != precedent:
                    historique.append(maintenant)
                precedent = val
                while historique and maintenant - historique[0] > 1.5:
                    historique.popleft()
                if len(historique) >= 3 and not self._defaut_declenche:
                    self._defaut_declenche = True
                    self._callback()
                    return
            except ModbusError:
                pass
            time.sleep(0.15)


def afficher_etat(relay: RelayD, ao: AoB) -> None:
    def ligne(nom, etats):
        cases = "  ".join(f"{i}:{'[X]' if e else '[ ]'}" for i, e in enumerate(etats, 1))
        return f"{nom:<9}{cases}"
    print(ligne("Relays", relay.relais()))
    print(ligne("Inputs", relay.entrees()))
    try:
        v = ao.lire(AO_DEBIT)
        print(f"AO{AO_DEBIT}       {v:.3f} V")
    except ModbusError as e:
        print(f"AO{AO_DEBIT}       error: {e}")


def surveiller(relay: RelayD, ao: AoB, periode: float = 0.1) -> None:
    print("Watching, Ctrl+C to return to the commands.")
    precedent = None
    try:
        while True:
            etat = (relay.relais(), relay.entrees())
            if etat != precedent:
                print(time.strftime("%H:%M:%S"), end=" | ")
                afficher_etat(relay, ao)
                precedent = etat
            time.sleep(periode)
    except KeyboardInterrupt:
        print()


def mode_live(relay: RelayD, ao: AoB,
              duree_dose: float = 2.0, duree_ret: float = 0.3) -> None:
    """Full-screen keyboard mode. Quit with q or Ctrl+C."""
    vitesse = ao.lire(AO_DEBIT)

    def barre():
        relais = relay.relais()
        if relais[CH_DOSAGE - 1]:
            etat = "DISPENSE"
        elif relais[CH_RETRAIT - 1]:
            etat = "SUCK-BCK"
        else:
            etat = "stopped "
        print(
            f"\r  {vitesse:4.1f} V  [{etat}]  "
            f"↑↓={PAS_VITESSE}V  s=dose({duree_dose}s)  "
            f"r=suck({duree_ret}s)  d=stop  q=quit   ",
            end="", flush=True,
        )

    fd = sys.stdin.fileno()
    old_attrs = termios.tcgetattr(fd)
    print("Keyboard mode active.")
    barre()
    try:
        tty.setraw(fd)
        while True:
            c = sys.stdin.read(1)
            if c == "\x1b":                 # escape sequence → arrow key
                c2 = sys.stdin.read(1)
                if c2 == "[":
                    c3 = sys.stdin.read(1)
                    if c3 == "A":           # up arrow
                        vitesse = min(10.0, round(vitesse + PAS_VITESSE, 1))
                        ao.ecrire(AO_DEBIT, vitesse)
                    elif c3 == "B":         # down arrow
                        vitesse = max(0.0, round(vitesse - PAS_VITESSE, 1))
                        ao.ecrire(AO_DEBIT, vitesse)
            elif c in ("s", "S"):
                relay.flash_on(CH_DOSAGE, duree_dose)
            elif c in ("r", "R"):
                time.sleep(PAUSE_RETRAIT_S)
                relay.flash_on(CH_RETRAIT, duree_ret)
            elif c in ("d", "D"):
                relay.tout_eteindre()
                ao.ecrire(AO_DEBIT, 0.0)
                vitesse = 0.0
            elif c in ("q", "Q", "\x03"):   # q ou Ctrl+C
                break
            barre()
    except ModbusError as e:
        termios.tcsetattr(fd, termios.TCSADRAIN, old_attrs)
        print(f"\n  Communication error: {e}")
        return
    finally:
        termios.tcsetattr(fd, termios.TCSADRAIN, old_attrs)
    print()


def executer(relay: RelayD, ao: AoB, faux, mots: list[str]) -> bool:
    cmd, args = mots[0].lower(), mots[1:]

    if cmd in ("quit", "q", "exit"):
        return False
    if cmd in ("help", "?"):
        print(AIDE)
    elif cmd == "state":
        afficher_etat(relay, ao)
    elif cmd == "watch":
        surveiller(relay, ao)
    elif cmd == "live":
        duree_dose = float(args[0].replace(",", ".")) if len(args) >= 1 else 2.0
        duree_ret = float(args[1].replace(",", ".")) if len(args) >= 2 else 0.3
        if duree_ret >= duree_dose:
            raise ValueError("suck-back must be shorter than the dose")
        mode_live(relay, ao, duree_dose, duree_ret)
    elif cmd == "speed":
        v = float(args[0].replace(",", "."))
        ao.ecrire(AO_DEBIT, v)
        print(f"  AO{AO_DEBIT} → {v:.3f} V")
        afficher_etat(relay, ao)
    elif cmd == "dose":
        duree = float(args[0].replace(",", "."))
        relay.flash_on(CH_DOSAGE, duree)
        print(f"  Dispensing for {duree} s started (switch-off handled by the module).")
        afficher_etat(relay, ao)
    elif cmd == "suck":
        duree = float(args[0].replace(",", "."))
        relay.flash_on(CH_RETRAIT, duree)
        print(f"  Suck-back for {duree} s started.")
        afficher_etat(relay, ao)
    elif cmd == "cycle":
        duree_dose = float(args[0].replace(",", "."))
        duree_ret = float(args[1].replace(",", "."))
        if duree_ret >= duree_dose:
            raise ValueError("suck-back must be shorter than the dose (risk of running dry)")
        relay.flash_on(CH_DOSAGE, duree_dose)
        print(f"  Dispensing for {duree_dose} s… waiting for the end + pause of {int(PAUSE_RETRAIT_S*1000)} ms.")
        time.sleep(duree_dose + PAUSE_RETRAIT_S)
        relay.flash_on(CH_RETRAIT, duree_ret)
        print(f"  Suck-back for {duree_ret} s started.")
        afficher_etat(relay, ao)
    else:
        print("  Unknown command. Type 'help'.")
    return True


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    p = argparse.ArgumentParser(description="plug'n'dose dispensing console")
    p.add_argument("--port", help="RS485 serial port, e.g. /dev/ttyUSB0")
    p.add_argument("--address-relay", type=int, default=1)
    p.add_argument("--address-ao", type=int, default=2)
    p.add_argument("--baudrate", type=int, default=9600)
    p.add_argument("--sim", action="store_true")
    p.add_argument("--debug", action="store_true")
    p.add_argument("--list", action="store_true")
    p.add_argument("--fault", action="store_true",
                   help="enable fault monitoring on DI2 (pink wire connected)")
    a = p.parse_args()

    if a.list:
        from serial.tools import list_ports
        for port in list_ports.comports():
            print(f"  {port.device:<8} {port.description}")
        return 0

    if not a.sim and not a.port:
        p.error("give --port, or --sim for simulation")

    faux_relay = faux_ao = None
    if a.sim:
        from banc.simulation import FauxAoB, FauxRelayD
        faux_relay = FauxRelayD(adresse=a.address_relay)
        faux_ao = FauxAoB(adresse=a.address_ao)
        bus_relay = ModbusRTU(ser=faux_relay, verbose=a.debug)
        bus_ao = ModbusRTU(ser=faux_ao, verbose=a.debug)
        print("SIMULATION mode.")
    else:
        bus_relay = bus_ao = ModbusRTU(a.port, baudrate=a.baudrate, verbose=a.debug)

    relay = RelayD(bus_relay, adresse=a.address_relay)
    ao = AoB(bus_ao, adresse=a.address_ao)

    defaut_detecte = threading.Event()

    def on_defaut():
        defaut_detecte.set()
        print("\n*** plug'n'dose FAULT detected on DI2 — immediate stop ***")
        try:
            relay.tout_eteindre()
            ao.ecrire(AO_DEBIT, 0.0)
        except ModbusError:
            pass

    surveilleur = SurveilleurDefaut(relay, on_defaut)

    try:
        print(f"Relay : {relay.version()}   AO : {ao.version()}")
        relay.tout_eteindre()
        ao.ecrire(AO_DEBIT, 0.0)
        print("Safety: relays open, AO5 = 0 V.")
        afficher_etat(relay, ao)
        if a.fault:
            surveilleur.demarrer()
            print("DI2 fault monitoring active.")
        else:
            print("(Fault monitoring disabled — add --fault once the pink wire is connected.)")
        print("Type 'help' for the list of commands.")

        while not defaut_detecte.is_set():
            try:
                saisie = input("dosage> ").strip()
            except EOFError:
                break
            if not saisie:
                continue
            try:
                if not executer(relay, ao, faux_relay, saisie.split()):
                    break
            except (IndexError, ValueError) as e:
                print(f"  Incomplete or invalid command ({e}). Type 'help'.")
            except ModbusError as e:
                print(f"  Communication error: {e}")

    except ModbusError as e:
        print(f"The module is not answering: {e}")
        return 1
    except KeyboardInterrupt:
        print()
    finally:
        surveilleur.arreter()
        try:
            relay.tout_eteindre()
            ao.ecrire(AO_DEBIT, 0.0)
            print("Safety: relays open, AO5 = 0 V. Goodbye.")
        except ModbusError:
            print("WARNING: could not confirm the safe state.")
        if a.sim:
            bus_relay.close()
            bus_ao.close()
        else:
            bus_relay.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
