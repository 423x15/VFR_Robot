"""Service robot — wrapper JanomeEthernet pour la webapp.

En mode sim=True : utilise FauxJanomeEthernet, mouvements_autorises=True.
En mode matériel : JanomeEthernet(ip=...), opérateur doit avoir armé le robot
via robot_console.py avant de lancer la webapp.
"""
from __future__ import annotations

import sys
import threading
from pathlib import Path
from typing import Callable

sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))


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

    def executer_chemin(
        self,
        points: list[tuple[float, float]],
        z_mm: float,
        vitesse_mm_s: float,
        callback: Callable[[int, float, float], None],
        stop_event: threading.Event,
    ) -> None:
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

    def position(self) -> dict:
        try:
            return self._robot.position()
        except Exception as e:
            return {"erreur": str(e)}

    def statut(self) -> dict:
        try:
            return self._robot.statut()
        except Exception as e:
            return {"erreur": str(e)}

    def close(self) -> None:
        try:
            self._robot.close()
        except Exception:
            pass
