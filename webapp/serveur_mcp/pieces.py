"""Pièces à imprimer : formes simples ajoutées ou creusées, écrites en STL (géométrie pure, aucun matériel).

Repère des formes : u à droite, v vers l'opérateur (comme le plateau), z vers le haut, dessous de la pièce à z = 0.
Dans le STL : x = u, y = -v. L'Atelier centre ensuite la pièce sur sa boîte englobante vue de dessus.
`manifold3d` fait les unions et les soustractions ; il n'est importé qu'au moment de créer une pièce.
"""
from __future__ import annotations

import json
import math
import re
import secrets
import unicodedata
from pathlib import Path

from serveur_mcp.erreurs import ErreurMCP
from services import piece, stl

FORMES_MAX = 200
DIMENSION_MAX_MM = 500.0
HAUTEUR_MAX_MM = 100.0
PAROI_FINE_MM = 0.8
SEGMENTS_CERCLE = 96
SEGMENTS_COIN = 12
FACES_MAX = 30
TYPES = ("boite", "cylindre", "extrusion")
OPERATIONS = ("ajouter", "retirer")
_CHAMPS = {"boite": ("centre", "largeur_mm", "profondeur_mm", "rayon_coin_mm", "paroi_mm"),
           "cylindre": ("centre", "rayon_mm", "paroi_mm"), "extrusion": ("points",)}


def _manifold():
    try:
        import manifold3d
    except ImportError:
        raise ErreurMCP("The 3D library is missing: install webapp/requirements-mcp.txt again "
                        "(run Lancer-MCP-VFR.command --install), then restart the server.") from None
    return manifold3d


def _nombre(forme: dict, cle: str, bas: float, haut: float, defaut: float | None = None) -> float:
    v = forme.get(cle, defaut)
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not (bas <= v <= haut):
        raise ErreurMCP(f"“{cle}” must be a number between {bas:g} and {haut:g}.")
    return float(v)


def _point(p, cle: str) -> tuple[float, float]:
    if not (isinstance(p, (list, tuple)) and len(p) == 2):
        raise ErreurMCP(f"“{cle}” must be a point [u, v] in mm.")
    return (_nombre({cle: p[0]}, cle, -DIMENSION_MAX_MM, DIMENSION_MAX_MM),
            _nombre({cle: p[1]}, cle, -DIMENSION_MAX_MM, DIMENSION_MAX_MM))


def _rectangle(u: float, v: float, largeur: float, profondeur: float, rayon: float) -> list[tuple[float, float]]:
    """Contour d'un rectangle centré en (u, v), coins arrondis de `rayon` (0 = vifs)."""
    a, b = largeur / 2, profondeur / 2
    if rayon <= 0:
        return [(u - a, v - b), (u + a, v - b), (u + a, v + b), (u - a, v + b)]
    contour = []
    for cx, cy, depart in ((u + a - rayon, v - b + rayon, -90), (u + a - rayon, v + b - rayon, 0),
                           (u - a + rayon, v + b - rayon, 90), (u - a + rayon, v - b + rayon, 180)):
        for k in range(SEGMENTS_COIN + 1):
            t = math.radians(depart + 90 * k / SEGMENTS_COIN)
            contour.append((cx + rayon * math.cos(t), cy + rayon * math.sin(t)))
    return contour


def _cercle(u: float, v: float, rayon: float) -> list[tuple[float, float]]:
    return [(u + rayon * math.cos(2 * math.pi * k / SEGMENTS_CERCLE), v + rayon * math.sin(2 * math.pi * k / SEGMENTS_CERCLE))
            for k in range(SEGMENTS_CERCLE)]


