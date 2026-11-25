"""Console interactive du robot Janome JR3303N-BC.

    python robot_console.py --lister
    python robot_console.py --port COM3 --debug
    python robot_console.py --ip 192.168.200.180 --debug   (robot sur Ethernet, port 10031)
    python robot_console.py --sim

Toutes les commandes de lecture sont toujours disponibles.
Les commandes d'action (servos, programme, home, demarrer, aller) exigent
d'avoir tapé « armer » au préalable.
"""
from __future__ import annotations

import argparse
import sys
import threading
import time

from banc.janome import Janome, JanomeError
from banc.janome_ethernet import JanomeEthernet, PORT_CONTROLE

AIDE = """
Lecture (toujours disponible) :
  info              infos matériel et version logiciel (B0)
  statut            mode, programme en cours, code d'état (B1)
  position          position courante X Y Z R en mm (N0)
  entree T N        E/S de type T numéro N (K1, T: 0=sysIn 3=sysOut…)
  es T              toutes les E/S de type T (K0)
  erreur sys        dernière erreur système (F1)
  erreur cycle      dernière erreur de cycle (F2)
  brut CMD          commande brute (liste blanche : B0 B1 N0 K0 K1 F1 F2)

Actions (exigent « armer » d'abord) :
  armer             autorise les actions — robot dégagé, main sur l'AU !
  servos            R0 : initialisation mécanique (prise d'origine)
  programme N       R1 : sélectionner le programme N
  home              R2 : retour position de travail de référence
  demarrer          R3 : lancer le programme en cours
  aller X Y Z       M1 : mouvement PTP vers X Y Z en mm (r=0)
  aller X Y Z R     M1 : idem avec rotation R en degrés
  jog X+ [niv] [s]  JOG (Ethernet seulement) : axe X/Y/Z et sens +/-, niveau 0 basse (défaut) à 2 haute,
                    durée en secondes (défaut 1, max 3). M4, M5 toutes les 100 ms, M6
  jogres A B C      champs réservés de M4, ex. « jogres 05 1 1 » (défaut « 00 0 0 », exemple du manuel)

Toujours disponible :
  stop              R4 : arrêt temporaire
  aide / quitter
"""

TYPES_ES = {
    "0": "sysIn", "1": "genIn", "2": "handIn",
    "3": "sysOut", "4": "genOut", "5": "handOut",
}


def afficher_statut(s: dict) -> None:
    print(f"  Mode         : {s.get('mode_nom', '?')} ({s.get('mode', '?')})")
    print(f"  Canal départ : {s.get('canal_nom', '?')} ({s.get('canal', '?')})")
    print(f"  Programme    : {s.get('programme', '?')}")
    print(f"  État         : {s.get('etat_nom', '?')} ({s.get('code_etat', '?')})")
    if "raw" in s:
        print(f"  Brut B1      : {s['raw']}")


def afficher_position(p: dict) -> None:
    if "x_mm" in p:
        print(f"  X={p['x_mm']:9.4f} mm  Y={p['y_mm']:9.4f} mm  "
              f"Z={p['z_mm']:9.4f} mm  R={p['r_deg']:9.4f}°")
    else:
        print(f"  Brut : {p.get('raw', '?')}")


