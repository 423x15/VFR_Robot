"""Console de test du Relay (D) : voir les entrées / sorties et piloter une lampe.

Exemples :
    python relay_console.py --lister              liste les ports COM
    python relay_console.py --port COM5           module réel
    python relay_console.py --sim                 sans matériel (simulation)
    python relay_console.py --port COM5 --debug   affiche les trames Modbus
"""
from __future__ import annotations

import argparse
import sys
import time

from banc import ModbusError, ModbusRTU, RelayD

LAMPE = 1   # voie du relais qui commande la lampe (CH1)

AIDE = f"""
Commandes (voies numérotées de 1 à 8) :
  etat                 état des relais et des entrées
  surveiller           affiche chaque changement en direct (Ctrl+C pour arrêter)
  on N / off N         ferme / ouvre le relais N
  bascule N            inverse le relais N
  flash N S            ferme le relais N pendant S secondes (coupure gérée par le module)
  tout off             ouvre tous les relais
  lampe on|off         lampe sur la voie {LAMPE}
  lampe flash S        lampe allumée S secondes
  clignoter N          fait clignoter la lampe N fois
  modes                mode de chaque voie (normal, liaison, bascule, front)
  mode N NOM           change le mode de la voie N
  info                 version du module
  di N 0|1             [simulation] active ou désactive l'entrée N
  aide / quitter
"""


def ligne(nom: str, etats: list[bool]) -> str:
    cases = "  ".join(f"{i}:{'[X]' if e else '[ ]'}" for i, e in enumerate(etats, 1))
    return f"{nom:<9}{cases}"


def afficher_etat(relay: RelayD) -> None:
    print(ligne("Relais", relay.relais()))
    print(ligne("Entrées", relay.entrees()))


def surveiller(relay: RelayD, periode: float = 0.1) -> None:
    print("Surveillance en cours, Ctrl+C pour revenir aux commandes.")
    precedent = None
    try:
        while True:
            etat = (relay.relais(), relay.entrees())
            if etat != precedent:
                print(time.strftime("%H:%M:%S"), "|",
                      ligne("Relais", etat[0]), "|", ligne("Entrées", etat[1]))
                precedent = etat
            time.sleep(periode)
    except KeyboardInterrupt:
        print()


def executer(relay: RelayD, faux, mots: list[str]) -> bool:
    """Exécute une commande. Renvoie False pour quitter."""
    cmd, args = mots[0].lower(), mots[1:]

    if cmd in ("quitter", "q", "exit"):
        return False
    if cmd in ("aide", "?", "help"):
        print(AIDE)
    elif cmd == "etat":
        afficher_etat(relay)
    elif cmd == "surveiller":
        surveiller(relay)
    elif cmd == "on":
        relay.allumer(int(args[0]))
    elif cmd == "off":
        relay.eteindre(int(args[0]))
    elif cmd == "bascule":
        relay.basculer(int(args[0]))
    elif cmd == "flash":
        relay.flash_on(int(args[0]), float(args[1].replace(",", ".")))
    elif cmd == "tout" and args[:1] == ["off"]:
        relay.tout_eteindre()
    elif cmd == "lampe":
        if args[0] == "on":
            relay.allumer(LAMPE)
        elif args[0] == "off":
            relay.eteindre(LAMPE)
        elif args[0] == "flash":
            relay.flash_on(LAMPE, float(args[1].replace(",", ".")))
        else:
            raise ValueError("lampe on | off | flash S")
    elif cmd == "clignoter":
        for _ in range(int(args[0]) if args else 3):
            relay.allumer(LAMPE)
            time.sleep(0.5)
            relay.eteindre(LAMPE)
            time.sleep(0.5)
    elif cmd == "modes":
        for i, m in enumerate(relay.modes(), 1):
            print(f"  voie {i} : {m}")
    elif cmd == "mode":
        relay.regler_mode(int(args[0]), args[1].lower())
    elif cmd == "info":
        print(f"  Relay (D) adresse {relay.adresse}, logiciel {relay.version()}")
    elif cmd == "di":
        if faux is None:
            print("  Commande réservée à la simulation (--sim).")
        else:
            faux.simuler_entree(int(args[0]), args[1] == "1")
    else:
        print("  Commande inconnue. Tapez « aide ».")
        return True

    if cmd not in ("etat", "surveiller", "aide", "?", "help", "modes", "info"):
        afficher_etat(relay)
    return True


def lister_ports() -> None:
    from serial.tools import list_ports
    ports = list(list_ports.comports())
    if not ports:
        print("Aucun port série détecté. Adaptateur branché ? Pilote FTDI installé ?")
    for p in ports:
        print(f"  {p.device:<8} {p.description}")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    p = argparse.ArgumentParser(description="Console de test du Waveshare Relay (D)")
    p.add_argument("--port", help="port série RS485, ex. COM5 ou /dev/ttyUSB0")
    p.add_argument("--adresse", type=int, default=1, help="adresse Modbus (défaut 1)")
    p.add_argument("--vitesse", type=int, default=9600, help="bauds (défaut 9600)")
    p.add_argument("--sim", action="store_true", help="simulation sans matériel")
    p.add_argument("--debug", action="store_true", help="affiche les trames envoyées / reçues")
    p.add_argument("--lister", action="store_true", help="liste les ports série et quitte")
    a = p.parse_args()

    if a.lister:
        lister_ports()
        return 0
    if not a.sim and not a.port:
        p.error("indiquez --port COMx, ou --sim pour la simulation (--lister pour voir les ports)")

    faux = None
    if a.sim:
        from banc.simulation import FauxRelayD
        faux = FauxRelayD(adresse=a.adresse)
        bus = ModbusRTU(ser=faux, baudrate=a.vitesse, verbose=a.debug)
        print("Mode SIMULATION : aucun matériel n'est piloté.")
    else:
        bus = ModbusRTU(a.port, baudrate=a.vitesse, verbose=a.debug)

    relay = RelayD(bus, adresse=a.adresse)
    try:
        print(f"Connexion au Relay (D), adresse {a.adresse}… {relay.version()}")
        relay.tout_eteindre()                    # sécurité : tout ouvert au démarrage
        print("Tous les relais ouverts.")
        afficher_etat(relay)
        print("Tapez « aide » pour la liste des commandes.")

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
                print(f"  Commande incomplète ou invalide ({e}). Tapez « aide ».")
            except ModbusError as e:
                print(f"  Erreur de communication : {e}")
    except ModbusError as e:
        print(f"Le module ne répond pas : {e}")
        print("Vérifiez : alimentation 24 V du module, A/B (essayez de les inverser), "
              "GND, numéro de port, adresse et vitesse.")
        return 1
    except KeyboardInterrupt:
        print()
    finally:
        try:
            relay.tout_eteindre()                # sécurité : tout ouvert en sortie
            print("Tous les relais ouverts. Au revoir.")
        except ModbusError:
            print("ATTENTION : impossible de confirmer l'ouverture des relais.")
        bus.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
