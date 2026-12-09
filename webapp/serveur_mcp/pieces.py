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

from serveur_mcp import formes, outils, verification
from serveur_mcp.erreurs import ErreurMCP
from services import piece, recettes, stl
from services.recettes import ErreurRecette
from services.relief import Relief

FORMES_MAX = 200
DIMENSION_MAX_MM = 500.0
HAUTEUR_MAX_MM = 100.0
PAROI_FINE_MM = 0.8
SEGMENTS_CERCLE = 96
SEGMENTS_COIN = 12
FACES_MAX = 30
ETAPES_MAX = 24                      # étapes de construction rejouées par la vue Live
ETAPES_TRIANGLES_MAX = 100_000       # au total : au-delà on ne garde que la pièce finie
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


def _nombre(forme: dict, cle: str, bas: float, haut: float) -> float:
    v = forme.get(cle)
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
    rayon = (_nombre(forme, "rayon_coin_mm", 0, min(largeur, profondeur) / 2 - 0.01)
             if forme.get("rayon_coin_mm") is not None else 0.0)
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


def _maillage(solide) -> tuple[list, list]:
    """(sommets, triangles par indices) d'un solide manifold."""
    m = solide.to_mesh()
    return ([tuple(float(c) for c in s[:3]) for s in m.vert_properties], [[int(i) for i in t] for t in m.tri_verts])


def _etapes(construction: list) -> list[dict]:
    """La pièce après chaque forme, réparties sur `ETAPES_MAX` au plus (la dernière est toujours la pièce finie)."""
    n = len(construction)
    gardees = sorted({round(k * (n - 1) / max(1, min(n, ETAPES_MAX) - 1)) for k in range(min(n, ETAPES_MAX))} | {n - 1})
    sortie, total = [], 0
    for k in reversed(gardees):
        solide, retire = construction[k]
        sommets, triangles = _maillage(solide)
        total += len(triangles)
        if sortie and total > ETAPES_TRIANGLES_MAX:
            break
        sortie.append({"retire": retire, "sommets": [[round(c, 3) for c in s] for s in sommets], "triangles": triangles})
    return sortie[::-1]


def assembler(formes: list[dict], plateau: tuple[float, float] | None) -> tuple[list[stl.Triangle], list[str], list[dict]]:
    """(triangles du STL, avertissements, étapes). Refuse toute pièce qu'on ne pourrait pas imprimer ou poser."""
    m = _manifold()
    if not isinstance(formes, list) or not formes:
        raise ErreurMCP("A part needs at least one shape.")
    if len(formes) > FORMES_MAX:
        raise ErreurMCP(f"Too many shapes (maximum {FORMES_MAX}).")
    total, avertissements, construction = None, [], []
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
            if solide.is_empty():
                raise ErreurMCP("this shape has no area: check its points and sizes.")
            if total is None:
                if operation == "retirer":
                    raise ErreurMCP("The first shape must be added, not cut.")
                total = solide
            else:
                total = total + solide if operation == "ajouter" else total - solide
        except ErreurMCP as e:
            raise ErreurMCP(f"Shape {k}: {e}") from None
        if not total.is_empty():
            construction.append((total, operation == "retirer"))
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
    sommets, triangles = _maillage(total)
    return [tuple(sommets[i] for i in t) for t in triangles], avertissements, _etapes(construction)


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
    triangles, avertissements, etapes = assembler(formes, plateau_de(ctx.lire_config()))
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
    (ctx.dossier_pieces / f"{identifiant}.etapes.json").write_text(json.dumps({"etapes": etapes}), encoding="utf-8")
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


# ------------------------------------------------------------------ pose dans une recette, cordons sur la pièce

MARGE_DEFAUT_MM = 5                   # = MARGE_DEFAUT_MM de l'Atelier (front/js/pages/atelier/piece.js)
_ID_PIECE = re.compile(r"[0-9a-f]{16}")
OPERATIONS_CORDON = ("outline", "centerline")


def _charger(ctx, id_piece) -> tuple[str, list, dict]:
    """(nom, triangles, analyse) d'une pièce gardée par l'app (créée ici ou importée dans l'Atelier)."""
    if not isinstance(id_piece, str) or not _ID_PIECE.fullmatch(id_piece):
        raise ErreurMCP("Part not found.")
    try:
        donnees = (ctx.dossier_pieces / f"{id_piece}.stl").read_bytes()
    except FileNotFoundError:
        raise ErreurMCP("Part not found: create it with creer_piece first.") from None
    try:
        nom = json.loads((ctx.dossier_pieces / f"{id_piece}.json").read_text(encoding="utf-8"))["nom"]
    except (OSError, ValueError, KeyError, TypeError):
        nom = "part.stl"
    try:
        triangles = stl.lire_stl(donnees)
        return nom, triangles, piece.analyser(triangles)
    except stl.ErreurPiece as e:
        raise ErreurMCP(str(e)) from None


def _sur_le_plateau(analyse: dict, relief: Relief) -> list[dict]:
    """Les faces de `decrire_faces`, centres en repère plateau pour la pose donnée."""
    xs, ys = ([s[i] for s in analyse["sommets"]] for i in (0, 1))
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    sortie = []
    for f in decrire_faces(analyse):
        u, v = f["centre"]                                       # repère des formes : u = x, v = -y
        sortie.append({**f, "centre": [round(c, 2) for c in relief.vers_plateau(u - cx, v + cy)]})
    return sortie


