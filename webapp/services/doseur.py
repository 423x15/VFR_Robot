"""Service doseur — wrapping des pilotes banc-dosage pour la webapp.

Gère une instance unique du bus Modbus et des deux pilotes (RelayD + AoB).
Toutes les règles de sécurité de banc-dosage/CLAUDE.md s'appliquent ici.
"""
from __future__ import annotations

import threading
import time
from contextlib import contextmanager
from typing import Callable

from banc.modbus_rtu import ModbusRTU
from banc.relay_d import InterlockRelais, RelayD
from banc.ao_b import AoB
from banc.simulation import FauxRelayD, FauxAoB


# Suck-back : à chaque fin de dosage le contrôleur retire lui-même un peu de matière (temps t_R). Relancer un
# dosage pendant ce temps est INTERDIT (manuel eco-CONTROL EC200 2.0 §8.3.2 : attente minimale = 150 ms + t_R,
# avec t_R = quantité de retour / vitesse de retour ; sinon défaut du contrôleur). t_R est un réglage du contrôleur,
# donné par la config (`suckback_t_r_s`) ; la marge de 150 ms est en dur.
MARGE_SUCKBACK_S = 0.150
SUCKBACK_T_R_DEFAUT_S = 0.25
# Pause minimale entre la fin du dosage et le retrait : 20 ms (eco-PEN XS 180), 30 ms (300/330/450), 70 ms (600/700).
# La taille n'étant pas connue du service, on prend la plus grande.
PAUSE_MIN_RETRAIT_S = 0.070


class SuckbackEnCours(RuntimeError):
    """Un dosage a été demandé pendant le suck-back du dosage précédent."""

    def __init__(self, reste_s: float):
        self.reste_s = reste_s
        super().__init__(f"suck-back en cours : attendre encore {reste_s:.2f} s avant de relancer un dosage")


class LiaisonDoseurPerdue(RuntimeError):
    """Le port série du doseur ne répond plus (adaptateur USB débranché ou réinitialisé, port pris par un autre logiciel)."""


class DefautDoseur(RuntimeError):
    """Le plug'n'dose signale un défaut (DI2 clignote) : tout dosage est verrouillé jusqu'à l'acquittement."""


