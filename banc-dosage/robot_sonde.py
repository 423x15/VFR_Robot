"""Sonde de diagnostic de la liaison COM1 du robot Janome (lecture seule : envoie seulement $B0).

    python robot_sonde.py --port COM3 --boucle   1) test de l'adaptateur seul (TX relié à RX)
    python robot_sonde.py --port COM3            2) robot branché : teste vitesses x contrôle de flux
    python robot_sonde.py --port COM3 --large    idem + formats 7E1, 8E1, 8O1, 2 stops
    python robot_sonde.py --sim                  essai sans matériel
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
    """Renvoie la liste des combinaisons qui ont donné quelque chose."""
    trame = construire_trame("B", "0")
    trouves = []
    for fmt in formats:
        for v in vitesses:
            for flux in (False, True):
                etiquette = f"{v} bauds {fmt[0]}{fmt[1]}{fmt[2]}  {'RTS/CTS' if flux else 'sans flux'}"
                try:
                    ser = ouvrir(v, fmt, flux)
                except Exception as e:                      # port occupé, introuvable…
                    print(f"  {etiquette:<42} port inutilisable : {e}")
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
                    verdict = f"RÉPONSE VALIDE {rep.cmd}{rep.sous_cmd} {rep.donnees}"
                except Exception:
                    verdict = f"octets reçus mais illisibles : {recu!r}  (câblage OK, mauvais format ?)"
                print(f"  {etiquette:<42} {verdict}")
                trouves.append((etiquette, verdict))
    return trouves


def boucle(port: str) -> int:
    import serial
    with serial.Serial(port, 9600, timeout=0.5) as s:
        s.reset_input_buffer()
        s.write(b"TEST123")
        recu = s.read(16)
    if recu == b"TEST123":
        print("Bouclage OK : l'adaptateur et le pilote fonctionnent. Le problème est côté câble/robot.")
        return 0
    print(f"Bouclage échoué (reçu {recu!r}). Reliez bien broche 2 et 3 du D-sub de l'adaptateur, "
          "vérifiez le port COM choisi et le pilote FTDI.")
    return 1


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    p = argparse.ArgumentParser(description="Sonde de la liaison COM1 du robot Janome")
    p.add_argument("--port")
    p.add_argument("--sim", action="store_true")
    p.add_argument("--boucle", action="store_true", help="test adaptateur seul (broches 2 et 3 reliées)")
    p.add_argument("--large", action="store_true", help="teste aussi les parités / stops / 7 bits")
    a = p.parse_args()
    if a.boucle:
        if not a.port:
            p.error("--boucle demande --port")
        return boucle(a.port)
    formats = FORMATS_LARGE if a.large else FORMATS_COURANT
    if a.sim:
        from banc.simulation import FauxJanome
        ouvrir = lambda v, f, flux: FauxJanome()
    elif a.port:
        ouvrir = lambda v, f, flux: ouvrir_reel(a.port, v, f, flux)
    else:
        p.error("indiquez --port COMx ou --sim")
    print("Envoi de $B0 (lecture des infos robot) sur chaque combinaison…")
    trouves = sonder(ouvrir, VITESSES, formats)
    if trouves:
        print("\nÀ retenir :", trouves[0][0], "-> utilisez --vitesse (et --rtscts) correspondants.")
        return 0
    print("\nAucune réponse. Causes probables : TxD/RxD à inverser (câble droit <-> null-modem), "
          "COM1 pas configuré/activé dans le robot, mauvais port COM.")
    return 1


if __name__ == "__main__":
    sys.exit(main())
