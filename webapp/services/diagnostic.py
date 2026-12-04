"""Tests de connexion du robot et du doseur (lectures seules, plus 0 V sur la consigne de débit).

Chaque test renvoie {id, titre, etat: "ok"|"echec", detail, aide} ; `aide` (non vide si échec) dit quoi
vérifier, d'après la table de dépannage de docs/11-branchements.md.
"""
from __future__ import annotations

import time
from typing import Callable

from services.doseur import ServiceDoseur
from services.robot import ServiceRobot

DI_DEFAUT = 1                 # DI2 (index 1) : défaut de l'ancien plug'n'dose, clignote à 0,5 s
LECTURES_DI2 = 11             # 10 intervalles de 150 ms = 1,5 s : au moins un cycle de clignotement à 0,5 s
PAUSE_DI2_S = 0.15
CHANGEMENTS_DEFAUT = 2        # 2 changements d'état ou plus en 1,5 s = défaut clignotant


class DefautDoseur(RuntimeError):
    """Le doseur répond mais signale un vrai défaut (≠ une panne de communication avec le module)."""


def _resultat(id_: str, titre: str, fn: Callable[[], str], aide_echec: str, aide_liaison: str | None = None) -> dict:
    """`aide_echec` : l'aide quand le test échoue. Si `aide_liaison` est donnée, elle remplace `aide_echec` pour toute
    erreur qui n'est pas un `DefautDoseur` (module muet, câblage…), pour ne pas parler de fluide quand le bus ne répond pas."""
    try:
        return {"id": id_, "titre": titre, "etat": "ok", "detail": fn(), "aide": ""}
    except Exception as exc:                                   # noqa: BLE001
        liaison = aide_liaison is not None and not isinstance(exc, DefautDoseur)
        return {"id": id_, "titre": titre, "etat": "echec", "detail": str(exc) or type(exc).__name__,
                "aide": aide_liaison if liaison else aide_echec}


def _non_teste(id_: str, titre: str, raison: str) -> dict:
    return {"id": id_, "titre": titre, "etat": "non_teste", "detail": raison, "aide": ""}


AIDE_ROBOT = ("RJ45 cable on the robot LAN port, PC on fixed IP 192.168.200.250/24, pendant in External Run Mode "
              "and Start Channel = Ethernet, ping 192.168.200.180, only one client connected at a time.")


def diagnostiquer_robot(service: ServiceRobot) -> list[dict]:
    robot = service._robot

    def verifier_libre() -> None:
        if service.occupe or service.execution()["en_cours"]:
            raise RuntimeError("a robot action is in progress: wait for it to finish or stop it")

    def b0() -> str:
        verifier_libre()
        return f"hardware info: {robot.info()['raw']}"

    def b1() -> str:
        verifier_libre()
        st = robot.statut()
        return f"mode {st.get('mode')}, program {st.get('programme')}, state {st.get('code_etat')}"

    def n0() -> str:
        verifier_libre()
        p = robot.position()
        if "x_mm" not in p:
            raise RuntimeError(f"unexpected answer: {p}")
        return f"X={p['x_mm']} Y={p['y_mm']} Z={p['z_mm']} mm"

    return [_resultat("b0", "Robot info (B0)", b0, AIDE_ROBOT),
            _resultat("b1", "Robot status (B1)", b1, AIDE_ROBOT),
            _resultat("n0", "Position (N0)", n0, AIDE_ROBOT)]


def diagnostiquer_doseur(doseur: ServiceDoseur) -> list[dict]:
    def relais() -> str:
        etat = doseur.relay.relais()
        return "relays: " + " ".join("1" if r else "0" for r in etat)

    def entrees() -> str:
        etat = doseur.relay.entrees()
        return "inputs: " + " ".join("1" if e else "0" for e in etat)

    def defaut_di2() -> str:
        valeurs = []
        for i in range(LECTURES_DI2):
            valeurs.append(bool(doseur.relay.entrees()[DI_DEFAUT]))
            if i < LECTURES_DI2 - 1:
                time.sleep(PAUSE_DI2_S)
        changements = sum(1 for a, b in zip(valeurs, valeurs[1:]) if a != b)
        if changements >= CHANGEMENTS_DEFAUT:
            raise DefautDoseur(f"DI2 is blinking ({changements} changes in {LECTURES_DI2} readings): "
                               "the EC200 2.0 reports a fault")
        return "DI2 steady (no fault)"

    def ao() -> str:
        doseur.ao.ecrire(ServiceDoseur.AO_DEBIT, 0.0)
        v = doseur.ao.lire(ServiceDoseur.AO_DEBIT)
        if v != 0.0:
            raise RuntimeError(f"AO{ServiceDoseur.AO_DEBIT} read back as {v} V instead of 0 V")
        return f"AO{ServiceDoseur.AO_DEBIT} written and read back at 0 V"

    aide_rs485 = ("Module 24 V supply, A and B swapped? (first try: swap them), correct COM port, "
                  "Modbus addresses 1 (relays) and 2 (AO).")
    aide_ao = "AO module reachable at address 2? AGND connected? green wire on the right channel (AO5 in the code)."
    res = [_resultat("relais", "Relays (read CH1-CH8)", relais, aide_rs485)]
    if res[0]["etat"] == "echec":
        # Le module Relais ne répond pas : les deux tests suivants lisent le même module, inutile de répéter la même erreur.
        raison = "Not tested: the relay module (address 1) does not answer, see the result above."
        res += [_non_teste("entrees", "Inputs DI1-DI8", raison), _non_teste("defaut_di2", "EC200 2.0 fault (DI2)", raison)]
    else:
        res += [_resultat("entrees", "Inputs DI1-DI8", entrees, aide_rs485),
                _resultat("defaut_di2", "EC200 2.0 fault (DI2)", defaut_di2,
                          "Stop dispensing, check the fluid and the motor cable; pink wire on DI2.", aide_liaison=aide_rs485)]
    res.append(_resultat("ao", f"Flow setpoint (AO{ServiceDoseur.AO_DEBIT}, 0 V)", ao, aide_ao))
    return res
