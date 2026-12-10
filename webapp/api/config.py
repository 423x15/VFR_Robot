"""Routes FastAPI pour la configuration : GET/PUT /api/config."""
from __future__ import annotations

from dataclasses import asdict
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, field_validator, model_validator

from services.aiguille import depuis_config, empreinte, valider
from services.config import read_config, write_config

router = APIRouter()


class MateriauParams(BaseModel):
    nom: str | None = None
    viscosite_mPas: float | None = None
    densite_g_cm3: float | None = None
    tension_debit_V: float | None = None
    duree_retrait_s: float | None = None
    pause_avant_retrait_s: float | None = None
    pre_dosage_s: float | None = Field(None, ge=0.0, le=2.0)   # avance du dosage sur le départ du robot, propre au produit


class JonctionParams(BaseModel):
    longueur_mm: float | None = Field(None, ge=5, le=100)
    courbure: int | None = Field(None, ge=-4, le=4)


class LimitesParams(BaseModel):
    x_min: float | None = None
    x_max: float | None = None
    y_min: float | None = None
    y_max: float | None = None


class ToucheParams(BaseModel):
    touche: str
    action: Literal["robot_continu", "robot_pas", "doseur_maintenu", "doseur_retrait",
                    "niveau_suivant", "pas_suivant", "dosage_start", "dosage_stop",
                    "debit_plus", "debit_moins"]
    params: dict[str, Any] = {}

    @field_validator("touche")
    @classmethod
    def _pas_escape(cls, v: str) -> str:
        if v == "Escape":
            raise ValueError("the Esc key is reserved for the emergency stop")
        return v

    @model_validator(mode="after")
    def _params_valides(self) -> "ToucheParams":
        p = self.params
        if self.action in ("robot_continu", "robot_pas"):
            if p.get("axe") not in ("X", "Y", "Z"):
                raise ValueError("invalid axis: X, Y or Z (this robot has no R axis)")
            if p.get("sens") not in (1, -1):
                raise ValueError("invalid direction: 1 or -1")
        elif self.action == "doseur_maintenu":
            v = p.get("tension_v")
            if not isinstance(v, (int, float)) or isinstance(v, bool) or not 0.0 <= v <= 10.0:
                raise ValueError("invalid tension_v: number between 0 and 10 (V)")
        return self


class ConfigParams(BaseModel):
    @field_validator("touches")
    @classmethod
    def _touches_uniques(cls, v):
        if v is None:
            return v
        vues: set[str] = set()
        for t in v:
            if t.touche in vues:
                raise ValueError(f"the {t.touche} key is already used by another action")
            vues.add(t.touche)
        return v

    @field_validator("vitesse_avance_mm_s", "vitesse_approche_mm_s")
    @classmethod
    def _vitesse_bornee(cls, v):
        # même limite de prudence que le service robot (VITESSE_MAX_MM_S) : jamais une vitesse nulle, négative ou démesurée
        if v is not None and not (1.0 <= v <= 100.0):
            raise ValueError("the speed must be between 1 and 100 mm/s")
        return v

    @field_validator("aiguille")
    @classmethod
    def _aiguille_valide(cls, v):
        return None if v is None else asdict(valider(v))

    aiguille: dict | None = None                 # forme complète (services/aiguille.py), toutes les cotes
    robot_ip: str | None = None
    z_depot_mm: float | None = None
    z_deplacement_mm: float | None = None
    hauteur_depot_mm: float | None = Field(None, ge=0.2, le=100)
    hauteur_deplacement_mm: float | None = Field(None, ge=0.5, le=100)
    vitesse_avance_mm_s: float | None = None
    vitesse_approche_mm_s: float | None = None
    pre_dosage_s: float | None = None
    inverser_x: bool | None = None
    inverser_y: bool | None = None
    decalage_arret_dosage_s: float | None = None
    limites: LimitesParams | None = None
    simplification_tolerance_mm: float | None = None
    materiau: MateriauParams | None = None
    jonction: JonctionParams | None = None
    touches: list[ToucheParams] | None = None
    limites_robot: dict[str, list[float]] | None = None
    suckback_t_r_s: float | None = Field(None, ge=0.0, le=10.0)
    z_plateau_aiguille: float | None = Field(None, ge=0.0, le=200.0)   # z0 + hauteur : réglage de l'aiguille en place


