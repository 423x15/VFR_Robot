"""Outils image du MCP : poser une image sur le plateau d'une recette, et montrer le dessin à Claude.

Le MCP n'a pas de réseau : l'image est un fichier local (c'est Claude qui la télécharge). Une copie normalisée est rangée
dans `ctx.dossier_images`, la recette note seulement son identifiant et sa position (`image_fond`).
"""
from __future__ import annotations

import hashlib
import io
import math
from pathlib import Path

from PIL import Image, ImageOps

from serveur_mcp import formes, rendu
from serveur_mcp.erreurs import ErreurMCP
from services import recettes
from services.recettes import COORD_MAX, ErreurRecette

OCTETS_MAX = 20 * 1024 * 1024
PIXELS_MAX = 40_000_000
COTE_RANGE_PX = 1600
LARGEUR_DEFAUT_MM = 100.0
LARGEUR_MIN_MM, LARGEUR_MAX_MM = 5.0, 2000.0
MARGE_VUE_MM = 5.0
ZONE_MIN_MM = 2.0
ECART_PROPORTIONS_MAX = 1.35          # photo prise à peu près de face : au-delà, largeur/hauteur ou ordre des coins faux
ANGLE_MIN_DEG, ANGLE_MAX_DEG = 20, 160
COTE_MIN_SOURCE_PX = 20               # en dessous, l'objet est trop petit sur la photo pour être précis
TOLERANCE_COIN_MM = 3.0
_FORMATS = ("PNG", "JPEG", "WEBP")
_TROP_GRANDE = "The image is too large (20 MB and 40 megapixels at most)."
_ILLISIBLE = "Not a readable PNG, JPEG or WebP image."


def _plateau(ctx) -> tuple[float, float] | None:
    calib = ctx.lire_config().get("calibration") or {}
    largeur, profondeur = calib.get("largeur_mm"), calib.get("profondeur_mm")
    return (largeur, profondeur) if largeur and profondeur else None


def _lire_image(fichier: str) -> Image.Image:
    """Image RGB à l'endroit (rotation EXIF), transparence posée sur blanc, réduite à COTE_RANGE_PX."""
    chemin = Path(fichier).expanduser()
    # Un chemin réseau (\\\\serveur\\partage) ou de périphérique ferait sortir le MCP du PC : refusé avant tout accès disque.
    if str(chemin).replace("\\", "/").startswith("//") or not chemin.is_absolute():
        raise ErreurMCP("Give the full path of a file on this computer (network paths are not allowed).")
    if not chemin.is_file():
        raise ErreurMCP(f"Image file not found: {fichier}")
    if chemin.stat().st_size > OCTETS_MAX:
        raise ErreurMCP(_TROP_GRANDE)
    try:
        with Image.open(chemin, formats=_FORMATS) as source:
            if source.width * source.height > PIXELS_MAX:
                raise ErreurMCP(_TROP_GRANDE)
            droite = ImageOps.exif_transpose(source).convert("RGBA")
    except Image.DecompressionBombError:
        raise ErreurMCP(_TROP_GRANDE) from None
    except (OSError, ValueError, SyntaxError):                       # SyntaxError : PNG abîmé
        raise ErreurMCP(_ILLISIBLE) from None
    img = Image.alpha_composite(Image.new("RGBA", droite.size, "white"), droite).convert("RGB")
    img.thumbnail((COTE_RANGE_PX, COTE_RANGE_PX))
    return img


def _ranger(ctx, img: Image.Image) -> str:
    tampon = io.BytesIO()
    img.save(tampon, "PNG")
    donnees = tampon.getvalue()
    id_image = hashlib.sha256(donnees).hexdigest()[:16]
    ctx.dossier_images.mkdir(parents=True, exist_ok=True)
    (ctx.dossier_images / f"{id_image}.png").write_bytes(donnees)
    return id_image


def _rectangle(fond: dict, img: Image.Image) -> tuple[float, float, float, float]:
    demi_l = fond["largeur_mm"] / 2
    demi_h = demi_l * img.height / img.width
    return fond["u"] - demi_l, fond["v"] - demi_h, fond["u"] + demi_l, fond["v"] + demi_h


