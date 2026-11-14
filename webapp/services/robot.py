"""Service robot — wrapper JanomeEthernet pour la webapp.

Le robot n'accepte qu'UNE SEULE connexion TCP : ce service en est l'unique propriétaire.

Faits confirmés sur le robot réel (voir CLAUDE.md racine) :
- R3 bloque jusqu'à la fin du programme (réponse finale) : il tourne donc dans un thread.
- R4 (arrêt temporaire) marche pendant un mouvement ; après R4 le robot repart à son
  point initial (pas de reprise de trajectoire) : « arrêter » = annuler le cycle.
- R1 (choix du programme) est intermittent : on vérifie toujours le résultat avec B1.
- Pendant une action, la liaison est occupée : statut()/position() renvoient alors les
  dernières valeurs lues (clé "perime": True) au lieu de bloquer.

En mode sim=True : FauxJanomeEthernet, robot armé d'office.
En mode matériel : JanomeEthernet(ip=...), l'opérateur arme explicitement (armer()).
Les déplacements M1 par coordonnées (executer_chemin) ne sont PAS validés sur le robot réel.
"""
from __future__ import annotations

import sys
import threading
import time
from pathlib import Path
from typing import Callable

sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from banc.janome import JanomeError  # noqa: E402

ETAT_STANDBY = "00000008"
ETAT_ARRET_TEMPORAIRE = "00000028"