@router.get("/config")
def get_config() -> dict[str, Any]:
    return read_config()


def _nombre(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _valider_coherence(cfg: dict, update: dict) -> None:
    """Valide ce que la requête touche (pas tout le fichier : un config.json déjà incohérent ne doit pas bloquer
    les autres réglages). 422 sans rien écrire."""
    zd, zp = cfg.get("z_depot_mm"), cfg.get("z_deplacement_mm")
    if "z_deplacement_mm" in update and _nombre(zd) and _nombre(zp) and zp >= zd:
        raise HTTPException(422, "The travel Z must be smaller than the dispense Z (Z+ lowers the tip).")
    if "z_deplacement_mm" not in update and "z_depot_mm" in update and _nombre(zd) and _nombre(zp) and zp > zd:
        raise HTTPException(422, "The dispense Z cannot go below the travel Z: the travel Z must be "
                                 "smaller than the dispense Z (Z+ lowers the tip). Set the travel Z first.")
    hd, hp = cfg.get("hauteur_depot_mm"), cfg.get("hauteur_deplacement_mm")
    if ("hauteur_depot_mm" in update or "hauteur_deplacement_mm" in update) and _nombre(hd) and _nombre(hp) and hp <= hd:
        raise HTTPException(422, "The travel height must be above the dispense height.")
    if "limites" in update:
        lim = cfg.get("limites", {})
        for axe in ("x", "y"):
            lo, hi = lim.get(f"{axe}_min"), lim.get(f"{axe}_max")
            if not (_nombre(lo) and _nombre(hi)) or lo >= hi:
                raise HTTPException(422, f"Invalid work area: {axe.upper()} min must be smaller than {axe.upper()} max.")


def _aiguille_enregistree(cfg: dict) -> str | None:
    forme, enregistree = depuis_config(cfg)
    return empreinte(forme) if enregistree else None


@router.put("/config")
def put_config(params: ConfigParams) -> dict[str, Any]:
    cfg = read_config()
    update = params.model_dump(exclude_none=True)
    update_brut = dict(update)                   # clés réellement reçues (avant la fusion de limites/matériau)
    if "limites" in update and isinstance(update["limites"], dict):
        cfg["limites"] = {**cfg.get("limites", {}), **update.pop("limites")}
    if "materiau" in update and isinstance(update["materiau"], dict):
        cfg["materiau"] = {**cfg.get("materiau", {}), **update.pop("materiau")}
    if "jonction" in update:
        cfg["jonction"] = {**cfg.get("jonction", {}), **update.pop("jonction")}
    ancienne = _aiguille_enregistree(cfg)
    cfg.update(update)
    _valider_coherence(cfg, update_brut)
    changee = "aiguille" in update and _aiguille_enregistree(cfg) != ancienne
    if changee:                                  # la pointe n'est plus au même endroit : hauteur et essai à refaire
        cfg["z_plateau_aiguille"] = None
        if cfg.get("calibration"):               # le zéro du plateau dépend de la longueur de l'aiguille ; le XY reste
            from services.plateau import oublier_zero
            cfg["calibration"] = oublier_zero(cfg["calibration"])
    write_config(cfg)
    if changee:
        from api.trajectoire import oublier_essai
        oublier_essai()
    return cfg


@router.get("/touches/defaut")
def touches_defaut() -> dict[str, Any]:
    """Touches d'origine du pilotage manuel (pour « Rétablir les défauts »)."""
    from services.config import _DEFAUTS
    return {"touches": _DEFAUTS["touches"]}
