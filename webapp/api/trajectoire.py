"""Routes FastAPI : exécution cordon + SSE.

POST /api/trajectoire  — lance l'exécution en background
POST /api/stop         — arrêt d'urgence
GET  /api/events       — flux SSE du cordon en cours
GET  /api/statut       — état courant (en_cours, robot)
"""
from __future__ import annotations

import asyncio
import json
import sys
import threading
from pathlib import Path
from typing import Any

from fastapi import APIRouter, BackgroundTasks, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

router = APIRouter()

# ------------------------------------------------------------------ état global

_en_cours: bool = False
_stop_event: threading.Event = threading.Event()
_loop: asyncio.AbstractEventLoop | None = None
_queue: asyncio.Queue = asyncio.Queue()

_robot = None
_doseur = None


def init_services(robot=None, doseur=None) -> None:
    """Injecte le service robot et/ou doseur (appelé par /robot/connecter et /doseur/connecter).
    Un argument None laisse le service déjà en place."""
    global _robot, _doseur
    if robot is not None:
        _robot = robot
    if doseur is not None:
        _doseur = doseur


# ------------------------------------------------------------------ modèles

class TrajectoireBody(BaseModel):
    points: list[tuple[float, float]]
    tensions: list[float] | None = None
    sans_dosage: bool = False          # essai à blanc (ex. essai en « L » de la calibration) : le doseur ne dose pas
    vitesse_mm_s: float | None = Field(None, gt=0, le=100)   # remplace la vitesse de tracé de la config


# ------------------------------------------------------------------ routes

@router.post("/trajectoire")
def lancer_trajectoire(body: TrajectoireBody, background_tasks: BackgroundTasks):
    global _en_cours, _stop_event, _queue, _loop
    if _en_cours:
        raise HTTPException(409, "Un cordon est déjà en cours. Envoyez POST /api/stop d'abord.")
    _stop_event = threading.Event()
    _queue = asyncio.Queue()
    _en_cours = True
    pts = [(float(p[0]), float(p[1])) for p in body.points]
    background_tasks.add_task(_lancer_en_fond, pts, body.tensions, body.sans_dosage, body.vitesse_mm_s)
    return {"ok": True}


def _put_event(evt: dict) -> None:
    if _loop is not None:
        try:
            asyncio.run_coroutine_threadsafe(_queue.put(evt), _loop)
        except Exception:
            pass


def _lancer_en_fond(points: list[tuple[float, float]], tensions: list[float] | None = None,
                    sans_dosage: bool = False, vitesse_mm_s: float | None = None) -> None:
    global _en_cours
    from services.config import read_config
    from services.trajectoire import executer_cordon

    cfg = read_config()
    if vitesse_mm_s is not None:
        cfg = {**cfg, "vitesse_avance_mm_s": vitesse_mm_s}

    def on_point(i, x, y):
        _put_event({"type": "point", "index": i, "x": x, "y": y})

    def on_position(x, y):
        _put_event({"type": "pos", "x": x, "y": y})

    def on_fin():
        global _en_cours
        _en_cours = False
        _put_event({"type": "fin"})

    def on_erreur(msg: str):
        global _en_cours
        _en_cours = False
        _put_event({"type": "erreur", "msg": msg})

    if _robot is None or _doseur is None:
        on_erreur("services non initialisés (robot/doseur) — démarrer avec --sim ou --ip")
        return

    executer_cordon(points, _robot, _doseur, cfg, on_point, on_fin, on_erreur, _stop_event, tensions,
                    on_position=on_position, dosage=not sans_dosage)


@router.post("/stop")
def stop():
    global _en_cours
    etait_en_cours = _en_cours
    from services.manuel import arreter_tous
    arreter_tous()                               # pilotage manuel (JOG, dosage maintenu) : M6 + doseur coupé
    _stop_event.set()
    _en_cours = False
    if _doseur is not None:                      # le dosage s'arrête tout de suite
        try:
            _doseur.arret_urgence()
        except Exception:
            pass
    if _robot is not None:                       # R4 dans un thread : la requête HTTP ne l'attend pas
        threading.Thread(target=_robot.arret_urgence, daemon=True, name="arret-r4").start()
    if etait_en_cours:
        _put_event({"type": "erreur", "msg": "arrêt d'urgence"})
    return {"ok": True}


@router.get("/events")
async def events():
    global _loop
    _loop = asyncio.get_running_loop()

    async def generator():
        while True:
            try:
                evt: dict = await asyncio.wait_for(_queue.get(), timeout=60.0)
            except asyncio.TimeoutError:
                break
            yield f"data: {json.dumps(evt)}\n\n"
            if evt.get("type") in ("fin", "erreur"):
                break

    return StreamingResponse(
        generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/armer")
def armer():
    """Autorise les mouvements robot (hardware). Doit être appelé explicitement par l'opérateur."""
    if _robot is None:
        raise HTTPException(503, "Service robot non initialisé.")
    _robot.armer()
    return {"ok": True, "arme": True}


@router.post("/desarmer")
def desarmer():
    if _robot is None:
        raise HTTPException(503, "Service robot non initialisé.")
    _robot.desarmer()
    return {"ok": True, "arme": False}


@router.get("/robot/position")
def robot_position():
    if _robot is None:
        raise HTTPException(503, "Service robot non initialisé.")
    return _robot.position()


@router.get("/statut")
def statut() -> dict[str, Any]:
    robot_statut = None
    if _robot is not None:
        try:
            robot_statut = _robot.statut()
        except Exception:
            pass
    return {"en_cours": _en_cours, "robot": robot_statut}
