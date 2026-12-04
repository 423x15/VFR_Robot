"""Lecture de la forme de l'aiguille (l'écriture passe par PUT /api/config)."""
from dataclasses import asdict

from fastapi import APIRouter

from services import config
from services.aiguille import depuis_config, empreinte

router = APIRouter()


@router.get("/aiguille")
def lire_aiguille() -> dict:
    forme, enregistree = depuis_config(config.read_config())
    return {"aiguille": asdict(forme), "enregistree": enregistree, "empreinte": empreinte(forme)}