def _contours(forme: dict) -> tuple[list, list | None, float | None]:
    """(contour extérieur, contour du trou ou None, paroi ou None), en (u, v)."""
    t = forme["type"]
    if t == "extrusion":
        pts = forme.get("points")
        if not (isinstance(pts, (list, tuple)) and 3 <= len(pts) <= 500):
            raise ErreurMCP("“points” must be a list of 3 to 500 points [u, v].")
        contour = [_point(p, "points") for p in pts]
        if piece._se_croise(contour):
            raise ErreurMCP("The extrusion outline crosses itself: give the points in order around the shape.")
        return contour, None, None
    u, v = _point(forme.get("centre"), "centre")
    paroi = None
    if t == "cylindre":
        r = _nombre(forme, "rayon_mm", 0.2, DIMENSION_MAX_MM / 2)
        if forme.get("paroi_mm") is not None:
            paroi = _nombre(forme, "paroi_mm", 0.1, r - 0.1)
        return _cercle(u, v, r), _cercle(u, v, r - paroi) if paroi else None, paroi
    largeur, profondeur = _nombre(forme, "largeur_mm", 0.2, DIMENSION_MAX_MM), _nombre(forme, "profondeur_mm", 0.2, DIMENSION_MAX_MM)
    rayon = _nombre(forme, "rayon_coin_mm", 0, min(largeur, profondeur) / 2 - 0.01, defaut=0)
    if forme.get("paroi_mm") is not None:
        paroi = _nombre(forme, "paroi_mm", 0.1, min(largeur, profondeur) / 2 - 0.1)
    trou = _rectangle(u, v, largeur - 2 * paroi, profondeur - 2 * paroi, max(0.0, rayon - paroi)) if paroi else None
    return _rectangle(u, v, largeur, profondeur, rayon), trou, paroi


def _solide(m, forme: dict):
    """(solide manifold de la forme, paroi ou None)."""
    z = _nombre(forme, "z_bas_mm", 0, HAUTEUR_MAX_MM)
    h = _nombre(forme, "hauteur_mm", 0.1, HAUTEUR_MAX_MM)
    exterieur, trou, paroi = _contours(forme)

    def prisme(contour):
        plan = [(u, -v) for u, v in contour]                 # repère STL
        if piece._aire(plan) < 0:
            plan.reverse()                                   # manifold ne remplit que les contours en sens direct
        return m.Manifold.extrude(m.CrossSection([plan]), h).translate((0, 0, z))

    solide = prisme(exterieur)
    return (solide - prisme(trou) if trou else solide), paroi


def assembler(formes: list[dict], plateau: tuple[float, float] | None) -> tuple[list[stl.Triangle], list[str]]:
    """(triangles du STL, avertissements). Refuse toute pièce qu'on ne pourrait pas imprimer ou poser."""
    m = _manifold()
    if not isinstance(formes, list) or not formes:
        raise ErreurMCP("A part needs at least one shape.")
    if len(formes) > FORMES_MAX:
        raise ErreurMCP(f"Too many shapes (maximum {FORMES_MAX}).")
    total, avertissements = None, []
    for k, forme in enumerate(formes, start=1):
        try:
            if not isinstance(forme, dict) or forme.get("type") not in TYPES:
                raise ErreurMCP(f"“type” must be one of: {', '.join(TYPES)}.")
            operation = forme.get("operation", "ajouter")
            if operation not in OPERATIONS:
                raise ErreurMCP("“operation” must be “ajouter” (add) or “retirer” (cut).")
            admis = ("type", "operation", "z_bas_mm", "hauteur_mm", *_CHAMPS[forme["type"]])
            inconnus = [c for c in forme if c not in admis]
            if inconnus:
                raise ErreurMCP(f"Unknown field(s): {', '.join(inconnus)}. A {forme['type']} takes: {', '.join(admis)}.")
            solide, paroi = _solide(m, forme)
            if total is None:
                if operation == "retirer":
                    raise ErreurMCP("The first shape must be added, not cut.")
                total = solide
            else:
                total = total + solide if operation == "ajouter" else total - solide
        except ErreurMCP as e:
            raise ErreurMCP(f"Shape {k}: {e}") from None
        if paroi is not None and paroi < PAROI_FINE_MM and operation == "ajouter":
            avertissements.append(f"Shape {k}: a {paroi:g} mm wall is hard to print (use at least {PAROI_FINE_MM:g} mm).")
    if total.is_empty():
        raise ErreurMCP("Nothing left of the part: the cuts removed everything.")
    morceaux = len(total.decompose())
    if morceaux > 1:
        raise ErreurMCP(f"The shapes make {morceaux} separate pieces: they must touch or overlap to print as one part.")
    xmin, ymin, zmin, xmax, ymax, _ = total.bounding_box()
    if zmin > 1e-3:
        raise ErreurMCP("Nothing rests on the table: the lowest shape must start at z = 0 (z_bas_mm: 0).")
    if plateau and (xmax - xmin > plateau[0] or ymax - ymin > plateau[1]):
        raise ErreurMCP(f"The part ({xmax - xmin:g} × {ymax - ymin:g} mm) is larger than the table ({plateau[0]:g} × {plateau[1]:g} mm).")
    maillage = total.to_mesh()
    sommets = [tuple(float(c) for c in s[:3]) for s in maillage.vert_properties]
    return [tuple(sommets[int(i)] for i in t) for t in maillage.tri_verts], avertissements


