"""Un doseur qui ne répond plus ne doit jamais donner un tracé « réussi »."""
import threading
import time

from services.config import _DEFAUTS
from services.trajectoire import executer_cordon

CFG = {**_DEFAUTS, "calibration": None, "pre_dosage_s": 0.0,
       "materiau": {**_DEFAUTS["materiau"], "pre_dosage_s": 0.0, "pause_avant_retrait_s": 0.0}}


class Relais:
    def relais(self):
        return [False] * 8


class Doseur:
    """Doseur factice : `pannes` = {nom de méthode: numéros d'appel (à partir de 1) qui échouent}."""
    CH_DOSAGE = 1
    relay = Relais()

    def __init__(self, **pannes):
        self.pannes = pannes
        self.appels: dict[str, list] = {}

    def _appel(self, nom, valeur=None):
        liste = self.appels.setdefault(nom, [])
        liste.append(valeur)
        if len(liste) in self.pannes.get(nom, ()):
            raise OSError("RS485 bus silent")

    def attendre_suckback(self): pass
    def doser(self, duree): self._appel("doser", duree)
    def regler_debit(self, v): self._appel("regler_debit", v)
    def couper_dosage(self): self._appel("couper_dosage")
    def retraire(self, duree): self._appel("retraire", duree)
    def arret_urgence(self): self._appel("arret_urgence")


class Robot:
    """Tracé de `duree_s` qui publie des positions, et s'interrompt si on l'arrête."""

    def __init__(self, duree_s=1.5):
        self.duree_s = duree_s
        self.arrets = 0
        self.retours = 0

    def executer_chemin(self, points, z_mm, vitesse_mm_s, callback, stop_event, au_depart=None, progression=None, **kw):
        au_depart()
        fin = time.monotonic() + self.duree_s
        while time.monotonic() < fin and not stop_event.is_set():
            progression(*points[0])
            time.sleep(0.05)

    def arret_urgence(self): self.arrets += 1
    def retour_position_initiale(self, v): self.retours += 1


def lancer(doseur, robot, tensions=None):
    fins, erreurs, arret = [], [], threading.Event()
    executer_cordon([(10.0, 10.0), (60.0, 10.0)], robot, doseur, CFG, on_point=lambda *a: None,
                    on_fin=lambda: fins.append(1), on_erreur=erreurs.append, stop_event=arret, tensions=tensions)
    return fins, erreurs, arret


def test_dosage_qui_ne_se_renouvelle_plus_arrete_le_robot_et_signale():
    doseur, robot = Doseur(doser=range(2, 100)), Robot(duree_s=5.0)
    debut = time.monotonic()
    fins, erreurs, _ = lancer(doseur, robot)
    assert time.monotonic() - debut < 3.0                      # le robot ne finit pas son tracé à sec
    assert robot.arrets == 1 and robot.retours == 0
    assert fins == [] and len(erreurs) == 1
    assert "dispensing" in erreurs[0] and "RS485 bus silent" in erreurs[0]
    assert doseur.appels["couper_dosage"]


def test_un_seul_renouvellement_rate_est_tolere():
    """Le flash dure 0,6 s et se renouvelle toutes les 0,25 s : une lecture ratée ne coupe pas le cordon."""
    doseur, robot = Doseur(doser=(2,)), Robot()
    fins, erreurs, _ = lancer(doseur, robot)
    assert fins == [1] and erreurs == [] and robot.arrets == 0


def test_retrait_en_echec_n_est_pas_une_reussite():
    doseur, robot = Doseur(retraire=(1,)), Robot(duree_s=0.3)
    fins, erreurs, _ = lancer(doseur, robot)
    assert fins == [] and robot.retours == 0
    assert len(erreurs) == 1 and "suck-back" in erreurs[0]


def test_consigne_de_debit_ratee_est_renvoyee():
    doseur, robot = Doseur(regler_debit=(2,)), Robot(duree_s=0.4)

    def deux_positions(points, z_mm, vitesse_mm_s, callback, stop_event, au_depart=None, progression=None, **kw):
        au_depart()                                             # 1er appel : consigne de départ (2 V)
        progression(*points[-1])                                # 2e appel : 8 V, échoue
        progression(*points[-1])                                # 8 V doit être renvoyé

    robot.executer_chemin = deux_positions
    fins, erreurs, _ = lancer(doseur, robot, tensions=[2.0, 8.0])
    assert doseur.appels["regler_debit"][:3] == [2.0, 8.0, 8.0]
    assert fins == [1] and erreurs == []


def test_consigne_de_debit_toujours_en_echec_arrete_le_robot():
    doseur, robot = Doseur(regler_debit=range(2, 100)), Robot(duree_s=5.0)

    def balayage(points, z_mm, vitesse_mm_s, callback, stop_event, au_depart=None, progression=None, **kw):
        au_depart()
        for _ in range(20):
            if stop_event.is_set():
                return
            progression(*points[-1])

    robot.executer_chemin = balayage
    fins, erreurs, _ = lancer(doseur, robot, tensions=[2.0, 8.0])
    assert fins == [] and robot.arrets == 1
    assert len(erreurs) == 1 and "flow setpoint" in erreurs[0]


def test_consigne_de_depart_en_echec_empeche_de_doser():
    doseur, robot = Doseur(regler_debit=(1,)), Robot()
    fins, erreurs, _ = lancer(doseur, robot, tensions=[2.0, 8.0])
    assert fins == [] and "doser" not in doseur.appels and len(erreurs) == 1
