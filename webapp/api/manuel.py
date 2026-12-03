"""WebSocket /ws/manuel : pilotage manuel (JOG, pas à pas, doseur maintenu) avec chien de garde.

Messages entrants : {"type": "jog", "axe", "sens", "niveau"} · {"type": "pas", "axe", "sens", "pas_mm"} ·
{"type": "doseur", "tension_v"} · {"type": "doseur_stop"} · {"type": "retrait"} · {"type": "battement"} ·
{"type": "jog_stop"} (JOG seul) · {"type": "suivi", "x", "y"} (cible du pointeur tenu, repère robot, renvoyée toutes les 100 ms) ·
{"type": "suivi_stop"} (pointeur relâché) · {"type": "stop"} (tout). Sortants : {"type": "etat", ...} (≈ 5 Hz) et {"type": "erreur", "msg"}.
Toute fermeture de la socket arrête le robot et le doseur.
"""
from __future__ import annotations

import asyncio
import sys
from pathlib import Path

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from api import doseur as api_doseur
from api import robot as api_robot
from api import trajectoire
from api import auth
from api.securite import origine_autorisee
from services.manuel import ServiceManuel

router = APIRouter()
PERIODE_ETAT_S = 0.2


def _executer(manuel: ServiceManuel, msg: dict) -> None:
    t = msg.get("type")
    if t == "jog":
        manuel.jog(str(msg["axe"]), int(msg["sens"]), int(msg.get("niveau", 0)))
    elif t == "pas":
        manuel.pas(str(msg["axe"]), int(msg["sens"]), float(msg["pas_mm"]))
    elif t == "doseur":
        with trajectoire.verrou_lancement():          # pas de tracé lancé entre la vérification et le dosage
            manuel.doseur_maintenu(float(msg["tension_v"]))
    elif t == "doseur_stop":
        manuel.doseur_relache()
    elif t == "retrait":
        with trajectoire.verrou_lancement():
            manuel.retrait()
    elif t == "battement":
        manuel.battement()
    elif t == "jog_stop":
        manuel.arreter_jog()
    elif t == "suivi":
        manuel.suivre(float(msg["x"]), float(msg["y"]))
    elif t == "suivi_stop":
        manuel.arreter_suivi()
    elif t == "stop":
        manuel.arreter()
    else:
        raise ValueError(f"unknown message: {t!r}")


@router.websocket("/ws/manuel")
async def ws_manuel(ws: WebSocket) -> None:
    if not origine_autorisee(ws.headers.get("origin"), ws.headers.get("host")):
        await ws.close(code=1008)                  # une autre page web ne doit pas piloter le robot
        return
    if auth.actif() and not auth.session_valide(ws.cookies.get(auth.COOKIE)):
        await ws.close(code=1008)                  # pas de session : pas de pilotage
        return
    await ws.accept()
    robot = api_robot._service
    if robot is None:
        await ws.send_json({"type": "erreur", "msg": "robot not connected — see Bench › Start-up"})
        await ws.close()
        return
    manuel = ServiceManuel(robot, api_doseur._doseur)

    async def envoyer_etat() -> None:
        while True:
            etat = await asyncio.to_thread(manuel.etat)
            await ws.send_json({"type": "etat", **etat})
            await asyncio.sleep(PERIODE_ETAT_S)

    tache = asyncio.create_task(envoyer_etat())
    try:
        while True:
            msg = await ws.receive_json()
            try:
                await asyncio.to_thread(_executer, manuel, msg)
            except (KeyError, ValueError, TypeError) as exc:
                await ws.send_json({"type": "erreur", "msg": f"invalid command: {exc}"})
            except (RuntimeError, PermissionError) as exc:
                await ws.send_json({"type": "erreur", "msg": str(exc)})
            except Exception as exc:                                       # noqa: BLE001  (JanomeError, liaison…)
                await ws.send_json({"type": "erreur", "msg": f"robot: {exc}"})
    except WebSocketDisconnect:
        pass
    finally:
        tache.cancel()
        await asyncio.to_thread(manuel.arreter)