class ServiceRobot:
    def __init__(self, ip: str | None = None, sim: bool = False):
        from banc.janome_ethernet import JanomeEthernet

        if sim:
            from banc.simulation import FauxJanomeEthernet
            self._robot = JanomeEthernet(sock=FauxJanomeEthernet())
            self._robot.mouvements_autorises = True
        else:
            if ip is None:
                raise ValueError("ip requis en mode matériel")
            self._robot = JanomeEthernet(ip=ip)

        self._verrou = threading.Lock()
        self._exec = self._exec_vide()
        self._dernier_statut: dict = {}
        self._derniere_position: dict = {}

    # ------------------------------------------------------------------ armement
    @property
    def arme(self) -> bool:
        return bool(self._robot.mouvements_autorises)

    def armer(self) -> None:
        """Autorise les actions robot. À appeler explicitement par l'opérateur
        (robot dégagé, main sur l'arrêt d'urgence)."""
        self._robot.mouvements_autorises = True

    def desarmer(self) -> None:
        self._robot.mouvements_autorises = False

    # ------------------------------------------------------------------ lecture
    @property
    def occupe(self) -> bool:
        return bool(self._robot._action_en_cours)

    def position(self) -> dict:
        if self.occupe:
            return {**self._derniere_position, "perime": True}
        try:
            pos = self._robot.position()
            self._derniere_position = pos
            return pos
        except Exception as e:
            return {"erreur": str(e)}

    def statut(self) -> dict:
        if self.occupe:
            return {**self._dernier_statut, "perime": True}
        try:
            st = self._robot.statut()
            self._dernier_statut = st
            return st
        except Exception as e:
            return {"erreur": str(e)}

    def execution(self) -> dict:
        """État de l'action de fond (programme, init…) : en_cours, erreur, durée, etc."""
        with self._verrou:
            e = dict(self._exec)
        if e["en_cours"] and e["debut"] is not None:
            e["duree_s"] = round(time.time() - e["debut"], 1)
        return e

    # ------------------------------------------------------------------ actions de fond
    @staticmethod
    def _exec_vide() -> dict:
        return {"en_cours": False, "action": None, "programme": None,
                "interrompu": False, "erreur": None, "debut": None, "duree_s": None}

    def _exiger_pret(self) -> None:
        if not self.arme:
            raise PermissionError("robot non armé : armer d'abord (zone dégagée, main sur l'arrêt d'urgence)")
        if self.occupe or self._exec["en_cours"]:
            raise RuntimeError("une action robot est déjà en cours")

    def _lancer_fond(self, action: str, programme: int | None, fn: Callable[[], None]) -> None:
        with self._verrou:
            if self._exec["en_cours"]:
                raise RuntimeError("une action robot est déjà en cours")
            self._exec = {**self._exec_vide(), "en_cours": True, "action": action,
                          "programme": programme, "debut": time.time()}

        def cible() -> None:
            erreur = None
            try:
                fn()
            except Exception as exc:                      # noqa: BLE001
                erreur = str(exc)
            with self._verrou:
                self._exec["en_cours"] = False
                self._exec["erreur"] = erreur
                self._exec["interrompu"] = bool(self._robot.derniere_action_interrompue)
                self._exec["duree_s"] = round(time.time() - self._exec["debut"], 1)

        threading.Thread(target=cible, daemon=True, name=f"robot-{action}").start()

    def initialiser(self) -> None:
        """R0 : initialisation mécanique (le robot bouge vers ses butées). Non bloquant."""
        self._exiger_pret()
        self._lancer_fond("init", None, self._robot.servos_on)

    def selectionner_programme(self, numero: int, attente_s: float = 4.0) -> None:
        """R1 + vérification par B1 (R1 répond de façon intermittente sur le robot réel)."""
        try:
            self._robot.changer_programme(numero)
            return
        except JanomeError as exc:
            erreur = exc
        fin = time.time() + attente_s
        while time.time() < fin:
            st = self._robot.statut()
            if st.get("programme") == numero:
                return
            time.sleep(0.3)
        raise JanomeError(f"programme {numero} non sélectionné (R1 : {erreur})")

    def lancer_programme(self, numero: int) -> None:
        """Sélectionne le programme puis le démarre (R3) dans un thread. Non bloquant.

        Refuse si le robot n'est pas armé, déjà occupé, ou pas en standby.
        Le suivi se fait avec execution() ; l'arrêt avec arreter()."""
        self._exiger_pret()
        st = self._robot.statut()
        self._dernier_statut = st
        self._derniere_position = self._robot.position()   # valeurs affichées pendant l'action
        if st.get("code_etat") != ETAT_STANDBY:
            indice = (" — utiliser POST /robot/annuler pour le ramener au départ"
                      if st.get("code_etat") == ETAT_ARRET_TEMPORAIRE else "")
            raise RuntimeError(f"robot pas en standby : {st.get('etat_nom', st.get('code_etat'))}{indice}")

        def sequence() -> None:
            self.selectionner_programme(numero)
            self._robot.demarrer()

        self._lancer_fond("programme", numero, sequence)

    def annuler_cycle(self) -> None:
        """Après un arrêt (R4), sort de la pause : R3 ramène le robot à son point de départ
        (constaté : pas de reprise de trajectoire). Le robot BOUGE. Non bloquant."""
        self._exiger_pret()
        st = self._robot.statut()
        self._dernier_statut = st
        self._derniere_position = self._robot.position()
        if st.get("code_etat") != ETAT_ARRET_TEMPORAIRE:
            raise RuntimeError(f"robot pas en arrêt temporaire : {st.get('etat_nom', st.get('code_etat'))}")
        self._lancer_fond("annulation", st.get("programme"), self._robot.demarrer)

    def arreter(self) -> None:
        """R4 : arrêt temporaire. Toujours permis. Annule le cycle (le robot repart au départ)."""
        self._robot.arret_temporaire()

    # ------------------------------------------------------------------ déplacements PTP
    def executer_chemin(
        self,
        points: list[tuple[float, float]],
        z_mm: float,
        vitesse_mm_s: float,
        callback: Callable[[int, float, float], None],
        stop_event: threading.Event,
    ) -> None:
        """Point par point en M1. ⚠ Encodage M1 non validé sur le robot réel."""
        for i, (x, y) in enumerate(points):
            if stop_event.is_set():
                break
            self._robot.aller_a(x, y, z_mm)
            callback(i, x, y)

    def arret_urgence(self) -> None:
        try:
            self._robot.arret_temporaire()
        except Exception:
            pass

    def close(self) -> None:
        try:
            self._robot.close()
        except Exception:
            pass