def importer_image(ctx, id_: str, fichier: str, u: float | None = None, v: float | None = None,
                   largeur_mm: float | None = None) -> tuple[dict, bytes]:
    """Pose l'image sur le plateau de la recette. Renvoie le résumé et la vue graduée de l'image (PNG)."""
    try:
        recettes.lire(id_, ctx.dossier)                              # recette inconnue : rien n'est écrit
    except ErreurRecette as e:
        raise ErreurMCP(str(e)) from None
    img = _lire_image(fichier)
    plateau = _plateau(ctx)
    ratio = img.height / img.width
    if largeur_mm is None:
        largeur = LARGEUR_DEFAUT_MM
        if plateau:
            largeur = min(largeur, plateau[0], plateau[1] / ratio)
    else:
        largeur = formes._borne(largeur_mm, "largeur_mm", LARGEUR_MIN_MM, LARGEUR_MAX_MM)
    hauteur = largeur * ratio
    centre = (plateau[0] / 2, plateau[1] / 2) if plateau else (largeur / 2, hauteur / 2)
    u = centre[0] if u is None else formes._borne(u, "u", -COORD_MAX, COORD_MAX)
    v = centre[1] if v is None else formes._borne(v, "v", -COORD_MAX, COORD_MAX)
    return _poser(ctx, id_, img, {"id": _ranger(ctx, img), "u": u, "v": v, "largeur_mm": largeur}, [],
                  "Image placed. Zoom on each area with apercu_recette(zone=...) to read coordinates precisely, trace "
                  "with ajouter_element, then zoom again to check. For a photo of a real part, call redresser_image first.")


def _poser(ctx, id_: str, img: Image.Image, fond: dict, avertissements: list[str], message: str) -> tuple[dict, bytes]:
    """Écrit `image_fond` dans la recette ; renvoie le résumé et la vue graduée de l'image."""
    plateau = _plateau(ctx)
    try:
        r = recettes.mettre_a_jour(id_, lambda corps: {**corps, "image_fond": fond}, ctx.dossier)
    except ErreurRecette as e:
        raise ErreurMCP(str(e)) from None
    u0, v0, u1, v1 = _rectangle(fond, img)
    if plateau and (u0 < -1e-6 or v0 < -1e-6 or u1 > plateau[0] + 1e-6 or v1 > plateau[1] + 1e-6):
        avertissements = [*avertissements, "The image goes outside the table."]
    vue = rendu.dessiner((u0 - MARGE_VUE_MM, v0 - MARGE_VUE_MM, u1 + MARGE_VUE_MM, v1 + MARGE_VUE_MM),
                         fond=(img, fond), plateau=plateau)
    return {"id": r["id"], "version": r["version"], "image_fond": fond, "hauteur_mm": v1 - v0,
            "avertissements": avertissements, "message": message}, vue


def _resoudre(systeme: list[list[float]]) -> list[float]:
    """Système linéaire (matrice augmentée) par pivot de Gauss."""
    n = len(systeme)
    for col in range(n):
        pivot = max(range(col, n), key=lambda i: abs(systeme[i][col]))
        if abs(systeme[pivot][col]) < 1e-9:
            raise ErreurMCP("These corners do not make a usable shape: check them.")
        systeme[col], systeme[pivot] = systeme[pivot], systeme[col]
        for i in range(n):
            if i != col:
                f = systeme[i][col] / systeme[col][col]
                systeme[i] = [a - f * b for a, b in zip(systeme[i], systeme[col])]
    return [systeme[i][n] / systeme[i][i] for i in range(n)]


def _perspective(img: Image.Image, coins_px: list, taille: tuple[int, int]) -> Image.Image:
    """Le quadrilatère `coins_px` (haut-gauche, haut-droit, bas-droit, bas-gauche) devient un rectangle de `taille`."""
    l, h = taille
    systeme = []
    for (x, y), (sx, sy) in zip([(0, 0), (l, 0), (l, h), (0, h)], coins_px):      # sortie -> source, comme le veut Pillow
        systeme.append([x, y, 1, 0, 0, 0, -sx * x, -sx * y, sx])
        systeme.append([0, 0, 0, x, y, 1, -sy * x, -sy * y, sy])
    return img.transform(taille, Image.Transform.PERSPECTIVE, _resoudre(systeme), Image.Resampling.BICUBIC,
                         fillcolor="white")


