"""Routes FastAPI pour le doseur."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from api.trajectoire import liaisons_au_repos
from services.config import read_config

from banc.relay_d import InterlockRelais
from services.doseur import SuckbackEnCours
from services.manuel import DUREE_MAX_DOSAGE_S

router = APIRouter()

_doseur = None


def get_doseur():
    global _doseur
    if _doseur is None:
        raise HTTPException(503, "Dispenser not initialised — call POST /doseur/connecter")
    return _doseur


class ConnexionParams(BaseModel):
    port: str | None = None
    sim: bool = False


class DebitParams(BaseModel):
    tension_v: float = Field(..., ge=0.0, le=10.0)


class DosageParams(BaseModel):
    duree_s: float = Field(..., gt=0.0, le=DUREE_MAX_DOSAGE_S)
    debit_v: float | None = Field(None, ge=0.0, le=10.0)


class CycleParams(BaseModel):
    duree_dosage_s: float = Field(..., gt=0.0, le=DUREE_MAX_DOSAGE_S)
    duree_retrait_s: float = Field(..., gt=0.0, le=DUREE_MAX_DOSAGE_S)
    debit_v: float | None = Field(None, ge=0.0, le=10.0)


VID_INTEL = 0x8087        # ports série internes du PC (Intel AMT / SOL) : jamais un adaptateur RS485


def _port_inutilisable(p) -> bool:
    """Ports qui ne peuvent pas être l'adaptateur RS485 : liaisons internes Intel (COM3/COM4 sur ce PC) et ports
    série Bluetooth virtuels."""
    return p.vid == VID_INTEL or "BTHENUM" in (p.hwid or "").upper()


@router.get("/ports")
def ports(tous: bool = False):
    """Ports série utilisables sur le PC (pour choisir celui de l'adaptateur RS485). Les ports internes (Intel, Bluetooth)
    sont masqués ; `?tous=true` les affiche aussi. Le port du doseur connecté est toujours listé."""
    try:
        from serial.tools import list_ports
    except ImportError:
        return {"ports": []}
    utilise = getattr(_doseur, "port", None)
    return {"ports": [{"port": p.device, "description": p.description}
                      for p in list_ports.comports() if tous or p.device == utilise or not _port_inutilisable(p)]}


@router.post("/connecter")
def connecter(params: ConnexionParams):
    global _doseur
    with liaisons_au_repos():
        from services.doseur import ServiceDoseur
        if _doseur is not None:                       # changement de config : libère l'ancien port d'abord
            try:
                _doseur.fermer()
            except Exception:
                pass
            _doseur = None
        try:
            _doseur = ServiceDoseur(port=params.port, sim=params.sim,
                                    suckback_t_r_s=float(read_config().get("suckback_t_r_s", 0.25)))
        except Exception as e:
            raise HTTPException(400, str(e))
        from api.trajectoire import init_services
        init_services(doseur=_doseur)
        _doseur.demarrer_surveillance(on_defaut=_arreter_tout)        # DI2 lue toutes les 150 ms
        return {"ok": True}


def _arreter_tout(detail: str) -> None:
    """Défaut du doseur : le doseur est déjà coupé ; on arrête aussi le tracé et le robot (R4 / M6)."""
    print(f"DISPENSER FAULT: {detail}")
    try:
        from api import trajectoire
        trajectoire.stop()
    except Exception as exc:                                      # noqa: BLE001
        print(f"cannot stop the robot: {exc}")


@router.post("/acquitter")
def acquitter():
    """Acquitte le défaut du doseur ; refusé (409) tant que DI2 clignote."""
    try:
        get_doseur().acquitter_defaut()
    except RuntimeError as e:
        raise HTTPException(409, str(e))
    return {"ok": True}


@router.get("/etat")
def etat():
    return get_doseur().etat()


@router.post("/debit")
def regler_debit(params: DebitParams):
    with liaisons_au_repos():
        get_doseur().regler_debit(params.tension_v)
        return {"ok": True}


@router.post("/doser")
def doser(params: DosageParams):
    with liaisons_au_repos():
        d = get_doseur()
        try:
            d.verifier_pret_a_doser()                    # suck-back en cours : refus AVANT de toucher au débit
        except SuckbackEnCours as e:
            raise HTTPException(409, str(e))
        if params.debit_v is not None:
            d.regler_debit(params.debit_v)
        d.doser(params.duree_s)
        return {"ok": True}


@router.post("/retraire")
def retraire(params: DosageParams):
    with liaisons_au_repos():
        try:
            get_doseur().retraire(params.duree_s)
        except InterlockRelais as e:
            raise HTTPException(409, str(e))
        return {"ok": True}


@router.post("/cycle")
def cycle(params: CycleParams):
    with liaisons_au_repos():
        import time
        d = get_doseur()
        if params.duree_retrait_s >= params.duree_dosage_s:
            raise HTTPException(400, "suck-back must be shorter than the dispensing time")
        try:
            d.verifier_pret_a_doser()
        except SuckbackEnCours as e:
            raise HTTPException(409, str(e))
        if params.debit_v is not None:
            d.regler_debit(params.debit_v)
        d.doser(params.duree_dosage_s)
        time.sleep(params.duree_dosage_s + 0.07)
        try:
            d.retraire(params.duree_retrait_s)
        except InterlockRelais as e:
            raise HTTPException(409, str(e))
        return {"ok": True}


@router.post("/arret")
def arret_urgence():
    get_doseur().arret_urgence()
    return {"ok": True}
