"""GET /api/etat : état global (robot, doseur, cordon, PIN) pour la barre du haut du nouveau front.

Lecture seule : ne déclenche aucune commande qui bouge le robot et n'écrit rien sur le doseur. Chaque source est lue
dans son propre `try` : si elle est absente ou répond mal, on renvoie « inconnu » (None/False), jamais une erreur HTTP,
pour que la barre du haut reste affichable.
"""
from __future__ import annotations

from fastapi import APIRouter

from api import auth
from api import doseur as api_doseur
from api import robot as api_robot
from api import trajectoire

router = APIRouter()

_CLES_POSITION = ("x_mm", "y_mm", "z_mm")


def _position(service) -> dict | None:
    try:
        pos = service.position()
        if all(isinstance(pos.get(c), (int, float)) for c in _CLES_POSITION):
            return {c: float(pos[c]) for c in _CLES_POSITION}
    except Exception:
        pass
    return None


def _robot() -> dict:
    s = api_robot._service
    if s is None:
        return {"connecte": False, "arme": False, "position": None, "execution": None}
    try:
        arme = bool(s.arme)
    except Exception:
        arme = False
    execution = None
    try:
        e = s.execution()
        execution = e.get("action") if e.get("en_cours") else None
    except Exception:
        pass
    return {"connecte": True, "arme": arme, "position": _position(s), "execution": execution}


def _doseur() -> dict:
    d = api_doseur._doseur
    if d is None:
        return {"connecte": False, "defaut": False, "debit_v": None}
    defaut, debit = False, None
    try:
        defaut = bool(d.defaut_actif)
    except Exception:
        pass
    try:
        debit = float(d.ao.lire(d.AO_DEBIT))
    except Exception:
        pass
    return {"connecte": True, "defaut": defaut, "debit_v": debit}


@router.get("/etat")
def etat() -> dict:
    return {
        "robot": _robot(),
        "doseur": _doseur(),
        "cordon_en_cours": bool(trajectoire._en_cours),
        "pin_actif": auth.actif(),
    }
