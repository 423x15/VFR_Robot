"""Estimation APPROXIMATIVE de la tension de débit d'un cordon (hypothèse de linéarité de l'EC200 2.0, non vérifiée par un
essai : à régler à la balance). Sert surtout de garde-fou : cordon trop gros pour le stylo, ou sous le débit minimal régulé.

Un cordon rond de diamètre d à la vitesse v demande π (d/2)² · v (mm³/s = µl/s) ; la tension vaut 10 · requis / Q_max.
Q_max (ml/min, à 10 V) et le minimum régulé viennent de `config["doseur"]` ; aucun modèle de stylo n'est codé ici.
"""
from __future__ import annotations

import math

from serveur_mcp.erreurs import ErreurMCP


def _positif(v, nom: str) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v <= 0:
        raise ErreurMCP(f"“{nom}” must be a number greater than 0.")
    return float(v)


def debit_requis_ul_s(diametre_mm: float, vitesse_mm_s: float) -> float:
    d, v = _positif(diametre_mm, "diameter_mm"), _positif(vitesse_mm_s, "speed_mm_s")
    return math.pi * (d / 2) ** 2 * v


def estimer_tension(diametre_mm: float, vitesse_mm_s: float, doseur: dict) -> dict:
    requis = debit_requis_ul_s(diametre_mm, vitesse_mm_s)
    maxi = (doseur or {}).get("debit_max_ml_min")
    if maxi is None:
        raise ErreurMCP("Set the maximum flow first (config: doseur.debit_max_ml_min).")
    max_ul_s = _positif(maxi, "doseur.debit_max_ml_min") * 1000 / 60
    tension = 10 * requis / max_ul_s
    section = math.pi * (_positif(diametre_mm, "diameter_mm") / 2) ** 2
    avertissements = []
    if tension > 10:
        avertissements.append(f"Required flow ({requis:.2f} µl/s) is above the dispenser's maximum flow "
                              f"({max_ul_s:.2f} µl/s): reduce the speed to {max_ul_s / section:.2f} mm/s or use a bigger dispenser.")
    mini = (doseur or {}).get("debit_min_ml_min")
    if mini is not None and requis < _positif(mini, "doseur.debit_min_ml_min") * 1000 / 60:
        avertissements.append("Required flow is below the minimum regulated flow of the dispenser: the result will not be reliable.")
    return {"estimate": True, "debit_requis_ul_s": requis, "debit_max_ul_s": max_ul_s, "tension_v": tension,
            "faisable": tension <= 10, "vitesse_max_mm_s": max_ul_s / section, "avertissements": avertissements}
