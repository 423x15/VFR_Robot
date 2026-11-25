"""Détection du défaut du plug'n'dose (ancien modèle) : la sortie défaut (fil rose, DI2 du relais) clignote à 0,5 s.

Règle de sécurité n°6 de banc-dosage/CLAUDE.md : lire DI2 toutes les 100-200 ms ; plusieurs changements d'état en
~1,5 s = défaut -> arrêt immédiat de tout. Le défaut est VERROUILLÉ jusqu'à acquittement par l'opérateur, et
l'acquittement est refusé tant que DI2 clignote encore.
Attention : cette logique vaut pour l'ancien plug'n'dose. Le contrôleur EC200 2.0 signale un défaut par un niveau
(pas un clignotement) : à ne pas confondre.
"""
from __future__ import annotations

import threading
import time
from collections import deque
from typing import Callable

FENETRE_S = 1.5
CHANGEMENTS_MIN = 2           # un clignotement à 0,5 s donne 3 changements en 1,5 s
PERIODE_LECTURE_S = 0.15      # 100-200 ms


class DetecteurClignotement:
    def __init__(self, fenetre_s: float = FENETRE_S, changements_min: int = CHANGEMENTS_MIN):
        self._fenetre_s = fenetre_s
        self._changements_min = changements_min
        self._dernier: bool | None = None
        self._changements: deque[float] = deque()

    def _purger(self, t: float) -> None:
        while self._changements and t - self._changements[0] > self._fenetre_s:
            self._changements.popleft()

    def changements_recents(self, t: float) -> int:
        self._purger(t)
        return len(self._changements)

    def ajouter(self, t: float, etat: bool) -> bool:
        """Enregistre une lecture ; True si le signal clignote (assez de changements dans la fenêtre)."""
        if self._dernier is not None and etat != self._dernier:
            self._changements.append(t)
        self._dernier = etat
        return self.changements_recents(t) >= self._changements_min


class SurveillanceDefaut:
    def __init__(self, lire: Callable[[], bool], horloge: Callable[[], float] = time.monotonic,
                 on_defaut: Callable[[str], None] | None = None, periode_s: float = PERIODE_LECTURE_S):
        self._lire = lire
        self._horloge = horloge
        self._on_defaut = on_defaut
        self._periode_s = periode_s
        self._detecteur = DetecteurClignotement()
        self._verrou = threading.Lock()
        self.defaut_actif = False
        self.detail: str | None = None
        self._arret = threading.Event()
        self._thread: threading.Thread | None = None

    def pas(self) -> None:
        """Une lecture de DI2. Une lecture en échec est ignorée (le signal n'est pas interprété)."""
        try:
            etat = bool(self._lire())
        except Exception:                                                  # noqa: BLE001
            return
        maintenant = self._horloge()
        with self._verrou:
            clignote = self._detecteur.ajouter(maintenant, etat)
            if not clignote or self.defaut_actif:
                return
            self.defaut_actif = True
            self.detail = (f"défaut du plug'n'dose : DI2 clignote ({self._detecteur.changements_recents(maintenant)} "
                           f"changements en {FENETRE_S:.1f} s) — arrêt de tout")
            detail = self.detail
        if self._on_defaut is not None:
            self._on_defaut(detail)

    def acquitter(self) -> None:
        with self._verrou:
            if not self.defaut_actif:
                return
            n = self._detecteur.changements_recents(self._horloge())
            if n > 0:
                raise RuntimeError(f"DI2 clignote encore ({n} changement(s) récent(s)) : le doseur signale toujours "
                                   "un défaut — vérifier le fluide et le câble du moteur, couper l'alimentation si besoin")
            self.defaut_actif = False
            self.detail = None

    # ------------------------------------------------------------------ thread
    def demarrer(self) -> None:
        if self.thread_vivant:
            return
        self._arret.clear()
        self._thread = threading.Thread(target=self._boucle, daemon=True, name="surveillance-di2")
        self._thread.start()

    def _boucle(self) -> None:
        while not self._arret.wait(self._periode_s):
            self.pas()

    def arreter(self) -> None:
        self._arret.set()
        if self._thread is not None:
            self._thread.join(timeout=1.0)

    @property
    def thread_vivant(self) -> bool:
        return self._thread is not None and self._thread.is_alive()