def executer(robot: Janome, mots: list[str]) -> bool:
    cmd, args = mots[0].lower(), mots[1:]

    if cmd in ("quitter", "q", "exit"):
        return False
    if cmd in ("aide", "?", "help"):
        print(AIDE)

    elif cmd == "info":
        r = robot.info()
        print(f"  Infos robot (B0) : {r.get('raw', '?')}")

    elif cmd == "statut":
        afficher_statut(robot.statut())

    elif cmd == "position":
        afficher_position(robot.position())

    elif cmd == "entree":
        if len(args) < 2:
            raise ValueError("usage : entree TYPE NUMERO")
        t, n = int(args[0]), int(args[1])
        etat = robot.lire_entree(t, n)
        print(f"  K1 type={t} num={n} → {'ON' if etat else 'OFF'}")

    elif cmd == "es":
        if not args:
            raise ValueError("usage : es TYPE  (0=sysIn, 3=sysOut…)")
        t = int(args[0])
        nom = TYPES_ES.get(args[0], str(t))
        print(f"  K0 type={t} ({nom}) → {robot.lire_es(t)}")

    elif cmd == "erreur":
        if not args:
            raise ValueError("usage : erreur sys   ou   erreur cycle")
        if args[0] == "sys":
            print(f"  F1 erreur système : {robot.lire_erreur_systeme()}")
        elif args[0] == "cycle":
            print(f"  F2 erreur cycle   : {robot.lire_erreur_cycle()}")
        else:
            raise ValueError("usage : erreur sys  ou  erreur cycle")

    elif cmd == "brut":
        if not args:
            raise ValueError("usage : brut CMD  (ex. brut B0)")
        print(f"  → {robot.brut(args[0])}")

    elif cmd == "armer":
        print("  *** ARMEMENT ***")
        print("  Robot dégagé ? Zone libre ? Main sur l'arrêt d'urgence ?")
        rep = input("  Confirmer (oui / non) : ").strip().lower()
        if rep in ("oui", "o", "yes", "y"):
            robot.mouvements_autorises = True
            print("  Mouvements autorisés.")
        else:
            print("  Armement annulé.")

    elif cmd == "servos":
        print("  R0 : init mécanique en cours…")
        robot.servos_on()
        print("  Init terminée.")
        afficher_statut(robot.statut())

    elif cmd == "programme":
        if not args:
            raise ValueError("usage : programme N")
        n = int(args[0])
        robot.changer_programme(n)
        print(f"  Programme {n} sélectionné.")
        afficher_statut(robot.statut())

    elif cmd == "home":
        print("  R2 : retour home en cours…")
        robot.retour_home()
        print("  Home atteint.")
        afficher_position(robot.position())

    elif cmd == "demarrer":
        s = robot.statut()
        print(f"  Lancement programme {s.get('programme', '?')}…")
        if hasattr(robot, "_action_en_cours"):
            # Ethernet : R3 tourne dans un thread, « stop » (R4) reste utilisable pendant ce temps.
            def _lancer() -> None:
                try:
                    robot.demarrer()
                    fin = " (interrompu par R4)" if robot.derniere_action_interrompue else ""
                    print()
                    print(f"  Programme terminé{fin}.  R4 : {robot.reponses_r4 or 'aucune réponse'}")
                except JanomeError as e:
                    print()
                    print(f"  Erreur robot pendant le programme : {e}")
            threading.Thread(target=_lancer, daemon=True).start()
            print("  Programme lancé. Tapez « stop » pour R4 ; les autres commandes attendent la fin.")
        else:
            robot.demarrer()
            print("  Programme terminé.")
            afficher_statut(robot.statut())

    elif cmd == "stop":
        robot.arret_temporaire()
        print("  Arrêt temporaire envoyé.")
        if not getattr(robot, "_action_en_cours", False):
            afficher_statut(robot.statut())

    elif cmd == "aller":
        if len(args) < 3:
            raise ValueError("usage : aller X Y Z [R]")
        x, y, z = float(args[0]), float(args[1]), float(args[2])
        r = float(args[3]) if len(args) >= 4 else 0.0
        print(f"  M1 : déplacement vers X={x} Y={y} Z={z} R={r}…")
        robot.aller_a(x, y, z, r)
        print("  Position atteinte.")
        afficher_position(robot.position())

    elif cmd == "jogres":
        if not hasattr(robot, "JOG_RESERVES"):
            raise ValueError("JOG : Ethernet seulement (--ip ou --sim-eth)")
        robot.JOG_RESERVES = (args[0], args[1], args[2])
        print(f"  Champs réservés de M4 : {robot.JOG_RESERVES}")

    elif cmd == "jog":
        if not hasattr(robot, "jog_demarrer"):
            raise ValueError("JOG : Ethernet seulement (--ip ou --sim-eth)")
        axe, sens = args[0][0].upper(), {"+": 1, "-": -1}[args[0][1]]
        niveau = int(args[1]) if len(args) >= 2 else 0
        duree = min(float(args[2]) if len(args) >= 3 else 1.0, 3.0)
        afficher_position(robot.position())
        print(f"  M4 : JOG {axe}{'+' if sens > 0 else '-'} niveau {niveau} pendant {duree} s…")
        robot.jog_demarrer(axe, sens, niveau)
        try:
            fin = time.monotonic() + duree
            while time.monotonic() < fin:
                robot.jog_entretenir()
                time.sleep(0.1)
        finally:
            confirme = robot.jog_arreter()
            print(f"  M6 envoyé ({'confirmé' if confirme else 'réponse FFFF : pas de JOG actif'}).")
        afficher_position(robot.position())

    else:
        print("  Commande inconnue. Tapez « aide ».")
    return True


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    p = argparse.ArgumentParser(description="Console robot Janome JR3303N-BC")
    p.add_argument("--port", help="port série RS232, ex. COM3 ou /dev/ttyUSB1")
    p.add_argument("--vitesse", type=int, default=9600)
    p.add_argument("--rtscts", action="store_true",
                   help="activer contrôle de flux RTS/CTS (essayer si pas de réponse)")
    p.add_argument("--ip", help="IP du robot sur Ethernet (Start Channel doit être réglé "
                                "sur Ethernet, mode External Run)")
    p.add_argument("--port-tcp", type=int, default=PORT_CONTROLE,
                   help=f"port TCP de contrôle (défaut {PORT_CONTROLE} ; jamais 10030, "
                        "réservé au logiciel officiel Janome)")
    p.add_argument("--sim", action="store_true", help="simulation sans matériel (liaison COM1)")
    p.add_argument("--sim-eth", action="store_true", help="simulation sans matériel (liaison Ethernet, avec JOG)")
    p.add_argument("--debug", action="store_true", help="affiche les trames")
    p.add_argument("--lister", action="store_true", help="liste les ports série disponibles")
    a = p.parse_args()

    if a.lister:
        from serial.tools import list_ports
        for port in list_ports.comports():
            print(f"  {port.device:<12} {port.description}")
        return 0

    if not a.sim and not a.sim_eth and not a.port and not a.ip:
        p.error("indiquez --port (COM1), --ip (Ethernet), ou --sim pour la simulation")

    if a.sim:
        from banc.simulation import FauxJanome
        robot = Janome(ser=FauxJanome(), verbose=a.debug)
        print("Mode SIMULATION.")
    elif a.sim_eth:
        from banc.simulation import FauxJanomeEthernet
        robot = JanomeEthernet(sock=FauxJanomeEthernet(), verbose=a.debug)
        print("Mode SIMULATION (Ethernet).")
    elif a.ip:
        robot = JanomeEthernet(ip=a.ip, port=a.port_tcp, verbose=a.debug)
        print(f"Connecté en Ethernet à {a.ip}:{a.port_tcp}.")
    else:
        robot = Janome(port=a.port, vitesse=a.vitesse,
                       rtscts=a.rtscts, verbose=a.debug)

    try:
        print("Lecture seule tant que vous n'avez pas tapé « armer ».")
        print("Tapez « aide » pour la liste des commandes.\n")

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
                print(f"  Paramètre invalide : {e}")
            except JanomeError as e:
                print(f"  Erreur robot : {e}")

    except JanomeError as e:
        print(f"Robot ne répond pas : {e}")
        return 1
    except KeyboardInterrupt:
        print()
    finally:
        try:
            if robot.mouvements_autorises:
                robot.arret_temporaire()
                print("Arrêt temporaire envoyé. Au revoir.")
        except JanomeError:
            print("ATTENTION : impossible d'envoyer l'arrêt temporaire.")
        robot.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
