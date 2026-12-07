"""Pilotage manuel : JOG continu, pas à pas et dosage maintenu, avec chien de garde.

Principe de sécurité : tant qu'un JOG ou un dosage manuel est actif, le client (navigateur) doit envoyer un
battement au moins toutes les `delai_garde_s`. Sinon (touche relâchée, onglet masqué, réseau coupé…), tout est
arrêté : M6, doseur coupé. Le robot lui-même s'arrête de toute façon 150 ms après le dernier M5.
"""
from __future__ import annotations

import math
import threading
import time
import weakref
from typing import Callable

from services import plateau
from services.config import read_config
from services.doseur import ServiceDoseur
from services.robot import ServiceRobot
from services.trajectoire import DUREE_FLASH_S, RENOUVELLEMENT_FLASH_S

PERIODE_JOG_S = 0.1            # M5 toutes les 100 ms (le robot s'arrête sans M5 sous 150 ms)
PAUSE_AVANT_RETRAIT_S = 0.07
DUREE_RETRAIT_S = 0.07
# course supposée du JR3303N-BC (manuel, à vérifier au banc) ; remplacée par `limites_robot` de la config
# Un JOG continu est coupé après cette durée même si les battements continuent (filet contre une touche relâchée
# dont le keyup serait perdu par le navigateur) ; il suffit de réappuyer pour continuer.
DUREE_MAX_JOG_S = 10.0
# Même filet pour un dosage maintenu ou verrouillé (Start) : coupé après cette durée, il suffit de relancer.
DUREE_MAX_DOSAGE_S = 30.0
DUREE_PAS_S = 0.25            # un pas dure ~0,25 s quelle que soit sa taille : sinon un pas de 0,5 mm à 30 mm/s « sursaute »
VITESSE_PAS_MIN_MM_S = 2.0


def vitesse_pas(pas_mm: float, vitesse_max_mm_s: float) -> float:
    """Vitesse d'un pas à pas : proportionnelle à sa taille (mouvement doux), jamais au-dessus de `vitesse_max_mm_s`."""
    return min(vitesse_max_mm_s, max(VITESSE_PAS_MIN_MM_S, pas_mm / DUREE_PAS_S))


COURSE_DEFAUT = {"x": (0.0, 300.0), "y": (0.0, 320.0), "z": (0.0, 100.0)}
# Suivi du pointeur : sans nouvelle cible du navigateur pendant ce délai, le robot n'est plus poussé (le navigateur renvoie la
# cible toutes les 100 ms tant que le point rouge est tenu).
DELAI_GARDE_SUIVI_S = 0.6
PERIODE_SUIVI_S = 0.03
# Près du plateau, plus de JOG continu vers le bas : le robot s'arrête 260-360 ms après le dernier M5, soit ~15 mm en
# rapide (aiguille cassée le 2026-12-06) et ~2 mm en lent. Dans cette bande au-dessus du zéro du plateau : pas à pas seulement.
BANDE_JOG_MM = 20.0
PRES_DU_PLATEAU = "Near the table: use steps (continuous moves stop 20 mm above the table zero)"


_ACTIFS: "weakref.WeakSet[ServiceManuel]" = weakref.WeakSet()


def arreter_tous() -> None:
    """Arrête tous les pilotages manuels (robot M6, doseur) : appelé par /api/stop et par le défaut du doseur."""
    for manuel in list(_ACTIFS):
        try:
            manuel.arreter()
        except Exception:                                                  # noqa: BLE001
            pass


