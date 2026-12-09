"""Routes des pièces STL : import (corps brut = le fichier) et trajectoire d'une face. Géométrie : services/piece.py.

Les fichiers restent dans webapp/data/pieces (hors git : ils peuvent appartenir à un client)."""
import re
import secrets
from collections import OrderedDict
from pathlib import Path
from typing import Annotated, Literal, Union

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, model_validator, Field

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


class OrienterBody(BaseModel):
    triangle: int = Field(ge=0)                    # un triangle de la face qui doit reposer sur le plateau
    nom: str = "part.stl"


@router.post("/piece/{identifiant}/orienter")
async def orienter(identifiant: str, body: OrienterBody):
    """Nouvelle pièce : la même, tournée pour reposer sur la face choisie. L'original reste (retour possible)."""
    _refuser_pendant_une_execution()
    try:
        triangles = stl.lire_stl(_lire(identifiant))
        if body.triangle >= len(triangles):
            raise HTTPException(422, "unknown face: pick a face of the part")
        n, face = stl.face_plane(triangles, body.triangle)            # toute la face plane cliquée, pas un seul triangle
        tournes = stl.orienter(triangles, n)
        # face qui ne touche pas le plateau (creux, intérieur d'un L) : la pièce repose alors sur d'autres points ; on le signale
        touche = max(p[2] for k in face for p in tournes[k]) <= 0.5
        donnees = stl.ecrire_stl(tournes)
        resultat = await run_in_threadpool(_analyser, donnees)
    except stl.ErreurPiece as e:
        raise HTTPException(422, str(e))
    nouveau = secrets.token_hex(8)
    (DOSSIER / f"{nouveau}.stl").write_bytes(donnees)
    return {"id": nouveau, "nom": Path(body.nom).name[:100], "face_au_contact": touche, **resultat}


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
    hauteur_mm: float = Field(0.0, ge=0, le=100)                 # écart pointe-surface affiché (0 : pointe sur la surface)
    hauteurs_mm: list[Annotated[float, Field(ge=0.2, le=100)]] | None = None

    @model_validator(mode="after")
    def _une_hauteur_par_point(self):
        if self.hauteurs_mm is not None and len(self.hauteurs_mm) != len(self.points):
            raise ValueError("heights must be one per point")
        return self


class PointApercu(BaseModel):
    type: Literal["point"]
    x: float = Field(ge=-2000, le=2000)
    y: float = Field(ge=-2000, le=2000)
    duree_s: float = Field(ge=0.1, le=60)
    hauteur_mm: float = Field(0.0, ge=0, le=100)


class TrajetBody(BaseModel):
    marge: float = Field(5.0, ge=0.5, le=100.0)                  # hauteur de déplacement au-dessus du point le plus haut
    elements: list[Annotated[Union[CordonApercu, PointApercu], Field(discriminator="type")]] = Field(max_length=500)


class ApercuBody(BaseModel):
    pose: trajectoire.PoseBody
    chemins: list[list[tuple[float, float]]] = Field(max_length=500)
    hauteur_mm: float = Field(0.0, ge=0, le=100)      # hauteur de dépôt : les collisions se contrôlent à cette hauteur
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
        cle = (((element["x"], element["y"]),) if element["type"] == "point"
               else tuple(map(tuple, element["points"]))) + (element.get("hauteur_mm"), tuple(element.get("hauteurs_mm") or ()))
        if cle not in deja:
            deja[cle] = geometrie(element, r, forme)
        return deja[cle]

    sortie = []
    for chemin in body.chemins:
        if not chemin:
            sortie.append({"points": [], "refus": []})
            continue
        points, h, refus, _ = calculer({"type": "cordon", "points": chemin, "hauteur_mm": body.hauteur_mm} if len(chemin) > 1
                                       else {"type": "point", "x": chemin[0][0], "y": chemin[0][1], "hauteur_mm": body.hauteur_mm})
        sortie.append({"points": [[u, v, z] for (u, v), z in zip(points, h)], "refus": refus})
    complet = construire(elements, r, body.trajet.marge, forme, float(cfg.get("vitesse_approche_mm_s", 30.0)), calculer) \
        if body.trajet else []
    return {"chemins": sortie, "trajet": complet}


@router.get("/piece/{identifiant}/etapes")
def etapes(identifiant: str):
    """Étapes de construction d'une pièce créée par Claude (vue Live) ; liste vide pour une pièce importée."""
    if not _ID.fullmatch(identifiant):
        raise HTTPException(422, "invalid part identifier")
    try:                              # tel quel, sans décoder : rien qui occupe le processeur pendant un tracé du robot
        donnees = (DOSSIER / f"{identifiant}.etapes.json").read_bytes()
    except OSError:
        return {"etapes": []}
    return Response(donnees, media_type="application/json")


@router.get("/piece/{identifiant}")
def maillage(identifiant: str):
    """Maillage et faces d'une pièce déjà importée (vue 3D après un rechargement)."""
    _refuser_pendant_une_execution()
    try:
        return {"id": identifiant, **_analyser(_lire(identifiant))}
    except stl.ErreurPiece as e:
        raise HTTPException(422, str(e))


class ApercuPlatBody(BaseModel):
    elements: list[Annotated[Union[CordonApercu, PointApercu], Field(discriminator="type")]] = Field(max_length=500)
    epaisseur_mm: float = Field(0.0, ge=0, le=100)
    hauteur_deplacement_mm: float = Field(20.0, ge=0.5, le=100)


@router.post("/apercu")
def apercu_plat(body: ApercuPlatBody):
    """Trajet complet d'un projet sans pièce STL (plateau nu, ou pièce plate d'épaisseur connue), pour la vue 3D.
    Hauteurs au-dessus du plateau ; ne dépend pas du zéro du plateau (aucun mouvement)."""
    from services.relief import ReliefPlat
    elements = [e.model_dump() for e in body.elements]
    if _longueur(e["points"] for e in elements if e["type"] == "cordon") > 40_000:
        raise HTTPException(422, "drawing too long for a preview")
    cfg = config.read_config()
    return {"trajet": construire(elements, ReliefPlat(body.epaisseur_mm), body.hauteur_deplacement_mm, depuis_config(cfg)[0],
                                 float(cfg.get("vitesse_approche_mm_s", 30.0)))}