class ServiceDoseur:
    CH_DOSAGE = 1
    CH_RETRAIT = 2
    DI_DEFAUT = 2         # DI2 : sortie défaut du plug'n'dose (fil rose), clignote à 0,5 s
    AO_DEBIT = 5          # consigne de débit sur la voie AO5 : c'est elle qui fait tourner le doseur (confirmé au banc)

    def __init__(self, port: str | None = None, adresse_relay: int = 1,
                 adresse_ao: int = 2, sim: bool = False,
                 suckback_t_r_s: float = SUCKBACK_T_R_DEFAUT_S,
                 horloge: Callable[[], float] = time.monotonic,
                 dormir: Callable[[float], None] = time.sleep):
        self.simule = bool(sim)
        # « vérifier puis agir » (dosage, retrait, arrêt) d'un seul tenant : ces appels viennent de plusieurs fils
        # (cordon, ARRÊT, surveillance DI2, manuel). Non réentrant : aucune méthode qui le prend n'en appelle une autre qui le prend.
        self._verrou = threading.Lock()
        self.port: str | None = None if sim else port   # port série réellement utilisé (None en simulation)
        self.debit_v: float | None = None        # dernière consigne écrite (lue par /api/etat sans toucher au bus)
        self._t_r_s = float(suckback_t_r_s)
        self._horloge = horloge
        self._dormir = dormir
        self._dosage_jusqua: float | None = None   # instant où le dernier flash de dosage prend fin
        self.surveillance = None                   # SurveillanceDefaut (voir demarrer_surveillance)
        self._on_defaut: Callable[[str], None] | None = None
        self.liaison_perdue: str | None = None     # message tant que le dernier accès au bus a échoué (OSError)
        if sim:
            bus_relay = ModbusRTU(ser=FauxRelayD(adresse_relay))
            bus_ao   = ModbusRTU(ser=FauxAoB(adresse_ao))
        else:
            if port is None:
                raise ValueError("port required in real hardware mode")
            bus_relay = bus_ao = ModbusRTU(port)

        self._bus_relay = bus_relay
        self._bus_ao    = bus_ao
        # dosage (CH1) et retrait (CH2) ne sont JAMAIS fermés en même temps : verrou dans le pilote du relais
        self.relay = RelayD(bus_relay, adresse=adresse_relay,
                            exclusifs=((self.CH_DOSAGE, self.CH_RETRAIT),))
        self.ao    = AoB(bus_ao,   adresse=adresse_ao)

    @contextmanager
    def _liaison(self):
        """Tout accès au bus passe ici : une erreur système (OSError dont `serial.SerialException`, ex. « WriteFile failed,
        accès refusé » quand l'adaptateur USB a été débranché ou réinitialisé) est mémorisée et relevée en message clair ;
        un accès réussi efface la perte. Les autres erreurs (Modbus…) ne sont pas une perte de liaison."""
        try:
            yield
        except OSError as exc:
            self.liaison_perdue = (f"Dispenser link lost ({self.port or 'serial port'}): {exc}. The USB adapter was probably "
                                   "unplugged or reset, or another program uses the port: Reconnect the dispenser in "
                                   "Bench › Start-up.")
            raise LiaisonDoseurPerdue(self.liaison_perdue) from exc
        else:
            self.liaison_perdue = None

    def etat_liaison(self) -> dict:
        return {"perdue": self.liaison_perdue is not None, "detail": self.liaison_perdue}

    def etat(self) -> dict:
        return {
            "relais": self.relay.relais(),
            "entrees": self.relay.entrees(),
            "ao_debit_v": self.ao.lire(self.AO_DEBIT),
            "defaut": self.defaut_actif,
            "defaut_detail": self.defaut_detail,
        }

    def regler_debit(self, tension_v: float) -> None:
        with self._liaison():
            self.ao.ecrire(self.AO_DEBIT, tension_v)
        self.debit_v = float(tension_v)

    # ------------------------------------------------------------------ dosage et suck-back
    @property
    def delai_suckback_s(self) -> float:
        """Attente minimale entre la fin d'un dosage et le suivant : 150 ms + t_R."""
        return MARGE_SUCKBACK_S + self._t_r_s

    @property
    def dosage_en_cours(self) -> bool:
        """Un flash de dosage n'est pas encore terminé (ne lit pas le bus)."""
        return self._dosage_jusqua is not None and self._horloge() < self._dosage_jusqua

    def _reste_suckback_s(self) -> float:
        """Temps restant avant de pouvoir (re)lancer un dosage ; 0 si libre ou si un flash est encore en cours
        (le renouveler n'est pas un nouveau dosage)."""
        if self._dosage_jusqua is None:
            return 0.0
        maintenant = self._horloge()
        if maintenant < self._dosage_jusqua:
            return 0.0
        return max(0.0, self._dosage_jusqua + self.delai_suckback_s - maintenant)

    # ------------------------------------------------------------------ défaut (DI2)
    def demarrer_surveillance(self, on_defaut: Callable[[str], None] | None = None,
                              periode_s: float = 0.15, thread: bool = True) -> None:
        """Surveille DI2 (clignotement = défaut) : à la détection, tout est coupé (`arret_urgence`), le dosage est
        verrouillé jusqu'à `acquitter_defaut()` et `on_defaut(detail)` est appelé (ex. pour arrêter le robot)."""
        from services.defaut import SurveillanceDefaut
        if self.surveillance is not None:
            self.surveillance.arreter()
        self._on_defaut = on_defaut
        self.surveillance = SurveillanceDefaut(
            lire=self._lire_defaut, horloge=self._horloge,
            on_defaut=self._sur_defaut, periode_s=periode_s)
        if thread:
            self.surveillance.demarrer()

    def _lire_defaut(self) -> bool:
        with self._liaison():
            return self.relay.entrees()[self.DI_DEFAUT - 1]

    def _sur_defaut(self, detail: str) -> None:
        try:
            self.arret_urgence()
        finally:
            if self._on_defaut is not None:
                self._on_defaut(detail)

    @property
    def defaut_actif(self) -> bool:
        return self.surveillance is not None and self.surveillance.defaut_actif

    @property
    def defaut_detail(self) -> str | None:
        return self.surveillance.detail if self.surveillance is not None else None

    def acquitter_defaut(self) -> None:
        """Lève le verrou de défaut ; `RuntimeError` si DI2 clignote encore."""
        if self.surveillance is not None:
            self.surveillance.acquitter()

    def verifier_pret_a_doser(self) -> None:
        """`DefautDoseur` si un défaut est verrouillé ; `SuckbackEnCours` si le suck-back du dosage précédent n'est
        pas fini. À appeler AVANT de toucher à la consigne de débit."""
        if self.defaut_actif:
            raise DefautDoseur(self.defaut_detail)
        reste = self._reste_suckback_s()
        if reste > 0:
            raise SuckbackEnCours(reste)

    def attendre_suckback(self, plafond_s: float = 5.0) -> None:
        """Attend la fin du suck-back en cours (cordon automatique). `SuckbackEnCours` si l'attente dépasse `plafond_s`."""
        reste = self._reste_suckback_s()
        if reste > plafond_s:
            raise SuckbackEnCours(reste)
        if reste > 0:
            self._dormir(reste)

    def _marquer_fin_dosage(self) -> None:
        maintenant = self._horloge()
        if self._dosage_jusqua is not None and self._dosage_jusqua > maintenant:
            self._dosage_jusqua = maintenant

    def doser(self, duree_s: float) -> None:
        with self._verrou:
            self.verifier_pret_a_doser()
            with self._liaison():
                self.relay.flash_on(self.CH_DOSAGE, duree_s)
            self._dosage_jusqua = self._horloge() + duree_s

    def couper_dosage(self) -> None:
        """Ouvre le relais de dosage : le suck-back du contrôleur démarre à cet instant."""
        with self._verrou:
            with self._liaison():
                self.relay.eteindre(self.CH_DOSAGE)
            self._marquer_fin_dosage()

    def retraire(self, duree_s: float) -> None:
        """Retrait : refusé (`InterlockRelais`) si le dosage est fermé ; attend la pause minimale après la fin
        d'un dosage."""
        with self._verrou:
            if self._dosage_jusqua is not None:
                maintenant = self._horloge()
                reste = self._dosage_jusqua + PAUSE_MIN_RETRAIT_S - maintenant
                if self._dosage_jusqua <= maintenant and reste > 0:
                    self._dormir(reste)
            with self._liaison():
                self.relay.flash_on(self.CH_RETRAIT, duree_s)

    def arret_urgence(self) -> None:
        with self._verrou:
            self.relay.tout_eteindre()
            self._marquer_fin_dosage()
            self.ao.tout_a_zero()

    def fermer(self) -> None:
        if self.surveillance is not None:
            self.surveillance.arreter()
        self.arret_urgence()
        self._bus_relay.close()
        if self._bus_ao is not self._bus_relay:
            self._bus_ao.close()
