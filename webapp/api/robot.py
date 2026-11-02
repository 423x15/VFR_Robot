"""Routes FastAPI pour le robot Janome — stubs, non implémentées."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException

router = APIRouter()

_NON_IMPL = "Robot non implémenté — manuels External Control I et II requis."


@router.get("/etat")
def etat():
    raise HTTPException(501, _NON_IMPL)


@router.post("/connecter")
def connecter():
    raise HTTPException(501, _NON_IMPL)


@router.post("/home")
def home():
    raise HTTPException(501, _NON_IMPL)


@router.post("/aller")
def aller_a():
    raise HTTPException(501, _NON_IMPL)


@router.post("/chemin")
def executer_chemin():
    raise HTTPException(501, _NON_IMPL)
