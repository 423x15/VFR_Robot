"""Plancher : une fois le zéro du plateau mesuré, aucun mouvement commandé par le logiciel ne descend sous le plateau.

Z+ fait descendre. Plateau de test : repère robot = repère plateau (origine 0/0, axes directs), plan Z = 22 mm partout,
sauf `INCLINE` (Z0 = 22 en u = 0, 24 en u = 100 : le plateau DESCEND vers la droite… donc REMONTE vers la gauche).
"""
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))
sys.path.insert(0, str(Path(__file__).parent))

from services.doseur import ServiceDoseur
from services.manuel import BANDE_JOG_MM, ServiceManuel
from services.robot import ServiceRobot
from services.trajectoire import valider_projet
from test_manuel import attendre, sim_jog

COURSE = {"x": [0, 300], "y": [0, 320], "z": [0, 100]}
CALIB = {"origine": [0.0, 0.0], "eu": [1.0, 0.0], "ev": [0.0, 1.0], "largeur_mm": 300.0, "profondeur_mm": 300.0}
PLAT = {"limites_robot": COURSE, "vitesse_approche_mm_s": 30.0,
        "calibration": {**CALIB, "plan_z": {"z0": 22.0, "gu": 0.0, "gv": 0.0}}}
INCLINE = {**PLAT, "calibration": {**CALIB, "plan_z": {"z0": 22.0, "gu": 0.02, "gv": 0.0}}}
SANS_ZERO = {"limites_robot": COURSE, "vitesse_approche_mm_s": 30.0, "calibration": CALIB}


@pytest.fixture
def robot():
    s = ServiceRobot(sim=True)
    sim_jog(s)
    return s


@pytest.fixture
def doseur():
    d = ServiceDoseur(sim=True)
    yield d
    d.fermer()


def manuel_avec(robot, doseur, cfg):
    return ServiceManuel(robot, doseur, delai_garde_s=0.3, config=lambda: cfg)


def placer(robot, x=0.0, y=0.0, z=0.0):
    sim_jog(robot)._position.update({"x": x, "y": y, "z": z})


def z_mm(robot):
    return robot._robot.position()["z_mm"]


# ------------------------------------------------------------------ pas à pas
def test_pas_vers_le_bas_rabote_au_plateau(robot, doseur):
    m = manuel_avec(robot, doseur, PLAT)
    placer(robot, 50, 50, 15.0)
    m.pas("Z", 1, 10)
    assert attendre(lambda: not robot.execution()["en_cours"])
    assert z_mm(robot) == pytest.approx(22.0)
    with pytest.raises(ValueError, match="table"):
        m.pas("Z", 1, 0.1)                                   # déjà au contact : plus rien vers le bas
    m.pas("Z", -1, 1)                                         # remonter reste permis
    assert attendre(lambda: not robot.execution()["en_cours"])
    assert z_mm(robot) == pytest.approx(21.0)


def test_pas_lateral_refuse_si_le_plateau_remonte_sous_la_pointe(robot, doseur):
    m = manuel_avec(robot, doseur, INCLINE)
    placer(robot, 50, 50, 23.0)                               # plateau à 23 en x = 50 : au contact
    with pytest.raises(ValueError, match="table"):
        m.pas("X", -1, 10)                                    # en x = 40 le plateau est à 22,8 : la pointe serait dedans
    m.pas("X", 1, 10)                                         # vers la droite le plateau descend : permis
    assert attendre(lambda: not robot.execution()["en_cours"])


def test_sans_zero_le_pas_garde_la_course(robot, doseur):
    m = manuel_avec(robot, doseur, SANS_ZERO)
    placer(robot, 50, 50, 15.0)
    m.pas("Z", 1, 10)
    assert attendre(lambda: not robot.execution()["en_cours"])
    assert z_mm(robot) == pytest.approx(25.0)


# ------------------------------------------------------------------ JOG continu
def test_jog_vers_le_bas_refuse_pres_du_plateau(robot, doseur):
    m = manuel_avec(robot, doseur, PLAT)
    placer(robot, 50, 50, 22.0 - BANDE_JOG_MM + 0.5)
    with pytest.raises(RuntimeError, match="steps"):
        m.jog("Z", 1, 0)
    m.jog("Z", -1, 0)                                         # vers le haut : permis
    m.arreter()


def test_jog_vers_le_bas_coupe_en_entrant_dans_la_bande(robot, doseur):
    m = manuel_avec(robot, doseur, {**PLAT, "calibration": {**CALIB, "plan_z": {"z0": 23.0, "gu": 0.0, "gv": 0.0}}})
    placer(robot, 50, 50, 0.0)                                # bande à partir de Z = 3
    m.jog("Z", 1, 0)
    fin = time.monotonic() + 3.0
    while m.etat()["jog"] is not None and time.monotonic() < fin:
        m.battement()
        time.sleep(0.05)
    assert m.etat()["jog"] is None
    assert 3.0 - 0.01 <= z_mm(robot) <= 6.0                   # coupé à l'entrée de la bande (1 mm par M5 au simulateur)
    assert "steps" in (m.derniere_erreur or "")
    m.arreter()


def test_sans_zero_jog_rapide_vers_le_bas_refuse_lent_permis(robot, doseur):
    m = manuel_avec(robot, doseur, SANS_ZERO)
    placer(robot, 50, 50, 10.0)
    with pytest.raises(RuntimeError, match="Table zero not set"):
        m.jog("Z", 1, 2)
    m.jog("Z", 1, 0)
    m.arreter()
    m.jog("Z", -1, 2)                                          # monter vite reste permis
    m.arreter()


# ------------------------------------------------------------------ suivi du stylet
def test_suivi_refuse_un_pas_ou_le_plateau_remonte(robot):
    from services import plateau
    placer(robot, 50, 50, 23.0)
    robot.suivi_demarrer()
    with pytest.raises(RuntimeError, match="table"):
        robot.suivi_pas(30.0, 50.0, 30.0, {k: tuple(v) for k, v in COURSE.items()},
                        plancher=lambda x, y: plateau.plancher(INCLINE, x, y))
    robot.suivi_arreter()


# ------------------------------------------------------------------ exécution
def cordon(points, z, **kw):
    return {"type": "cordon", "points": points, "tensions": [3.0] * len(points), "vitesse_mm_s": 20.0, "z_depot_mm": z, **kw}


def test_valider_projet_refuse_un_z_sous_le_plateau():
    assert valider_projet([cordon([(10, 10), (50, 10)], 21.0)], 5.0, PLAT) is None
    erreur = valider_projet([cordon([(10, 10), (50, 10)], 22.5)], 5.0, PLAT)
    assert erreur and "below the table" in erreur
    erreur = valider_projet([cordon([(10, 10), (50, 10)], 21.0, z_mm=[21.0, 22.4])], 5.0, PLAT)
    assert erreur and "below the table" in erreur
    point = {"type": "point", "x": 90, "y": 10, "duree_s": 0.5, "debit_v": 3.0, "z_depot_mm": 23.5}
    assert valider_projet([point], 5.0, INCLINE) is None                         # plateau à 23,8 en x = 90
    assert "below the table" in valider_projet([{**point, "z_depot_mm": 24.0}], 5.0, INCLINE)


def test_jog_lateral_refuse_pres_du_plateau_monter_permis(robot, doseur):
    m = manuel_avec(robot, doseur, INCLINE)
    placer(robot, 50, 50, 22.5)
    with pytest.raises(RuntimeError, match="steps"):
        m.jog("X", 1, 0)
    m.jog("Z", -1, 0)
    m.arreter()