def _coins(coins) -> list[list[float]]:
    if not (isinstance(coins, (list, tuple)) and len(coins) == 4):
        raise ErreurMCP("Give the 4 corners [u, v]: top-left, top-right, bottom-right, bottom-left.")
    pts = [formes._pt(c, "corner") for c in coins]
    for i in range(4):
        a, b, c = pts[i], pts[(i + 1) % 4], pts[(i + 2) % 4]
        # v vers le bas : dans le bon ordre, chaque virage est dans le même sens (produit vectoriel positif)
        if (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) <= 1e-6:
            raise ErreurMCP("Wrong corners: give them clockwise as seen in the picture: top-left, top-right, "
                            "bottom-right, bottom-left.")
        angle = math.degrees(math.acos(max(-1.0, min(1.0, ((a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1]))
                                                     / (math.dist(a, b) * math.dist(c, b))))))
        if not ANGLE_MIN_DEG <= angle <= ANGLE_MAX_DEG:
            raise ErreurMCP("Wrong corners: they do not look like the 4 corners of a rectangle. Zoom on each one again.")
    return pts


def redresser_image(ctx, id_: str, coins, largeur_mm: float, hauteur_mm: float, u: float | None = None,
                    v: float | None = None) -> tuple[dict, bytes]:
    """Remet à plat l'objet photographié : ses 4 coins (lus sur le plateau) deviennent un rectangle à ses vraies
    dimensions, qui remplace l'image de la recette."""
    try:
        r = recettes.lire(id_, ctx.dossier)
    except ErreurRecette as e:
        raise ErreurMCP(str(e)) from None
    pose = r.get("image_fond")
    if not pose:
        raise ErreurMCP("This recipe has no picture yet: call importer_image first.")
    largeur = formes._borne(largeur_mm, "largeur_mm", LARGEUR_MIN_MM, LARGEUR_MAX_MM)
    hauteur = formes._borne(hauteur_mm, "hauteur_mm", LARGEUR_MIN_MM, LARGEUR_MAX_MM)
    pts = _coins(coins)
    try:
        with Image.open(ctx.dossier_images / f"{pose['id']}.png") as source:
            img = source.convert("RGB")
    except (OSError, ValueError):
        raise ErreurMCP("The background image file is not on this computer: import it again.") from None
    gauche, haut, droite, bas = _rectangle(pose, img)
    t = TOLERANCE_COIN_MM
    if any(not (gauche - t <= a <= droite + t and haut - t <= b <= bas + t) for a, b in pts):
        raise ErreurMCP("A corner is outside the picture: read the corners on the picture again.")
    # proportions vues sur la photo contre proportions annoncées : sinon l'image serait étirée sans qu'on le voie
    dessus, droit, dessous, gauche_ = (math.dist(a, b) for a, b in zip(pts, pts[1:] + pts[:1]))
    ecart = ((dessus + dessous) / (droit + gauche_)) / (largeur / hauteur)
    if not 1 / ECART_PROPORTIONS_MAX <= ecart <= ECART_PROPORTIONS_MAX:
        raise ErreurMCP("The width and height do not match the shape in the picture: they may be swapped, or the first "
                        "corner is not the top-left one. If both are right, take the photo from straight above.")
    par_mm = img.width / pose["largeur_mm"]
    coins_px = [((a - gauche) * par_mm, (b - haut) * par_mm) for a, b in pts]
    if min(math.dist(a, b) for a, b in zip(coins_px, coins_px[1:] + coins_px[:1])) < COTE_MIN_SOURCE_PX:
        raise ErreurMCP("The object is too small in the picture: take a closer photo.")
    # grand côté toujours à la taille rangée : la hauteur, déduite des pixels, reste juste au dixième de mm
    densite = COTE_RANGE_PX / max(largeur, hauteur)
    plat = _perspective(img, coins_px, (max(2, round(largeur * densite)), max(2, round(hauteur * densite))))
    plateau = _plateau(ctx)
    centre = (plateau[0] / 2, plateau[1] / 2) if plateau else (largeur / 2, hauteur / 2)
    u = centre[0] if u is None else formes._borne(u, "u", -COORD_MAX, COORD_MAX)
    v = centre[1] if v is None else formes._borne(v, "v", -COORD_MAX, COORD_MAX)
    avertissements = ["The beads already drawn did not move: check them or draw them again."] if r["elements"] else []
    return _poser(ctx, id_, plat, {"id": _ranger(ctx, plat), "u": u, "v": v, "largeur_mm": largeur}, avertissements,
                  "Picture straightened to its real size. Zoom on each area with apercu_recette(zone=...) to place beads "
                  "and dots precisely.")


