"""Routes de diagnostic : POST /api/diagnostic/robot et /api/diagnostic/doseur."""
from __future__ import annotations

from fastapi import APIRouter

from api.doseur import get_doseur
from api.robot import get_service
from services.diagnostic import diagnostiquer_doseur, diagnostiquer_robot

router = APIRouter()


def _reponse(resultats: list[dict]) -> dict:
    return {"resultats": resultats, "ok": all(r["etat"] == "ok" for r in resultats)}


@router.post("/diagnostic/robot")
def diagnostic_robot() -> dict:
    return _reponse(diagnostiquer_robot(get_service()))


@router.post("/diagnostic/doseur")
def diagnostic_doseur() -> dict:
    return _reponse(diagnostiquer_doseur(get_doseur()))
