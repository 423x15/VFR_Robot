"""Outils image du MCP : poser une image sur le plateau d'une recette, et montrer le dessin à Claude.

Le MCP n'a pas de réseau : l'image est un fichier local (c'est Claude qui la télécharge). Une copie normalisée est rangée
dans `ctx.dossier_images`, la recette note seulement son identifiant et sa position (`image_fond`).
"""
from __future__ import annotations

import hashlib
import io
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
    fond = {"id": _ranger(ctx, img), "u": u, "v": v, "largeur_mm": largeur}
    try:
        r = recettes.mettre_a_jour(id_, lambda corps: {**corps, "image_fond": fond}, ctx.dossier)
    except ErreurRecette as e:
        raise ErreurMCP(str(e)) from None
    u0, v0, u1, v1 = _rectangle(fond, img)
    avertissements = []
    if plateau and (u0 < -1e-6 or v0 < -1e-6 or u1 > plateau[0] + 1e-6 or v1 > plateau[1] + 1e-6):
        avertissements.append("The image goes outside the table.")
    vue = rendu.dessiner((u0 - MARGE_VUE_MM, v0 - MARGE_VUE_MM, u1 + MARGE_VUE_MM, v1 + MARGE_VUE_MM),
                         fond=(img, fond), plateau=plateau)
    return {"id": r["id"], "version": r["version"], "image_fond": fond, "hauteur_mm": hauteur,
            "avertissements": avertissements,
            "message": ("Image placed. Read coordinates on the grid (mm), then trace its edges with ajouter_element "
                        "(polyligne) and check with apercu_recette.")}, vue