def _points(e: dict) -> list:
    return [[e["x"], e["y"]]] if e.get("type") == "point" else e.get("chemin") or []


def _boite(points: list) -> tuple[float, float, float, float]:
    us, vs = [p[0] for p in points], [p[1] for p in points]
    return min(us), min(vs), max(us), max(vs)


def _zone(zone) -> tuple[float, float, float, float]:
    if not (isinstance(zone, (list, tuple)) and len(zone) == 4):
        raise ErreurMCP("“zone” must be [u_min, v_min, u_max, v_max] in mm.")
    u0, v0, u1, v1 = (formes._borne(x, "zone", -COORD_MAX, COORD_MAX) for x in zone)
    if not (ZONE_MIN_MM <= u1 - u0 <= LARGEUR_MAX_MM and ZONE_MIN_MM <= v1 - v0 <= LARGEUR_MAX_MM):
        raise ErreurMCP(f"The zone must be {ZONE_MIN_MM:g} to {LARGEUR_MAX_MM:g} mm wide and high.")
    return u0, v0, u1, v1


def apercu_recette(ctx, id_: str, zone=None) -> tuple[dict, bytes]:
    """Vue du dessus de la recette : image de fond estompée, éléments étiquetés, hors plateau en rouge.
    Avec `zone` : zoom sur cette partie, image nette pour y lire des détails."""
    zoom = _zone(zone) if zone is not None else None
    try:
        r = recettes.lire(id_, ctx.dossier)
    except ErreurRecette as e:
        raise ErreurMCP(str(e)) from None
    elements, plateau, notes = r["elements"], _plateau(ctx), []
    fond, dessines = None, [p for e in elements for p in _points(e)]
    pose = r.get("image_fond")
    if pose:
        try:
            with Image.open(ctx.dossier_images / f"{pose['id']}.png") as source:
                fond = (source.convert("RGB"), pose)
        except (OSError, ValueError):
            notes.append("The background image file is not on this computer.")
    if fond:
        u0, v0, u1, v1 = _rectangle(pose, fond[0])
        dessines += [[u0, v0], [u1, v1]]
    if plateau:
        cadre = _boite([[0, 0], list(plateau), *dessines])
    else:
        notes.append("The table is not calibrated: the frame fits the drawing.")
        if dessines:
            u0, v0, u1, v1 = _boite(dessines)
            cadre = (u0 - MARGE_VUE_MM, v0 - MARGE_VUE_MM, u1 + MARGE_VUE_MM, v1 + MARGE_VUE_MM)
        else:
            cadre = (0, 0, 100, 100)
    hors = [e.get("id") for e in elements
            if plateau and any(not (-1e-6 <= a <= plateau[0] + 1e-6 and -1e-6 <= b <= plateau[1] + 1e-6)
                               for a, b in _points(e))]
    remplies = [e.get("id") for e in elements if e.get("remplissage")]
    if remplies:
        notes.append("Fill lines are not drawn.")
    cadre = zoom or cadre
    png = rendu.dessiner(cadre, fond=fond, estompe=zoom is None, elements=elements, plateau=plateau, piece=r.get("piece"),
                         rouges=set(hors))
    return {"cadre_mm": list(cadre), "plateau_mm": list(plateau) if plateau else None, "hors_plateau": hors,
            "remplies": remplies, "notes": notes}, png
