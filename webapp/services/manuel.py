"""Pilotage manuel : JOG continu, pas à pas et dosage maintenu, avec chien de garde.

Principe de sécurité : tant qu'un JOG ou un dosage manuel est actif, le client (navigateur) doit envoyer un
battement au moins toutes les `delai_garde_s`. Sinon (touche relâchée, onglet masqué, réseau coupé…), tout est
arrêté : M6, doseur coupé. Le robot lui-même s'arrête de toute façon 150 ms après le dernier M5.
"""
from __future__ import annotations

import threading
import time
from typing import Callable

from services.config import read_config
from services.doseur import ServiceDoseur
from services.robot import ServiceRobot
from services.trajectoire import DUREE_FLASH_S, RENOUVELLEMENT_FLASH_S

PERIODE_JOG_S = 0.1            # M5 toutes les 100 ms (le robot s'arrête sans M5 sous 150 ms)
PAUSE_AVANT_RETRAIT_S = 0.07
DUREE_RETRAIT_S = 0.07
# course supposée du JR3303N-BC (manuel, à vérifier au banc) ; remplacée par `limites_robot` de la config
COURSE_DEFAUT = {"x": (0.0, 300.0), "y": (0.0, 320.0), "z": (0.0, 100.0)}


class ServiceManuel:
    def __init__(self, robot: ServiceRobot, doseur: ServiceDoseur | None = None,
                 horloge: Callable[[], float] = time.monotonic, delai_garde_s: float = 0.25,
                 config: Callable[[], dict] = read_config):
        self._robot = robot
        self._doseur = doseur
        self._horloge = horloge
        self._delai_garde_s = delai_garde_s
        self._config = config
        self._verrou = threading.RLock()
        self._jog: dict | None = None
        self._dosage_tension: float | None = None
        self._dernier_battement = 0.0
        self._dernier_flash = 0.0
        self._thread: threading.Thread | None = None
        self.derniere_erreur: str | None = None

    # ------------------------------------------------------------------ commandes
    def jog(self, axe: str, sens: int, niveau: int = 0) -> None:
        with self._verrou:
            if self._jog is not None:
                raise RuntimeError("un déplacement manuel est déjà en cours")
            self._robot.jog_demarrer(axe, sens, niveau)
            self._jog = {"axe": axe, "sens": sens, "niveau": niveau}
            self.battement()
            self._demarrer_boucle()

    def battement(self) -> None:
        self._dernier_battement = self._horloge()

    def pas(self, axe: str, sens: int, pas_mm: float) -> None:
        if sens not in (1, -1) or not 0 < pas_mm <= 50:
            raise ValueError(f"pas invalide : sens {sens}, {pas_mm} mm (0 < pas <= 50)")
        cfg = self._config()
        limites = {k: tuple(v) for k, v in (cfg.get("limites_robot") or COURSE_DEFAUT).items()}
        vitesse = float(cfg.get("vitesse_approche_mm_s", 30.0))
        self._robot.deplacer_relatif(axe, sens * pas_mm, vitesse, limites)

    def doseur_maintenu(self, tension_v: float) -> None:
        if self._doseur is None:
            raise RuntimeError("doseur non connecté")
        if not 0.0 <= tension_v <= 10.0:
            raise ValueError(f"tension hors plage : {tension_v} V (0 à 10)")
        with self._verrou:
            self._doseur.verifier_pret_a_doser()          # suck-back en cours : refus AVANT de toucher au débit
            self._doseur.regler_debit(tension_v)
            self._doseur.doser(DUREE_FLASH_S)
            self._dosage_tension = tension_v
            self._dernier_flash = self._horloge()
            self.battement()
            self._demarrer_boucle()

    def doseur_relache(self) -> None:
        with self._verrou:
            self._couper_doseur()

    def retrait(self) -> None:
        if self._doseur is None:
            raise RuntimeError("doseur non connecté")
        with self._verrou:
            if self._dosage_tension is not None:
                raise RuntimeError("relâcher le dosage avant le retrait")
            time.sleep(PAUSE_AVANT_RETRAIT_S)
            self._doseur.retraire(DUREE_RETRAIT_S)

    def arreter(self) -> None:
        """Arrête tout (idempotent) : doseur d'abord, puis M6."""
        with self._verrou:
            self._couper_doseur()
            if self._jog is not None:
                self._jog = None
                try:
                    self._robot.jog_arreter()
                except Exception as exc:                                   # noqa: BLE001
                    self.derniere_erreur = f"M6 : {exc}"
            elif self._robot.jog_actif:
                self._robot.jog_arreter()

    def etat(self) -> dict:
        with self._verrou:
            jog = dict(self._jog) if self._jog else None
            doseur = self._dosage_tension
        try:
            pos = self._robot.position()
        except Exception as exc:                                           # noqa: BLE001
            pos = {"erreur": str(exc)}
        defaut = getattr(self._doseur, "defaut_detail", None)
        return {"jog": jog, "doseur": doseur, "position": pos, "erreur": self.derniere_erreur,
                "defaut_doseur": defaut}

    # ------------------------------------------------------------------ interne
    def _couper_doseur(self) -> None:
        if self._dosage_tension is not None and self._doseur is not None:
            self._dosage_tension = None
            self._doseur.arret_urgence()
        self._dosage_tension = None

    def _demarrer_boucle(self) -> None:
        if self._thread is None or not self._thread.is_alive():
            self._thread = threading.Thread(target=self._boucle, daemon=True, name="manuel")
            self._thread.start()

    def _boucle(self) -> None:
        while True:
            with self._verrou:
                if self._jog is None and self._dosage_tension is None:
                    return
                if self._horloge() - self._dernier_battement > self._delai_garde_s:
                    self.arreter()                                         # chien de garde
                    return
                try:
                    if self._jog is not None:
                        self._robot.jog_entretenir()
                    if self._dosage_tension is not None and \
                            self._horloge() - self._dernier_flash >= RENOUVELLEMENT_FLASH_S:
                        self._doseur.doser(DUREE_FLASH_S)
                        self._dernier_flash = self._horloge()
                except Exception as exc:                                   # noqa: BLE001
                    self.derniere_erreur = f"liaison : {exc}"
                    self.arreter()
                    return
            time.sleep(PERIODE_JOG_S)
