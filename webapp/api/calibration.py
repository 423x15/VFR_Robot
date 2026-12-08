"""Routes de calibration du plateau : GET/POST/DELETE /api/calibration."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from services.calibration import calculer_calibration, coins_course
from services import plateau
from services.config import read_config, write_config

router = APIRouter()


class CalibrationBody(BaseModel):
    coins: dict[str, list[float]]                 # [x, y] ou [x, y, z] (z : pointe au contact du plateau)


class AllerCoinBody(BaseModel):
    coin: str
    z_reference_mm: float | None = Field(None, ge=0)            # Z le plus haut déjà mesuré à un autre coin (borné à la course)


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


@router.post("/calibration/course")
def plateau_course() -> dict:
    """Plateau = toute la course du robot : les trois coins XY sont fixes (une fois pour toutes), seul le zéro (Z, selon
    l'aiguille) se mesure ensuite. Les Z de l'ancienne calibration sont gardés pour approcher les coins plus vite."""
    from api import trajectoire
    if trajectoire._en_cours:
        raise HTTPException(409, "a bead is running: wait for it to finish before recalibrating")
    cfg = read_config()
    limites = cfg.get("limites_robot") or {"x": [0, 300], "y": [0, 320], "z": [0, 100]}
    ancienne = cfg.get("calibration") or {}
    anciens_z = plateau.oublier_zero(ancienne).get("zero_precedent") if ancienne else None
    try:
        calib = calculer_calibration(coins_course(limites), limites)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    if anciens_z:
        calib["zero_precedent"] = anciens_z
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


@router.post("/calibration/zero/restaurer")
def restaurer_zero() -> dict:
    """Mesure abandonnée (Cancel, page quittée) : l'ancien zéro revient, pour que le plancher protège de nouveau le plateau.
    Sans effet si un zéro est déjà en vigueur ; 422 s'il n'y a rien à restaurer."""
    from api import trajectoire
    if trajectoire._en_cours:
        raise HTTPException(409, "a bead is running: wait for it to finish")
    cfg = read_config()
    calib = cfg.get("calibration")
    if not calib:
        raise HTTPException(422, "table not calibrated: take the three corners first")
    if calib.get("plan_z"):
        return calib
    if not calib.get("zero_precedent"):
        raise HTTPException(422, "no previous table zero to restore: measure the needle height")
    try:
        cfg["calibration"] = plateau.avec_zero(calib, calib["zero_precedent"], cfg.get("limites_robot"))
    except ValueError as exc:
        raise HTTPException(400, str(exc))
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
    zmin, zmax = (cfg.get("limites_robot") or {}).get("z", plateau.COURSE_Z_DEFAUT)
    if body.z_reference_mm is not None and not zmin <= body.z_reference_mm <= zmax:
        raise HTTPException(422, f"reference Z {body.z_reference_mm} mm is outside the robot travel ({zmin}-{zmax} mm)")
    try:
        cible = plateau.approche_coin(calib, body.coin, body.z_reference_mm, float(cfg.get("z_deplacement_mm", 0.0)),
                                      cfg.get("limites_robot"))
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    try:
        robot.verifier_pret_a_tracer()
        # traversée à la hauteur de déplacement (jamais bas au-dessus du plateau), puis descente verticale au-dessus du coin
        passage = min(max(float(cfg.get("z_deplacement_mm", 0.0)), float(zmin)), cible["z"])
        robot.aller_par_le_haut(cible["x"], cible["y"], cible["z"], passage, float(cfg.get("vitesse_approche_mm_s", 30.0)))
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
