"""Routes de calibration du plateau : GET/POST/DELETE /api/calibration."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from services.calibration import calculer_calibration
from services import plateau
from services.config import read_config, write_config

router = APIRouter()


class CalibrationBody(BaseModel):
    coins: dict[str, list[float]]                 # [x, y] ou [x, y, z] (z : pointe au contact du plateau)


class ZeroBody(BaseModel):
    z: dict[str, float]                           # Z de chaque coin, pointe au contact du plateau


@router.get("/calibration")
def lire() -> dict:
    calib = read_config().get("calibration")
    return {"calibration": calib, "inclinaison_mm": plateau.inclinaison_mm(calib)}


@router.post("/calibration")
def enregistrer(body: CalibrationBody) -> dict:
    from api import trajectoire
    if trajectoire._en_cours:
        raise HTTPException(409, "a bead is running: wait for it to finish before recalibrating")
    cfg = read_config()
    try:
        calib = calculer_calibration(body.coins, cfg.get("limites_robot"))
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    cfg["calibration"] = calib
    write_config(cfg)
    return calib


@router.post("/calibration/zero")
def zero(body: ZeroBody) -> dict:
    """Remesure du zéro du plateau seul (Z des trois coins), le XY de la calibration est gardé."""
    from api import trajectoire
    if trajectoire._en_cours:
        raise HTTPException(409, "a bead is running: wait for it to finish before measuring the table zero")
    cfg = read_config()
    if not cfg.get("calibration"):
        raise HTTPException(422, "table not calibrated: take the three corners first")
    try:
        calib = plateau.avec_zero(cfg["calibration"], body.z, cfg.get("limites_robot"))
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    cfg["calibration"] = calib
    write_config(cfg)
    return calib


@router.delete("/calibration")
def supprimer() -> dict:
    cfg = read_config()
    cfg["calibration"] = None
    write_config(cfg)
    return {"ok": True}
