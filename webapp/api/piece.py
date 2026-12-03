"""Routes des pièces STL : import (corps brut = le fichier) et trajectoire d'une face. Géométrie : services/piece.py.

Les fichiers restent dans webapp/data/pieces (hors git : ils peuvent appartenir à un client)."""
import re
import secrets
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

from api import trajectoire
from services import piece, stl

router = APIRouter()
DOSSIER = Path(__file__).parent.parent / "data" / "pieces"
_ID = re.compile(r"[0-9a-f]{16}")


def _refuser_pendant_une_execution() -> None:
    """Le calcul géométrique occupe le processeur : jamais pendant un tracé (débit synchronisé, ARRÊT réactif)."""
    if trajectoire._en_cours or trajectoire._fil_actif.is_set():
        raise HTTPException(409, "A run is in progress: import or compute a part path after it ends.")


def _analyser(donnees: bytes) -> dict:
    return piece.analyser(stl.lire_stl(donnees))


@router.post("/piece")
async def importer(request: Request, nom: str = "part.stl"):
    _refuser_pendant_une_execution()
    donnees = bytearray()
    async for morceau in request.stream():
        donnees += morceau
        if len(donnees) > stl.TAILLE_MAX:
            raise HTTPException(413, f"file too large (maximum {stl.TAILLE_MAX // (1024 * 1024)} MB)")
    try:
        resultat = await run_in_threadpool(_analyser, bytes(donnees))     # hors de la boucle : ARRÊT reste servi
    except stl.ErreurPiece as e:
        raise HTTPException(422, str(e))
    identifiant = secrets.token_hex(8)
    DOSSIER.mkdir(parents=True, exist_ok=True)
    (DOSSIER / f"{identifiant}.stl").write_bytes(donnees)
    return {"id": identifiant, "nom": Path(nom).name[:100], **resultat}


class TrajectoirePieceBody(BaseModel):
    face: int
    operation: Literal["centerline", "outline"]
    retrait_mm: float = 0.0


@router.post("/piece/{identifiant}/trajectoire")
def calculer(identifiant: str, body: TrajectoirePieceBody):
    _refuser_pendant_une_execution()
    if not _ID.fullmatch(identifiant):
        raise HTTPException(422, "invalid part identifier")
    try:
        donnees = (DOSSIER / f"{identifiant}.stl").read_bytes()
    except FileNotFoundError:
        raise HTTPException(404, "Part not found: import the file again.")
    try:
        analyse = _analyser(donnees)
        if body.operation == "centerline":
            return piece.ligne_mediane(analyse, body.face)
        return piece.contour(analyse, body.face, body.retrait_mm)
    except stl.ErreurPiece as e:
        raise HTTPException(422, str(e))
