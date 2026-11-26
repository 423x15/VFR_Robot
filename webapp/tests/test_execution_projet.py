"""Exécution multi-éléments (plan 4) : points de dosage, liste d'éléments, route. Robot et doseur factices ou simulés."""
import sys
import threading
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

CFG = {
    "z_depot_mm": 56.0, "vitesse_avance_mm_s": 50.0, "vitesse_approche_mm_s": 30.0,
    "limites": {"x_min": 0, "x_max": 400, "y_min": 0, "y_max": 400},
    "simplification_tolerance_mm": 0.5,
    "materiau": {"duree_retrait_s": 0.01, "pause_avant_retrait_s": 0.0, "tension_debit_V": 0.5},
}


class Journal(list):
    """Liste ordonnée des appels robot + doseur."""


class FauxRobot:
    def __init__(self, journal, arreter_pendant=None):
        self.j = journal
        self.arreter_pendant = arreter_pendant

    def deplacer_a(self, x, y, z, vitesse_mm_s, z_en_dernier):
        self.j.append(f"deplacer_a({x:g},{y:g},{z:g},z_en_dernier={z_en_dernier})")

    def retour_position_initiale(self, vitesse=30.0):
        self.j.append("retour_origine")


class FauxDoseur:
    CH_DOSAGE = 1

    def __init__(self, journal, erreur_doser=None):
        self.j = journal
        self.erreur_doser = erreur_doser

    def attendre_suckback(self, plafond_s=5.0): self.j.append("attendre_suckback")
    def regler_debit(self, v): self.j.append(f"regler_debit({v:g})")

    def doser(self, duree):
        if self.erreur_doser:
            raise self.erreur_doser
        self.j.append(f"doser({duree:g})")

    def couper_dosage(self): self.j.append("couper_dosage")
    def retraire(self, duree): self.j.append(f"retraire({duree:g})")
    def arret_urgence(self): self.j.append("arret_urgence")


# ---------------------------------------------------------------- Tâche 1 : point de dosage

def _point(j, stop=None, sans_dosage=False, doseur=None):
    from services.trajectoire import executer_point
    executer_point(10.0, 20.0, 0.05, 3.0, 56.0, 46.0, FauxRobot(j), doseur or FauxDoseur(j), CFG,
                   stop or threading.Event(), sans_dosage)


def test_point_sequence_complete():
    j = Journal(); _point(j)
    assert j == ["deplacer_a(10,20,46,z_en_dernier=False)", "deplacer_a(10,20,56,z_en_dernier=True)",
                 "attendre_suckback", "regler_debit(3)", "doser(0.05)", "couper_dosage", "retraire(0.01)",
                 "regler_debit(0.5)", "deplacer_a(10,20,46,z_en_dernier=False)"]


def test_point_a_blanc_ne_dose_pas():
    j = Journal(); _point(j, sans_dosage=True)
    assert j == ["deplacer_a(10,20,46,z_en_dernier=False)", "deplacer_a(10,20,56,z_en_dernier=True)",
                 "deplacer_a(10,20,46,z_en_dernier=False)"]


def test_point_arret_deja_demande_ne_fait_rien():
    j = Journal(); stop = threading.Event(); stop.set()
    _point(j, stop=stop)
    assert j == []


def test_point_arret_pendant_le_dosage_coupe_et_ne_remonte_pas():
    from services.trajectoire import executer_point
    j = Journal(); stop = threading.Event()
    threading.Timer(0.05, stop.set).start()
    executer_point(10.0, 20.0, 5.0, 3.0, 56.0, 46.0, FauxRobot(j), FauxDoseur(j), CFG, stop, False)
    assert "couper_dosage" in j
    assert not any(a.startswith("retraire") for a in j)
    assert j[-1] == "couper_dosage"


def test_point_defaut_doseur_coupe_puis_remonte_l_erreur():
    from services.doseur import DefautDoseur
    j = Journal()
    with pytest.raises(DefautDoseur):
        _point(j, doseur=FauxDoseur(j, erreur_doser=DefautDoseur("DI2")))
    assert "couper_dosage" in j and not any(a.startswith("retraire") for a in j)


def test_service_robot_deplacer_a_en_simulation():
    from services.robot import ServiceRobot
    r = ServiceRobot(sim=True)
    r.deplacer_a(10.0, 20.0, 5.0, 30.0, z_en_dernier=False)
    p = r.position()
    assert (p["x_mm"], p["y_mm"], p["z_mm"]) == (10.0, 20.0, 5.0)
