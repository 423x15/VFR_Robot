"""Diagnostic probe for the Janome robot COM1 link (read-only: only sends $B0).

    python robot_sonde.py --port COM3 --loop   1) adapter-only test (TX wired to RX)
    python robot_sonde.py --port COM3            2) robot connected: tests baud rates x flow control
    python robot_sonde.py --port COM3 --wide     same + formats 7E1, 8E1, 8O1, 2 stop bits
    python robot_sonde.py --sim                  trial without hardware
"""
from __future__ import annotations

import argparse
import sys
import time

from banc.janome import analyser_trame, construire_trame

VITESSES = [9600, 19200, 38400, 57600, 115200]
FORMATS_COURANT = [(8, "N", 1)]
FORMATS_LARGE = [(8, "N", 1), (8, "E", 1), (8, "O", 1), (7, "E", 1), (7, "O", 1), (8, "N", 2), (7, "N", 1)]


def ouvrir_reel(port, vitesse, fmt, rtscts):
    import serial
    return serial.Serial(port, vitesse, bytesize=fmt[0], parity=fmt[1], stopbits=fmt[2],
                         timeout=0.6, rtscts=rtscts)


def sonder(ouvrir, vitesses, formats, attente=0.6):
    """Returns the list of combinations that produced something."""
    trame = construire_trame("B", "0")
    trouves = []
    for fmt in formats:
        for v in vitesses:
            for flux in (False, True):
                etiquette = f"{v} baud {fmt[0]}{fmt[1]}{fmt[2]}  {'RTS/CTS' if flux else 'no flow ctl'}"
                try:
                    ser = ouvrir(v, fmt, flux)
                except Exception as e:                      # port busy, not found…
                    print(f"  {etiquette:<42} port unusable: {e}")
                    return trouves
                try:
                    ser.reset_input_buffer()
                    ser.write(trame)
                    time.sleep(attente)
                    recu = ser.read(256)
                finally:
                    ser.close()
                if not recu:
                    print(f"  {etiquette:<42} silence")
                    continue
                try:
                    rep = analyser_trame(recu)
                    verdict = f"VALID REPLY {rep.cmd}{rep.sous_cmd} {rep.donnees}"
                except Exception:
                    verdict = f"bytes received but unreadable: {recu!r}  (wiring OK, wrong format?)"
                print(f"  {etiquette:<42} {verdict}")
                trouves.append((etiquette, verdict))
    return trouves


def loop(port: str) -> int:
    import serial
    with serial.Serial(port, 9600, timeout=0.5) as s:
        s.reset_input_buffer()
        s.write(b"TEST123")
        recu = s.read(16)
    if recu == b"TEST123":
        print("Loopback OK: the adapter and the driver work. The problem is on the cable / robot side.")
        return 0
    print(f"Loopback failed (received {recu!r}). Make sure pins 2 and 3 of the adapter's D-sub are linked, "
          "check the chosen COM port and the FTDI driver.")
    return 1


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    p = argparse.ArgumentParser(description="Probe for the Janome robot COM1 link")
    p.add_argument("--port")
    p.add_argument("--sim", action="store_true")
    p.add_argument("--loop", action="store_true", help="adapter-only test (pins 2 and 3 linked)")
    p.add_argument("--wide", action="store_true", help="also tests parities / stop bits / 7 bits")
    a = p.parse_args()
    if a.loop:
        if not a.port:
            p.error("--loop requires --port")
        return loop(a.port)
    formats = FORMATS_LARGE if a.wide else FORMATS_COURANT
    if a.sim:
        from banc.simulation import FauxJanome
        ouvrir = lambda v, f, flux: FauxJanome()
    elif a.port:
        ouvrir = lambda v, f, flux: ouvrir_reel(a.port, v, f, flux)
    else:
        p.error("give --port COMx or --sim")
    print("Sending $B0 (read robot info) on each combination…")
    trouves = sonder(ouvrir, VITESSES, formats)
    if trouves:
        print("\nKeep:", trouves[0][0], "-> use the matching --baudrate (and --rtscts).")
        return 0
    print("\nNo reply. Likely causes: TxD/RxD to swap (straight cable <-> null-modem), "
          "COM1 not configured / enabled in the robot, wrong COM port.")
    return 1


if __name__ == "__main__":
    sys.exit(main())
