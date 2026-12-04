"""Routes des pièces STL : import (corps brut = le fichier) et trajectoire d'une face. Géométrie : services/piece.py.

Les fichiers restent dans webapp/data/pieces (hors git : ils peuvent appartenir à un client)."""
import re
import secrets
from collections import OrderedDict
from pathlib import Path
from typing import Annotated, Literal, Union

from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from api import trajectoire
from services import config, piece, stl
from services.aiguille import depuis_config
from services.relief import Relief
from services.trajet import construire
from services.trajectoire_relief import geometrie

router = APIRouter()
DOSSIER = Path(__file__).parent.parent / "data" / "pieces"
_ID = re.compile(r"[0-9a-f]{16}")
_RELIEFS: OrderedDict = OrderedDict()          # (fichier, pose) -> Relief : le construire coûte quelques secondes
_RELIEFS_MAX = 4


def _refuser_pendant_une_execution() -> None:
    """Le calcul géométrique occupe le processeur : jamais pendant un tracé (débit synchronisé, ARRÊT réactif)."""
    if trajectoire._en_cours or trajectoire._fil_actif.is_set():
        raise HTTPException(409, "A run is in progress: import or compute a part path after it ends.")


def _lire(identifiant: str) -> bytes:
    if not _ID.fullmatch(identifiant):
        raise HTTPException(422, "invalid part identifier")
    try:
        return (DOSSIER / f"{identifiant}.stl").read_bytes()
    except FileNotFoundError:
        raise HTTPException(404, "Part not found: import the file again.")


def charger_relief(identifiant: str, pose: dict) -> Relief:
    cle = (str(DOSSIER), identifiant, pose["u"], pose["v"], pose["angle_deg"])
    if cle not in _RELIEFS:
        donnees = _lire(identifiant)
        try:
            triangles = stl.lire_stl(donnees)
        except stl.ErreurPiece as e:
            raise HTTPException(422, str(e))
        ouvertes = piece.aretes_ouvertes(piece.analyser(triangles))
        if ouvertes:                     # un dessus manquant ferait descendre la pointe DANS la pièce, sans autre alerte
            raise HTTPException(422, f"Part mesh is not closed ({ouvertes} open edges): repair it or export it again.")
        _RELIEFS[cle] = Relief(triangles, pose)
        while len(_RELIEFS) > _RELIEFS_MAX:
            _RELIEFS.popitem(last=False)
    elif not (DOSSIER / f"{identifiant}.stl").exists():
        raise HTTPException(404, "Part not found: import the file again.")
    return _RELIEFS[cle]


def _analyser(donnees: bytes) -> dict:
    analyse = piece.analyser(stl.lire_stl(donnees))
    return {**analyse, "regions": piece.regions(analyse)}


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
    donnees = _lire(identifiant)
    try:
        analyse = _analyser(donnees)
        if body.operation == "centerline":
            return piece.ligne_mediane(analyse, body.face)
        return piece.contour(analyse, body.face, body.retrait_mm)
    except stl.ErreurPiece as e:
        raise HTTPException(422, str(e))


@router.get("/piece/{identifiant}/relief")
def relief(identifiant: str, pas: float = 1.0):
    """Grille de hauteurs en repère local de la pièce (image du relief sur le plateau)."""
    _refuser_pendant_une_execution()
    r = charger_relief(identifiant, {"u": 0.0, "v": 0.0, "angle_deg": 0.0})
    return {**r.grille(max(0.1, min(pas, 10.0))), "hauteur_max": r.hauteur_max,
            "empreinte_locale": r.empreinte_locale, "point_haut_local": r.point_haut_local}


class CordonApercu(BaseModel):
    type: Literal["cordon"]
    points: list[tuple[float, float]] = Field(min_length=2)       # longueur totale bornée plus bas
    vitesse_mm_s: float = Field(gt=0, le=100)


class PointApercu(BaseModel):
    type: Literal["point"]
    x: float = Field(ge=-2000, le=2000)
    y: float = Field(ge=-2000, le=2000)
    duree_s: float = Field(ge=0.1, le=60)


class TrajetBody(BaseModel):
    marge: float = Field(ge=1.0, le=50.0)
    elements: list[Annotated[Union[CordonApercu, PointApercu], Field(discriminator="type")]] = Field(max_length=500)


class ApercuBody(BaseModel):
    pose: trajectoire.PoseBody
    chemins: list[list[tuple[float, float]]] = Field(max_length=500)
    trajet: TrajetBody | None = None              # demande le trajet complet (animation)


def _longueur(chemins) -> float:
    return sum(abs(b[0] - a[0]) + abs(b[1] - a[1]) for c in chemins for a, b in zip(c, c[1:]))


@router.post("/piece/{identifiant}/apercu")
def apercu(identifiant: str, body: ApercuBody):
    """Hauteur et refus le long des chemins dessinés (repère plateau) : aperçu, indépendant du réglage de hauteur."""
    _refuser_pendant_une_execution()
    elements = [e.model_dump() for e in body.trajet.elements] if body.trajet else []
    if max(_longueur(body.chemins), _longueur(e["points"] for e in elements if e["type"] == "cordon")) > 40_000:
        raise HTTPException(422, "drawing too long for a preview")
    r = charger_relief(identifiant, body.pose.model_dump())
    cfg = config.read_config()
    forme = depuis_config(cfg)[0]
    deja: dict = {}                              # un même tracé n'est calculé qu'une fois (aperçu et trajet)

    def calculer(element: dict, *_):
        cle = ((element["x"], element["y"]),) if element["type"] == "point" \
            else tuple(map(tuple, element["points"]))
        if cle not in deja:
            deja[cle] = geometrie(element, r, forme)
        return deja[cle]

    sortie = []
    for chemin in body.chemins:
        if not chemin:
            sortie.append({"points": [], "refus": []})
            continue
        points, h, refus, _ = calculer({"type": "cordon", "points": chemin} if len(chemin) > 1
                                       else {"type": "point", "x": chemin[0][0], "y": chemin[0][1]})
        sortie.append({"points": [[u, v, z] for (u, v), z in zip(points, h)], "refus": refus})
    complet = construire(elements, r, body.trajet.marge, forme, float(cfg.get("vitesse_approche_mm_s", 30.0)), calculer) \
        if body.trajet else []
    return {"chemins": sortie, "trajet": complet}


@router.get("/piece/{identifiant}")
def maillage(identifiant: str):
    """Maillage et faces d'une pièce déjà importée (vue 3D après un rechargement)."""
    _refuser_pendant_une_execution()
    try:
        return {"id": identifiant, **_analyser(_lire(identifiant))}
    except stl.ErreurPiece as e:
        raise HTTPException(422, str(e))