class ServiceManuel:
    def __init__(self, robot: ServiceRobot, doseur: ServiceDoseur | None = None,
                 horloge: Callable[[], float] = time.monotonic, delai_garde_s: float = 0.25,
                 config: Callable[[], dict] = read_config, duree_max_jog_s: float = DUREE_MAX_JOG_S,
                 duree_max_dosage_s: float = DUREE_MAX_DOSAGE_S, delai_garde_suivi_s: float = DELAI_GARDE_SUIVI_S):
        self._robot = robot
        self._doseur = doseur
        self._horloge = horloge
        self._delai_garde_s = delai_garde_s
        self._config = config
        self._duree_max_jog_s = duree_max_jog_s
        self._duree_max_dosage_s = duree_max_dosage_s
        self._dosage_debut = 0.0
        self._jog_debut = 0.0
        self._verrou = threading.RLock()
        self._delai_garde_suivi_s = delai_garde_suivi_s
        self._suivi_cible: tuple[float, float] | None = None
        self._suivi_dernier = 0.0
        self._suivi_thread: threading.Thread | None = None
        self._jog: dict | None = None
        self._dosage_tension: float | None = None
        self._dernier_battement = 0.0
        self._dernier_flash = 0.0
        self._thread: threading.Thread | None = None
        self.derniere_erreur: str | None = None
        _ACTIFS.add(self)

    # ------------------------------------------------------------------ commandes
    def jog(self, axe: str, sens: int, niveau: int = 0) -> None:
        with self._verrou:
            if self._jog is not None:
                raise RuntimeError("a manual move is already in progress")
            cfg = self._config()
            monte = axe.lower() == "z" and sens < 0
            if self._descend(axe, sens) and not plateau.zero_mesure(cfg) and niveau > 0:
                raise RuntimeError("Table zero not set: continuous downward moves at slow speed only "
                                   "(measure it in Bench › Calibration)")
            # près du plateau, seul le JOG qui remonte reste continu : X/Y aussi, car un plateau incliné remonte sous la pointe
            if not monte and plateau.zero_mesure(cfg) and self._dans_la_bande(cfg):
                raise RuntimeError(PRES_DU_PLATEAU)
            self._robot.jog_demarrer(axe, sens, niveau)
            self._jog = {"axe": axe, "sens": sens, "niveau": niveau}
            self._jog_debut = self._horloge()
            self.battement()
            self._demarrer_boucle()

    def battement(self) -> None:
        self._dernier_battement = self._horloge()

    def pas(self, axe: str, sens: int, pas_mm: float) -> None:
        if sens not in (1, -1) or not 0 < pas_mm <= 50:
            raise ValueError(f"invalid step: direction {sens}, {pas_mm} mm (0 < step <= 50)")
        cfg = self._config()
        limites = {k: tuple(v) for k, v in (cfg.get("limites_robot") or COURSE_DEFAUT).items()}
        vitesse = vitesse_pas(pas_mm, float(cfg.get("vitesse_approche_mm_s", 30.0)))
        self._robot.deplacer_relatif(axe, sens * pas_mm, vitesse, limites, plancher=self._plancher(cfg))

    # ------------------------------------------------------------------ suivi du pointeur
    def suivre(self, x_mm: float, y_mm: float) -> None:
        """Le pointeur rouge est tenu au doigt/stylet : `x_mm`, `y_mm` = cible dans le repère du robot. Le robot la suit par
        petits M2, à Z constant, tant que des cibles arrivent (garde : `delai_garde_suivi_s`) ; le dernier ordre est la cible la
        plus récente (pas de file d'attente). Les limites de course bornent toute cible."""
        if not (math.isfinite(x_mm) and math.isfinite(y_mm)):
            raise ValueError("invalid follow target")
        with self._verrou:
            self._suivi_cible = (float(x_mm), float(y_mm))
            self._suivi_dernier = self._horloge()
            if self._suivi_thread is not None and self._suivi_thread.is_alive():
                return
            self._robot.suivi_demarrer()                      # armé, libre, Z figé ; sinon RuntimeError / PermissionError
            self._suivi_thread = threading.Thread(target=self._boucle_suivi, daemon=True, name="suivi-pointeur")
            self._suivi_thread.start()

    def arreter_suivi(self) -> None:
        """Pointeur relâché : plus de nouveau pas ; le M2 en cours se termine (au plus `PAS_SUIVI_MAX_MM`)."""
        with self._verrou:
            self._suivi_cible = None

    def _boucle_suivi(self) -> None:
        try:
            while True:
                with self._verrou:
                    cible, dernier = self._suivi_cible, self._suivi_dernier
                if cible is None or self._horloge() - dernier > self._delai_garde_suivi_s:
                    break                                                 # relâché, ou plus de nouvelles du navigateur
                cfg = self._config()
                limites = {k: tuple(v) for k, v in (cfg.get("limites_robot") or COURSE_DEFAUT).items()}
                if not self._robot.suivi_pas(cible[0], cible[1], float(cfg.get("vitesse_approche_mm_s", 30.0)), limites,
                                             plancher=self._plancher(cfg)):
                    time.sleep(PERIODE_SUIVI_S)                           # arrivé : on attend une nouvelle cible
        except Exception as exc:                                          # noqa: BLE001  (liaison, arrêt du robot…)
            self.derniere_erreur = f"follow: {exc}"
        finally:
            self._robot.suivi_arreter()
            with self._verrou:
                self._suivi_cible = None

    def doseur_maintenu(self, tension_v: float) -> None:
        if self._doseur is None:
            raise RuntimeError("dispenser not connected")
        self._refuser_pendant_un_trace()
        if not 0.0 <= tension_v <= 10.0:
            raise ValueError(f"voltage out of range: {tension_v} V (0 to 10)")
        with self._verrou:
            self._doseur.verifier_pret_a_doser()          # suck-back en cours : refus AVANT de toucher au débit
            self._doseur.regler_debit(tension_v)
            self._doseur.doser(DUREE_FLASH_S)
            self._dosage_tension = tension_v
            self._dosage_debut = self._horloge()
            self._dernier_flash = self._horloge()
            self.battement()
            self._demarrer_boucle()

    def doseur_relache(self) -> None:
        with self._verrou:
            self._couper_doseur()

    def retrait(self) -> None:
        if self._doseur is None:
            raise RuntimeError("dispenser not connected")
        self._refuser_pendant_un_trace()
        with self._verrou:
            if self._dosage_tension is not None:
                raise RuntimeError("release dispensing before the suck-back")
            time.sleep(PAUSE_AVANT_RETRAIT_S)
            self._doseur.retraire(DUREE_RETRAIT_S)

    def arreter(self) -> None:
        """Arrête tout (idempotent) : doseur d'abord, puis M6. Le M6 part TOUJOURS, même si la coupure du doseur
        échoue (bus RS485 tombé) ; l'échec est consigné dans `derniere_erreur`."""
        with self._verrou:
            self._suivi_cible = None                                       # fin du suivi du pointeur
            try:
                self._couper_doseur()
            except Exception as exc:                                       # noqa: BLE001
                self.derniere_erreur = f"dispenser: cannot cut off ({exc})"
            finally:
                if self._jog is not None:
                    self._jog = None
                    try:
                        self._robot.jog_arreter()
                    except Exception as exc:                               # noqa: BLE001
                        self.derniere_erreur = f"M6 : {exc}"
                elif self._robot.jog_actif:
                    try:
                        self._robot.jog_arreter()
                    except Exception as exc:                               # noqa: BLE001
                        self.derniere_erreur = f"M6 : {exc}"

    def arreter_jog(self) -> None:
        """Arrête seulement le JOG (M6) : un dosage verrouillé ou maintenu continue."""
        with self._verrou:
            if self._jog is not None or self._robot.jog_actif:
                self._jog = None
                try:
                    self._robot.jog_arreter()
                except Exception as exc:                                   # noqa: BLE001
                    self.derniere_erreur = f"M6 : {exc}"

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
                "defaut_doseur": defaut, "suivi": self._suivi_cible is not None}

    # ------------------------------------------------------------------ interne
    @staticmethod
    def _descend(axe: str, sens: int) -> bool:
        return axe.lower() == "z" and sens > 0                             # Z+ fait descendre

    @staticmethod
    def _plancher(cfg: dict):
        return (lambda x, y: plateau.plancher(cfg, x, y)) if plateau.zero_mesure(cfg) else None

    def _dans_la_bande(self, cfg: dict) -> bool:
        """La pointe est à moins de BANDE_JOG_MM au-dessus du plateau (position illisible : on considère que oui)."""
        pos = self._robot.position()
        if not all(isinstance(pos.get(k), (int, float)) for k in ("x_mm", "y_mm", "z_mm")) or pos.get("perime"):
            return True
        return pos["z_mm"] >= plateau.plancher(cfg, pos["x_mm"], pos["y_mm"]) - BANDE_JOG_MM
    def _refuser_pendant_un_trace(self) -> None:
        """Le tracé est seul maître du doseur (le JOG et le suivi sont déjà refusés par le service robot)."""
        if self._robot.trace_en_cours():
            raise RuntimeError("a path is running: stop it first (STOP)")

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
            # position lue HORS du verrou (aller-retour réseau) : STOP et jog_stop n'attendent jamais N0
            jog = self._jog
            bande = False
            if jog is not None and self._descend(jog["axe"], jog["sens"]):
                cfg = self._config()
                bande = plateau.zero_mesure(cfg) and self._dans_la_bande(cfg)
            with self._verrou:
                if self._jog is None and self._dosage_tension is None:
                    return
                if self._horloge() - self._dernier_battement > self._delai_garde_s:
                    self.arreter()                                         # chien de garde
                    return
                if self._jog is not None and self._horloge() - self._jog_debut > self._duree_max_jog_s:
                    self.derniere_erreur = (f"JOG stopped: maximum duration ({self._duree_max_jog_s:.0f} s) reached "
                                            "— release then press again to continue")
                    self.arreter()
                    return
                if self._dosage_tension is not None and \
                        self._horloge() - self._dosage_debut > self._duree_max_dosage_s:
                    self.derniere_erreur = (f"Dispensing stopped: maximum duration ({self._duree_max_dosage_s:.0f} s) "
                                            "reached — start again to continue")
                    self.arreter()
                    return
                try:
                    if bande and self._jog is jog:
                        self.derniere_erreur = PRES_DU_PLATEAU
                        self.arreter_jog()
                        if self._dosage_tension is None:
                            return
                    if self._jog is not None:
                        self._robot.jog_entretenir()
                    if self._dosage_tension is not None and \
                            self._horloge() - self._dernier_flash >= RENOUVELLEMENT_FLASH_S:
                        self._doseur.doser(DUREE_FLASH_S)
                        self._dernier_flash = self._horloge()
                except Exception as exc:                                   # noqa: BLE001
                    self.derniere_erreur = f"link: {exc}"
                    self.arreter()
                    return
            time.sleep(PERIODE_JOG_S)
