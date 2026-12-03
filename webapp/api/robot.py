"""Routes FastAPI pour le robot Janome (préfixe /robot).

GET  /robot/preparation      check-list de démarrage (état réel de chaque étape)
POST /robot/ping             ping du robot (étape de la check-list)
POST /robot/connecter        ouvre la connexion (ip ou sim)
GET  /robot/etat             connecté, armé, statut B1, position, action en cours
POST /robot/armer|desarmer   autorise / interdit les actions (opérateur présent)
POST /robot/initialiser      R0 (le robot bouge), non bloquant
POST /robot/programme/lancer sélectionne puis démarre un programme, non bloquant
POST /robot/arret            R4 : arrêt temporaire, toujours permis (robot en pause 00000028)
POST /robot/retour-origine ramène en 0/0/0 (sort de la pause si besoin)
POST /robot/annuler          sort de la pause : le robot retourne à son point de départ

Non validés sur le robot réel (donc 501) : /home (R2), /aller et /chemin (M1).
"""
from __future__ import annotations

import sys
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))
from banc.janome import JanomeError  # noqa: E402

from api.trajectoire import liaisons_au_repos  # noqa: E402

router = APIRouter()

_service = None
_dernier_ping: dict | None = None


class ConnexionRobot(BaseModel):
    ip: str | None = None
    sim: bool = False


class ProgrammeBody(BaseModel):
    numero: int = Field(..., ge=1, le=9999)


def get_service():
    if _service is None:
        raise HTTPException(503, "Robot not connected — call POST /robot/connecter")
    return _service


def _erreurs(fn):
    """Traduit les erreurs du service en codes HTTP."""
    try:
        return fn()
    except PermissionError as e:
        raise HTTPException(403, str(e))
    except RuntimeError as e:
        raise HTTPException(409, str(e))
    except JanomeError as e:
        raise HTTPException(502, f"Robot : {e}")


@router.post("/connecter")
def connecter(params: ConnexionRobot):
    global _service
    with liaisons_au_repos():
        if getattr(_service, "manoeuvre_en_cours", False):
            raise HTTPException(409, "A robot move is in progress: wait for it to finish (or press STOP).")
        from services.robot import ServiceRobot
        if params.ip is None and not params.sim:
            params = ConnexionRobot(ip=_ip_robot(None), sim=False)     # IP par défaut de la config
        if _service is not None:
            # Le robot n'accepte qu'une connexion TCP : fermer l'ancienne AVANT d'ouvrir la nouvelle.
            _service.close()
            _service = None
        try:
            _service = ServiceRobot(ip=params.ip, sim=params.sim)
        except (ValueError, OSError) as e:
            raise HTTPException(400, f"Robot connection failed: {e}")
        from api.trajectoire import init_services
        init_services(robot=_service)
        return {"ok": True, "arme": _service.arme}


@router.get("/etat")
def etat():
    s = get_service()
    return {
        "connecte": True,
        "arme": s.arme,
        "statut": s.statut(),
        "position": s.position(),
        "execution": s.execution(),
    }


@router.post("/armer")
def armer():
    get_service().armer()
    return {"ok": True, "arme": True}


@router.post("/desarmer")
def desarmer():
    get_service().desarmer()
    return {"ok": True, "arme": False}


@router.post("/initialiser")
def initialiser():
    _erreurs(get_service().initialiser)
    return {"ok": True}


@router.post("/programme/lancer")
def lancer_programme(body: ProgrammeBody):
    _erreurs(lambda: get_service().lancer_programme(body.numero))
    return {"ok": True, "programme": body.numero}


@router.post("/annuler")
def annuler():
    """Après un arrêt : ramène le robot à son point de départ (il bouge)."""
    _erreurs(get_service().annuler_cycle)
    return {"ok": True}


@router.post("/retour-origine")
def retour_origine():
    """Ramène le robot en 0/0/0 (sort de la pause si besoin), lentement. Le robot bouge."""
    from services.config import read_config
    v = float(read_config().get("vitesse_approche_mm_s", 30.0))
    _erreurs(lambda: get_service().retour_origine(v))
    return {"ok": True}


@router.post("/arret")
def arret():
    _erreurs(get_service().arreter)
    return {"ok": True}


_NON_VALIDE = "Not validated on the real robot: {}"


@router.post("/home")
def home():
    raise HTTPException(501, _NON_VALIDE.format("R2 (go home) not tested yet."))


@router.post("/aller")
def aller_a():
    raise HTTPException(501, _NON_VALIDE.format("M1 (position encoding) not tested yet."))


@router.post("/chemin")
def executer_chemin():
    raise HTTPException(501, _NON_VALIDE.format("M1/M2/M3 not validated yet."))


# ------------------------------------------------------------------ check-list de démarrage
def _ip_robot(ip: str | None) -> str:
    from services.config import read_config
    from services.preparation import verifier_ip
    try:
        return verifier_ip(ip or read_config().get("robot_ip", "192.168.200.180"))
    except ValueError as e:
        raise HTTPException(400, f"IP robot invalide : {e}")


@router.get("/preparation")
def preparation(ip: str | None = None, sim: bool = False):
    """État réel de chaque étape de démarrage ; `pret` = tout est vert."""
    from api import doseur as api_doseur
    from services.preparation import construire_etapes, tout_pret
    ip = _ip_robot(ip)
    port_doseur = getattr(api_doseur._doseur, "port", None)
    etapes = construire_etapes(ip, _dernier_ping, _service, api_doseur._doseur is not None, simulation=sim,
                               port_doseur=port_doseur)
    return {"ip": ip, "etapes": etapes, "pret": tout_pret(etapes)}


@router.post("/ping")
def ping_robot(ip: str | None = None):
    global _dernier_ping
    from services.preparation import ping
    _dernier_ping = ping(_ip_robot(ip))
    return _dernier_ping
