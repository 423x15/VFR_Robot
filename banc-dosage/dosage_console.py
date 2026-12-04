"""Console de dosage : vitesse moteur + cycle dosage/retrait + détection de défaut.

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
DI_DEFAUT = 2       # DI2, fil rose, clignote à 0,5 s en cas de défaut
AO_DEBIT = 5        # AO5, fil vert, consigne 0-10 V
PAUSE_RETRAIT_S = 0.070  # 70 ms, sûr pour tous les modèles eco-PEN

PAS_VITESSE = 0.5   # incrément flèches en mode live (V)

AIDE = f"""
Commandes :
  vitesse V          consigne débit V volts (0.0 à 10.0) sur AO{AO_DEBIT}
  doser S            dosage S secondes (relais CH{CH_DOSAGE}, coupure gérée par le module)
  retraire S         retrait S secondes (relais CH{CH_RETRAIT}, après pause {int(PAUSE_RETRAIT_S*1000)} ms)
  cycle S_dose S_ret dosage puis retrait en séquence (S_ret < S_dose obligatoire)
  live [S_dose S_ret] mode clavier : ↑↓ vitesse | s doser | d stop | r retraire | q quitter
  etat               état des relais, entrées et consigne AO{AO_DEBIT}
  surveiller         affiche chaque changement en direct (Ctrl+C pour revenir)
  aide / quitter
"""


class SurveilleurDefaut:
    """Lit DI2 toutes les 150 ms ; 3 changements d'état en 1,5 s = défaut."""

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
    print(ligne("Relais", relay.relais()))
    print(ligne("Entrées", relay.entrees()))
    try:
        v = ao.lire(AO_DEBIT)
        print(f"AO{AO_DEBIT}       {v:.3f} V")
    except ModbusError as e:
        print(f"AO{AO_DEBIT}       erreur : {e}")


def surveiller(relay: RelayD, ao: AoB, periode: float = 0.1) -> None:
    print("Surveillance en cours, Ctrl+C pour revenir aux commandes.")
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
    """Mode clavier plein écran. Quitter avec q ou Ctrl+C."""
    vitesse = ao.lire(AO_DEBIT)

    def barre():
        relais = relay.relais()
        if relais[CH_DOSAGE - 1]:
            etat = "DOSAGE  "
        elif relais[CH_RETRAIT - 1]:
            etat = "RETRAIT "
        else:
            etat = "arrêt   "
        print(
            f"\r  {vitesse:4.1f} V  [{etat}]  "
            f"↑↓={PAS_VITESSE}V  s=doser({duree_dose}s)  "
            f"r=retraire({duree_ret}s)  d=stop  q=quitter   ",
            end="", flush=True,
        )

    fd = sys.stdin.fileno()
    old_attrs = termios.tcgetattr(fd)
    print("Mode clavier actif.")
    barre()
    try:
        tty.setraw(fd)
        while True:
            c = sys.stdin.read(1)
            if c == "\x1b":                 # séquence échap → flèche
                c2 = sys.stdin.read(1)
                if c2 == "[":
                    c3 = sys.stdin.read(1)
                    if c3 == "A":           # flèche haut
                        vitesse = min(10.0, round(vitesse + PAS_VITESSE, 1))
                        ao.ecrire(AO_DEBIT, vitesse)
                    elif c3 == "B":         # flèche bas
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
        print(f"\n  Erreur de communication : {e}")
        return
    finally:
        termios.tcsetattr(fd, termios.TCSADRAIN, old_attrs)
    print()


