"""Routes de calibration du plateau : GET/POST/DELETE /api/calibration."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from services.calibration import calculer_calibration
from services.config import read_config, write_config

router = APIRouter()


class CalibrationBody(BaseModel):
    coins: dict[str, tuple[float, float]]


@router.get("/calibration")
def lire() -> dict:
    return {"calibration": read_config().get("calibration")}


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


@router.delete("/calibration")
def supprimer() -> dict:
    cfg = read_config()
    cfg["calibration"] = None
    write_config(cfg)
    return {"ok": True}
