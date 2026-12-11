"""Routes des recettes : liste, lecture, enregistrement, suppression, export. La validation est dans services/recettes.py."""
import json
import os
import re
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Body, HTTPException
from fastapi.responses import FileResponse, Response

from services import recettes

router = APIRouter()


def _erreur(e: recettes.ErreurRecette) -> HTTPException:
    return HTTPException(404 if isinstance(e, recettes.RecetteIntrouvable) else 422, str(e))


@router.get("/recettes")
def liste():
    return recettes.lister()


@router.post("/recettes", status_code=201)
def creer(corps: dict):
    try:
        return recettes.creer(corps)
    except recettes.ErreurRecette as e:
        raise _erreur(e)


@router.get("/recettes/derniere")        # avant /{id_} : un identifiant généré a toujours un suffixe, pas de collision
def derniere():
    return recettes.derniere()


@router.get("/recettes/installation-claude")
def installation_claude():
    """Où est le projet sur cette machine : la vue Live en fait le texte à copier dans Claude pour installer le MCP."""
    return {"dossier": str(Path(__file__).resolve().parents[2]), "windows": os.name == "nt"}


@router.get("/recettes/{id_}")
def lire(id_: str):
    try:
        return recettes.lire(id_)
    except recettes.ErreurRecette as e:
        raise _erreur(e)


@router.put("/recettes/{id_}")
def enregistrer(id_: str, corps: dict):
    try:
        return recettes.enregistrer(id_, corps)
    except recettes.ErreurRecette as e:
        raise _erreur(e)


@router.patch("/recettes/{id_}/meta")
def modifier_meta(id_: str, corps: Any = Body(...)):
    """Dossier et vidéos : ne crée pas de nouvelle version et garde le statut « testé en réel »."""
    try:
        return recettes.modifier_meta(id_, corps)
    except recettes.ErreurRecette as e:
        raise _erreur(e)


@router.delete("/recettes/{id_}")
def supprimer(id_: str):
    try:
        recettes.supprimer(id_)
    except recettes.ErreurRecette as e:
        raise _erreur(e)
    return {"ok": True}


@router.get("/images/{id_}")
def image(id_: str):
    """Image de fond d'une recette (rangée par le MCP à côté des recettes)."""
    fichier = recettes.DOSSIER.parent / "images" / f"{id_}.png"
    if not re.fullmatch(r"[0-9a-f]{16}", id_) or not fichier.is_file():
        raise HTTPException(404, "Image not found.")
    return FileResponse(fichier, media_type="image/png")


@router.get("/recettes/{id_}/export")
def exporter(id_: str):
    try:
        r = recettes.lire(id_)
    except recettes.ErreurRecette as e:
        raise _erreur(e)
    return Response(json.dumps(r, ensure_ascii=False, indent=1), media_type="application/json",
                    headers={"Content-Disposition": f'attachment; filename="{r["id"]}.json"'})
