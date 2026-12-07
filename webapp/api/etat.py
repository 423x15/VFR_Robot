"""GET /api/etat : état global (robot, doseur, cordon, PIN) pour la barre du haut du nouveau front.

Lecture seule et JAMAIS bloquante : ne déclenche aucune commande qui bouge le robot, n'écrit rien sur le doseur et ne
lit pas le bus RS485 (la consigne de débit est la dernière écrite, gardée en mémoire par le service). La position du
robot est lue en tâche de fond (une seule lecture à la fois, au plus toutes les 0,5 s) : un robot muet ne peut donc
pas empiler des requêtes derrière /api/etat, ni retarder la requête ARRÊT du navigateur. Chaque source est lue dans
son propre `try` : absente ou en panne -> « inconnu » (None/False), jamais une erreur HTTP.
"""
from __future__ import annotations

import threading
import time

from fastapi import APIRouter

from api import auth
from api import doseur as api_doseur
from api import robot as api_robot
from api import trajectoire

router = APIRouter()
# Version du contrat entre la page et le serveur : à augmenter quand le front dépend d'une route ou d'un champ nouveau. Le front
# compare (front/js/version.js) et affiche « server out of date » : un serveur lancé avant une mise à jour ignorerait en silence
# les champs nouveaux (vu le 2026-12-07 : « Check with robot » qui ne bougeait pas, sans message).
VERSION_API = 2

_CLES_POSITION = ("x_mm", "y_mm", "z_mm")
PERIODE_LECTURE_S = 0.5        # intervalle minimal entre deux lectures de position
PEREMPTION_S = 3.0             # au-delà, la position n'est plus affichée
ATTENTE_PREMIERE_LECTURE_S = 0.3

_verrou = threading.Lock()
_cache: dict = {"service": None, "pos": None, "t": 0.0, "lecture": None}


def _position_brute(service) -> dict | None:
    try:
        pos = service.position()
        if all(isinstance(pos.get(c), (int, float)) for c in _CLES_POSITION):
            return {c: float(pos[c]) for c in _CLES_POSITION}
    except Exception:
        pass
    return None


def _lire_en_fond(service) -> None:
    pos = _position_brute(service)
    with _verrou:
        if _cache["service"] is service:
            _cache["pos"], _cache["t"], _cache["lecture"] = pos, time.monotonic(), None


def _position(service) -> dict | None:
    nouveau = None
    with _verrou:
        if _cache["service"] is not service:
            _cache.update(service=service, pos=None, t=0.0, lecture=None)
        if _cache["lecture"] is None and time.monotonic() - _cache["t"] >= PERIODE_LECTURE_S:
            nouveau = threading.Thread(target=_lire_en_fond, args=(service,), daemon=True)
            _cache["lecture"] = nouveau
            nouveau.start()
        jamais_lue = _cache["t"] == 0.0
    if nouveau is not None and jamais_lue:
        nouveau.join(ATTENTE_PREMIERE_LECTURE_S)      # première lecture : on laisse une courte chance de répondre
    with _verrou:
        pos, age = _cache["pos"], time.monotonic() - _cache["t"]
    return pos if pos is not None and age < PEREMPTION_S else None


def _robot() -> dict:
    s = api_robot._service
    if s is None:
        return {"connecte": False, "arme": False, "simule": False, "position": None, "execution": None}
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
    return {"connecte": True, "arme": arme, "simule": bool(getattr(s, "simule", False)),
            "position": _position(s), "execution": execution}


def _doseur() -> dict:
    d = api_doseur._doseur
    if d is None:
        return {"connecte": False, "defaut": False, "simule": False, "debit_v": None, "port": None}
    defaut = False
    try:
        defaut = bool(d.defaut_actif)
    except Exception:
        pass
    perdue = getattr(d, "liaison_perdue", None)          # port série muet (adaptateur débranché/réinitialisé)
    return {"connecte": perdue is None, "liaison_perdue": perdue, "defaut": defaut,
            "simule": bool(getattr(d, "simule", False)),
            "debit_v": getattr(d, "debit_v", None), "port": getattr(d, "port", None)}


@router.get("/etat")
def etat() -> dict:
    return {
        "robot": _robot(),
        "doseur": _doseur(),
        "cordon_en_cours": bool(trajectoire._en_cours),
        # le fil d'exécution peut survivre quelques secondes à ARRÊT (le robot répond à R4 en ~6 s) : pas de nouveau lancement
        "cordon_actif": bool(trajectoire._fil_actif.is_set()),
        "pin_actif": auth.actif(),
        "version_api": VERSION_API,
    }
