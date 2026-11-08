"""Tests du service robot (wrapper JanomeEthernet)."""
import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))


def test_executer_chemin_sim_appelle_callback():
    from services.robot import ServiceRobot
    robot = ServiceRobot(sim=True)
    appels = []
    robot.executer_chemin(
        [(10.0, 20.0), (30.0, 40.0)],
        z_mm=5.0,
        vitesse_mm_s=50.0,
        callback=lambda i, x, y: appels.append((i, x, y)),
        stop_event=threading.Event(),
    )
    assert len(appels) == 2
    assert appels[0] == (0, 10.0, 20.0)
    assert appels[1] == (1, 30.0, 40.0)


def test_arret_urgence_ne_leve_pas():
    from services.robot import ServiceRobot
    robot = ServiceRobot(sim=True)
    robot.arret_urgence()


def test_stop_event_coupe_execution():
    from services.robot import ServiceRobot
    robot = ServiceRobot(sim=True)
    stop = threading.Event()
    appels = []

    def cb(i, x, y):
        appels.append(i)
        if i == 0:
            stop.set()

    robot.executer_chemin(
        [(0.0, 0.0), (10.0, 0.0), (20.0, 0.0), (30.0, 0.0)],
        z_mm=5.0,
        vitesse_mm_s=50.0,
        callback=cb,
        stop_event=stop,
    )
    assert len(appels) == 1


def test_statut_retourne_dict():
    from services.robot import ServiceRobot
    robot = ServiceRobot(sim=True)
    s = robot.statut()
    assert isinstance(s, dict)
