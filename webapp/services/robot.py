"""Service robot — stub en attente des manuels Janome.

Toutes les méthodes lèvent NotImplementedError.
À implémenter quand External Control I et II sont disponibles.
"""
from __future__ import annotations


class ServiceRobot:
    def __init__(self, port: str | None = None, sim: bool = False):
        raise NotImplementedError(
            "Pilote robot non implémenté — manuels External Control I et II requis."
        )

    def etat(self) -> dict:
        raise NotImplementedError

    def aller_a(self, x: float, y: float, z: float) -> None:
        raise NotImplementedError

    def home(self) -> None:
        raise NotImplementedError

    def executer_chemin(self, points: list[tuple[float, float, float]]) -> None:
        raise NotImplementedError

    def fermer(self) -> None:
        raise NotImplementedError