def plateau_de(cfg: dict) -> tuple[float, float] | None:
    calib = cfg.get("calibration") or {}
    l, p = calib.get("largeur_mm"), calib.get("profondeur_mm")
    return (float(l), float(p)) if isinstance(l, (int, float)) and isinstance(p, (int, float)) else None


def _slug(nom: str) -> str:
    texte = unicodedata.normalize("NFD", nom.lower())
    texte = "".join(c for c in texte if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", "-", texte).strip("-")[:40].strip("-") or "part"


def _centre_et_taille(boucle: list) -> tuple[list[float], list[float]]:
    """Boucle en repère STL → centre [u, v] et taille [largeur, profondeur]."""
    xs, ys = [p[0] for p in boucle], [p[1] for p in boucle]
    return ([round((min(xs) + max(xs)) / 2, 2), round(-(min(ys) + max(ys)) / 2, 2)],
            [round(max(xs) - min(xs), 2), round(max(ys) - min(ys), 2)])


def decrire_faces(analyse: dict) -> list[dict]:
    """Faces horizontales utilisables, des plus grandes aux plus petites, en coordonnées des formes."""
    bas = min(s[2] for s in analyse["sommets"])
    sortie = []
    for f in analyse["faces"]:
        if f["nature"] == "other" or not f["boucles"]:
            continue
        centre, taille = _centre_et_taille(f["boucles"][0])
        sortie.append({"face": f["id"], "hauteur_mm": round(f["z"] - bas, 3), "nature": f["nature"],
                       "largeur_gorge_mm": f["largeur_mm"], "centre": centre, "taille_mm": taille,
                       "aire_mm2": f["aire_mm2"]})
    return sortie[:FACES_MAX]


def creer_piece(ctx, nom: str, formes: list[dict]) -> dict:
    if not isinstance(nom, str) or not nom.strip():
        raise ErreurMCP("The part name is required.")
    triangles, avertissements = assembler(formes, plateau_de(ctx.lire_config()))
    try:
        donnees = stl.ecrire_stl(triangles)
        analyse = piece.analyser(stl.lire_stl(donnees))
    except stl.ErreurPiece as e:
        raise ErreurMCP(str(e)) from None
    ouvertes = piece.aretes_ouvertes(analyse)
    if ouvertes:                       # l'app refuserait la pièce au moment de calculer les hauteurs
        raise ErreurMCP("The shapes make a mesh that is not closed: avoid shapes that only touch along an edge, overlap them.")
    identifiant = secrets.token_hex(8)
    nom_fichier = f"{_slug(nom)}-{identifiant[:6]}.stl"
    ctx.dossier_pieces.mkdir(parents=True, exist_ok=True)
    (ctx.dossier_pieces / f"{identifiant}.stl").write_bytes(donnees)
    (ctx.dossier_pieces / f"{identifiant}.json").write_text(json.dumps({"nom": nom_fichier}), encoding="utf-8")
    try:
        ctx.dossier_impression.mkdir(parents=True, exist_ok=True)
        a_imprimer = ctx.dossier_impression / nom_fichier
        a_imprimer.write_bytes(donnees)
    except OSError:                    # dossier de téléchargement inaccessible : l'original reste utilisable
        a_imprimer = ctx.dossier_pieces / f"{identifiant}.stl"
        avertissements.append("Could not write to the download folder: the file to print is in the app's data folder.")
    dims = analyse["dimensions"]
    return {"id_piece": identifiant, "nom": nom_fichier, "dimensions_mm": dims, "fichier_a_imprimer": str(Path(a_imprimer)),
            "faces": decrire_faces(analyse), "avertissements": avertissements}