def executer(relay: RelayD, ao: AoB, faux, mots: list[str]) -> bool:
    cmd, args = mots[0].lower(), mots[1:]

    if cmd in ("quitter", "q", "exit"):
        return False
    if cmd in ("aide", "?", "help"):
        print(AIDE)
    elif cmd == "etat":
        afficher_etat(relay, ao)
    elif cmd == "surveiller":
        surveiller(relay, ao)
    elif cmd == "live":
        duree_dose = float(args[0].replace(",", ".")) if len(args) >= 1 else 2.0
        duree_ret = float(args[1].replace(",", ".")) if len(args) >= 2 else 0.3
        if duree_ret >= duree_dose:
            raise ValueError("retrait doit être plus court que le dosage")
        mode_live(relay, ao, duree_dose, duree_ret)
    elif cmd == "vitesse":
        v = float(args[0].replace(",", "."))
        ao.ecrire(AO_DEBIT, v)
        print(f"  AO{AO_DEBIT} → {v:.3f} V")
        afficher_etat(relay, ao)
    elif cmd == "doser":
        duree = float(args[0].replace(",", "."))
        relay.flash_on(CH_DOSAGE, duree)
        print(f"  Dosage {duree} s lancé (coupure gérée par le module).")
        afficher_etat(relay, ao)
    elif cmd == "retraire":
        duree = float(args[0].replace(",", "."))
        relay.flash_on(CH_RETRAIT, duree)
        print(f"  Retrait {duree} s lancé.")
        afficher_etat(relay, ao)
    elif cmd == "cycle":
        duree_dose = float(args[0].replace(",", "."))
        duree_ret = float(args[1].replace(",", "."))
        if duree_ret >= duree_dose:
            raise ValueError("retrait doit être plus court que le dosage (risque de marche à sec)")
        relay.flash_on(CH_DOSAGE, duree_dose)
        print(f"  Dosage {duree_dose} s… attente fin + pause {int(PAUSE_RETRAIT_S*1000)} ms.")
        time.sleep(duree_dose + PAUSE_RETRAIT_S)
        relay.flash_on(CH_RETRAIT, duree_ret)
        print(f"  Retrait {duree_ret} s lancé.")
        afficher_etat(relay, ao)
    else:
        print("  Commande inconnue. Tapez « aide ».")
    return True


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    p = argparse.ArgumentParser(description="Console de dosage plug'n'dose")
    p.add_argument("--port", help="port série RS485, ex. /dev/ttyUSB0")
    p.add_argument("--adresse-relay", type=int, default=1)
    p.add_argument("--adresse-ao", type=int, default=2)
    p.add_argument("--vitesse", type=int, default=9600)
    p.add_argument("--sim", action="store_true")
    p.add_argument("--debug", action="store_true")
    p.add_argument("--lister", action="store_true")
    p.add_argument("--defaut", action="store_true",
                   help="active la surveillance du défaut sur DI2 (fil rose branché)")
    a = p.parse_args()

    if a.lister:
        from serial.tools import list_ports
        for port in list_ports.comports():
            print(f"  {port.device:<8} {port.description}")
        return 0

    if not a.sim and not a.port:
        p.error("indiquez --port, ou --sim pour la simulation")

    faux_relay = faux_ao = None
    if a.sim:
        from banc.simulation import FauxAoB, FauxRelayD
        faux_relay = FauxRelayD(adresse=a.adresse_relay)
        faux_ao = FauxAoB(adresse=a.adresse_ao)
        bus_relay = ModbusRTU(ser=faux_relay, verbose=a.debug)
        bus_ao = ModbusRTU(ser=faux_ao, verbose=a.debug)
        print("Mode SIMULATION.")
    else:
        bus_relay = bus_ao = ModbusRTU(a.port, baudrate=a.vitesse, verbose=a.debug)

    relay = RelayD(bus_relay, adresse=a.adresse_relay)
    ao = AoB(bus_ao, adresse=a.adresse_ao)

    defaut_detecte = threading.Event()

    def on_defaut():
        defaut_detecte.set()
        print("\n*** DÉFAUT plug'n'dose détecté sur DI2 — arrêt immédiat ***")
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
        print("Sécurité : relais ouverts, AO5 = 0 V.")
        afficher_etat(relay, ao)
        if a.defaut:
            surveilleur.demarrer()
            print("Surveillance défaut DI2 active.")
        else:
            print("(Surveillance défaut désactivée — ajoutez --defaut quand le fil rose est branché.)")
        print("Tapez « aide » pour la liste des commandes.")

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
                print(f"  Commande incomplète ou invalide ({e}). Tapez « aide ».")
            except ModbusError as e:
                print(f"  Erreur de communication : {e}")

    except ModbusError as e:
        print(f"Le module ne répond pas : {e}")
        return 1
    except KeyboardInterrupt:
        print()
    finally:
        surveilleur.arreter()
        try:
            relay.tout_eteindre()
            ao.ecrire(AO_DEBIT, 0.0)
            print("Sécurité : relais ouverts, AO5 = 0 V. Au revoir.")
        except ModbusError:
            print("ATTENTION : impossible de confirmer la mise en sécurité.")
        if a.sim:
            bus_relay.close()
            bus_ao.close()
        else:
            bus_relay.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