def _suivre(element: dict, avant: dict, apres: dict) -> dict:
    """Élément posé sur la pièce quand sa pose change (même règle que `suivrePiece` de l'Atelier)."""
    a, b = math.radians(avant["angle_deg"]), math.radians(apres["angle_deg"])

    def bouger(u, v):
        du, dv = u - avant["u"], v - avant["v"]
        x, y = du * math.cos(a) + dv * math.sin(a), -du * math.sin(a) + dv * math.cos(a)
        return [apres["u"] + x * math.cos(b) - y * math.sin(b), apres["v"] + x * math.sin(b) + y * math.cos(b)]

    if element["type"] == "point":
        x, y = bouger(element["x"], element["y"])
        return {**element, "x": x, "y": y}
    sortie = {**element, "chemin": [bouger(*p) for p in element["chemin"]]}
    params = dict(element.get("params") or {})
    if "centre" in params:
        params["centre"] = bouger(*params["centre"])
    if "points_cles" in params:
        params["points_cles"] = [{**k, **dict(zip(("u", "v"), bouger(k["u"], k["v"])))} for k in params["points_cles"]]
    delta = apres["angle_deg"] - avant["angle_deg"]
    if delta:
        params.pop("modele", None)                       # un rectangle tourné redevient une courbe ordinaire
        if element.get("forme") == "spirale":            # son orientation n'est pas un paramètre
            sortie["forme"], params = "libre", {}
        if element.get("remplissage"):
            r = element["remplissage"]
            sortie["remplissage"] = {**r, "angle_deg": (r.get("angle_deg", 0) + delta) % 180}
    sortie["params"] = params
    return sortie


def placer_piece(ctx, id_recette: str, id_piece: str, u: float | None = None, v: float | None = None,
                 angle_deg: float = 0.0) -> dict:
    nom, triangles, analyse = _charger(ctx, id_piece)
    if piece.aretes_ouvertes(analyse):
        raise ErreurMCP("This part's mesh is not closed: the app cannot use it. Repair it or create it again.")
    plateau = plateau_de(ctx.lire_config())
    if (u is None or v is None) and plateau is None:
        raise ErreurMCP("The table is not calibrated: give u and v.")
    pose = {"u": u if u is not None else plateau[0] / 2, "v": v if v is not None else plateau[1] / 2, "angle_deg": angle_deg}
    pose = {k: _nombre(pose, k, -2000, 2000) for k in pose}
    pose["angle_deg"] = math.fmod(pose["angle_deg"], 360)             # l'app refuse au-delà de ±360
    relief = Relief(triangles, pose)
    if plateau and any(not (-1e-6 <= a <= plateau[0] + 1e-6 and -1e-6 <= b <= plateau[1] + 1e-6) for a, b in relief.empreinte):
        raise ErreurMCP(f"The part would be outside the table ({plateau[0]:g} × {plateau[1]:g} mm): move it inward.")
    champ = {"id": id_piece, "nom": nom, "pose": pose, "z0": None, "marge": MARGE_DEFAUT_MM,
             "hauteur_max": relief.hauteur_max, "empreinte": relief.empreinte_locale, "point_haut": relief.point_haut_local}

    def transformer(corps: dict) -> dict:
        ancienne, elements = corps.get("piece"), corps["elements"]
        if ancienne:
            try:
                dessus = [verification.sur_la_piece(e, ancienne) for e in elements]
            except (KeyError, TypeError, ValueError):        # pièce d'une ancienne forme : on ne déplace rien
                dessus = [False] * len(elements)
            if ancienne.get("id") != id_piece and any(dessus):
                raise ErreurMCP(f"{sum(dessus)} element(s) lie on the recipe's current part: create a new recipe for another part.")
            elements = [_suivre(e, ancienne["pose"], pose) if d else e for e, d in zip(elements, dessus)]
        return {**corps, "piece": champ, "elements": elements}
    try:
        r = recettes.mettre_a_jour(id_recette, transformer, ctx.dossier)
    except ErreurRecette as e:
        raise ErreurMCP(str(e)) from None
    return {"id": r["id"], "version": r["version"], "pose": pose, "faces": _sur_le_plateau(analyse, relief)}


def ajouter_cordon_sur_piece(ctx, id_recette: str, face: int, operation: str = "outline", retrait_mm: float = 0.0,
                             profil: dict | None = None) -> dict:
    if operation not in OPERATIONS_CORDON:
        raise ErreurMCP("“operation” must be “outline” (edge of a face) or “centerline” (middle of a groove).")
    infos = {}

    def transformer(corps: dict) -> dict:
        posee = corps.get("piece")
        if not posee:
            raise ErreurMCP("This recipe has no part: call placer_piece first.")
        _, triangles, analyse = _charger(ctx, posee["id"])
        try:
            t = (piece.ligne_mediane(analyse, face) if operation == "centerline"
                 else piece.contour(analyse, face, _nombre({"retrait_mm": retrait_mm}, "retrait_mm", 0, DIMENSION_MAX_MM)))
        except stl.ErreurPiece as e:
            raise ErreurMCP(str(e)) from None
        relief = Relief(triangles, posee["pose"])
        chemin = [[round(c, 3) for c in relief.vers_plateau(*p)] for p in t["chemin_local"]]
        infos.update(element_id=outils.prochain_id(corps["elements"]), longueur_mm=t["longueur_mm"],
                     largeur_gorge_mm=t["largeur_mm"])
        element = formes.construire_element("polyligne", {"points": chemin}, infos["element_id"], profil_=profil)
        return {**corps, "elements": [*corps["elements"], element]}
    try:
        r = recettes.mettre_a_jour(id_recette, transformer, ctx.dossier)
    except ErreurRecette as e:
        raise ErreurMCP(str(e)) from None
    return {"id": r["id"], "version": r["version"], **infos}
