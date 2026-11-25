"""Routes FastAPI pour la configuration : GET/PUT /api/config."""
from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter
from pydantic import BaseModel, field_validator

from services.config import read_config, write_config

router = APIRouter()


class MateriauParams(BaseModel):
    nom: str | None = None
    viscosite_mPas: float | None = None
    densite_g_cm3: float | None = None
    tension_debit_V: float | None = None
    duree_retrait_s: float | None = None
    pause_avant_retrait_s: float | None = None


class LimitesParams(BaseModel):
    x_min: float | None = None
    x_max: float | None = None
    y_min: float | None = None
    y_max: float | None = None


class ToucheParams(BaseModel):
    touche: str
    action: Literal["robot_continu", "robot_pas", "doseur_maintenu", "doseur_retrait",
                    "niveau_suivant", "pas_suivant"]
    params: dict[str, Any] = {}

    @field_validator("touche")
    @classmethod
    def _pas_escape(cls, v: str) -> str:
        if v == "Escape":
            raise ValueError("la touche Échap est réservée à l'arrêt d'urgence")
        return v


class ConfigParams(BaseModel):
    robot_ip: str | None = None
    z_depot_mm: float | None = None
    vitesse_avance_mm_s: float | None = None
    vitesse_approche_mm_s: float | None = None
    pre_dosage_s: float | None = None
    inverser_x: bool | None = None
    inverser_y: bool | None = None
    decalage_arret_dosage_s: float | None = None
    limites: LimitesParams | None = None
    simplification_tolerance_mm: float | None = None
    materiau: MateriauParams | None = None
    touches: list[ToucheParams] | None = None
    limites_robot: dict[str, list[float]] | None = None


@router.get("/config")
def get_config() -> dict[str, Any]:
    return read_config()


@router.put("/config")
def put_config(params: ConfigParams) -> dict[str, Any]:
    cfg = read_config()
    update = params.model_dump(exclude_none=True)
    if "limites" in update and isinstance(update["limites"], dict):
        cfg["limites"] = {**cfg.get("limites", {}), **update.pop("limites")}
    if "materiau" in update and isinstance(update["materiau"], dict):
        cfg["materiau"] = {**cfg.get("materiau", {}), **update.pop("materiau")}
    cfg.update(update)
    write_config(cfg)
    return cfg
