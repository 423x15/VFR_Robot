"""Forme de l'aiguille (pur) : de bas en haut aiguille, cône, corps du doseur, tout rond et centré sur la pointe.

La même forme sert au dessin à l'écran et aux refus de collision. Les valeurs par défaut sont fictives.
"""
from __future__ import annotations

import hashlib
import json
import math
from dataclasses import asdict, dataclass, fields

JEU_MM = 0.5                    # jeu radial autour du cône et du corps
TRANCHE_MM = 1.0
CONE = "the needle cone would hit the part"
CORPS = "the dispenser body would hit the part"


@dataclass(frozen=True)
class Aiguille:
    diametre_mm: float = 1.0
    longueur_mm: float = 10.0
    cone_bas_mm: float = 10.0
    cone_haut_mm: float = 10.0
    cone_longueur_mm: float = 0.0
    corps_mm: float = 10.0          # corps du doseur et tout ce qui est au-dessus (hauteur sans limite)

    @property
    def rayon_pointe(self) -> float:
        return self.diametre_mm / 2

    def paliers(self) -> list[tuple[float, float, str]]:
        """(hauteur de départ au-dessus de la pointe, rayon avec jeu, raison du refus), de bas en haut. Chaque tranche
        du cône prend son plus grand rayon (le haut) dès sa plus petite hauteur : prudent."""
        sortie = []
        if self.cone_longueur_mm > 0:
            n = math.ceil(self.cone_longueur_mm / TRANCHE_MM - 1e-9)
            for k in range(n):
                haut = self.cone_bas_mm + (self.cone_haut_mm - self.cone_bas_mm) * (k + 1) / n
                sortie.append((self.longueur_mm + k * self.cone_longueur_mm / n, haut / 2 + JEU_MM, CONE))
        sortie.append((self.longueur_mm + self.cone_longueur_mm, self.corps_mm / 2 + JEU_MM, CORPS))
        return sortie


DEFAUT = Aiguille()
_BORNES = {"diametre_mm": ("Needle diameter", 0.1), "longueur_mm": ("Needle length", 0.0),
           "cone_bas_mm": ("Cone bottom diameter", 0.1), "cone_haut_mm": ("Cone top diameter", 0.1),
           "cone_longueur_mm": ("Cone length", 0.0), "corps_mm": ("Dispenser body diameter", 0.1)}
_MAXI = 150.0


def valider(d: dict) -> Aiguille:
    """Forme vérifiée ; `ValueError` (message affiché) sinon."""
    if not isinstance(d, dict):
        raise ValueError("The needle description is missing.")
    valeurs = {}
    for champ in fields(Aiguille):
        nom, mini = _BORNES[champ.name]
        v = d.get(champ.name)
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not mini <= v <= _MAXI:
            raise ValueError(f"{nom} must be between {mini:g} and {_MAXI:g} mm.")
        valeurs[champ.name] = float(v)
    if valeurs["cone_haut_mm"] < valeurs["cone_bas_mm"]:
        raise ValueError("Cone top diameter must not be smaller than the bottom diameter.")
    return Aiguille(**valeurs)


def depuis_config(cfg: dict) -> tuple[Aiguille, bool]:
    """(forme, enregistrée ?) : une description absente ou abîmée vaut « jamais enregistrée »."""
    try:
        return valider(cfg.get("aiguille")), True
    except ValueError:
        return DEFAUT, False


def empreinte(a: Aiguille) -> str:
    return hashlib.sha256(json.dumps(asdict(a), sort_keys=True).encode()).hexdigest()[:16]
