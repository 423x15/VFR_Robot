"""Routes de calibration du plateau : GET/POST/DELETE /api/calibration."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from services.calibration import calculer_calibration
from services import plateau
from services.config import read_config, write_config

router = APIRouter()


class CalibrationBody(BaseModel):
    coins: dict[str, list[float]]                 # [x, y] ou [x, y, z] (z : pointe au contact du plateau)


class AllerCoinBody(BaseModel):
    coin: str
    z_reference_mm: float | None = Field(None, ge=0, le=100)    # Z le plus haut déjà mesuré à un autre coin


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


@router.delete("/calibration/zero")
def oublier_zero() -> dict:
    """Début d'une mesure du zéro seul (nouvelle aiguille) : l'ancien zéro est oublié, sinon la pointe ne pourrait pas descendre
    plus bas que lui (plancher). Le XY des coins est gardé."""
    from api import trajectoire
    if trajectoire._en_cours:
        raise HTTPException(409, "a bead is running: wait for it to finish before measuring the table zero")
    cfg = read_config()
    if not cfg.get("calibration"):
        raise HTTPException(422, "table not calibrated: take the three corners first")
    cfg["calibration"] = plateau.oublier_zero(cfg["calibration"])
    write_config(cfg)
    return cfg["calibration"]


@router.post("/calibration/aller-coin")
def aller_coin(body: AllerCoinBody) -> dict:
    """Amène la pointe au-dessus d'un coin enregistré, Z d'abord puis XY, lentement, pour y mesurer le zéro. Le robot BOUGE."""
    from api import trajectoire
    robot = trajectoire._robot
    if robot is None:
        raise HTTPException(503, "Robot must be connected (Bench screen, Start-up).")
    if trajectoire._en_cours:
        raise HTTPException(409, "a bead is running: wait for it to finish")
    cfg = read_config()
    calib = cfg.get("calibration")
    if not calib:
        raise HTTPException(422, "table not calibrated: take the three corners first")
    try:
        cible = plateau.approche_coin(calib, body.coin, body.z_reference_mm, float(cfg.get("z_deplacement_mm", 0.0)),
                                      cfg.get("limites_robot"))
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    try:
        robot.verifier_pret_a_tracer()
        robot.aller_au_dessus(cible["x"], cible["y"], cible["z"], float(cfg.get("vitesse_approche_mm_s", 30.0)))
    except PermissionError as exc:
        raise HTTPException(403, str(exc))
    except RuntimeError as exc:
        raise HTTPException(409, str(exc))
    return {"x_mm": cible["x"], "y_mm": cible["y"], "z_mm": cible["z"]}


@router.delete("/calibration")
def supprimer() -> dict:
    cfg = read_config()
    cfg["calibration"] = None
    write_config(cfg)
    return {"ok": True}
