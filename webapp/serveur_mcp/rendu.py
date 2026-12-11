"""Vue du dessus du plateau, graduée en mm, rendue en PNG : ce que Claude « voit » de son dessin.

Pur : ne lit aucun fichier. Repère du plateau : u vers la droite, v vers le bas de l'image (vers l'opérateur).
"""
from __future__ import annotations

import io
import math

from PIL import Image, ImageDraw, ImageFont

COTE_PX = 1200                  # plus grand côté de la zone dessinée
MARGE_PX = 40                   # bande des graduations, à gauche et en haut
_BORD_PX = 10                   # à droite et en bas
BLEU, ROUGE = (0, 90, 255), (220, 0, 0)
GRIS_GRILLE, GRIS_PIECE, NOIR = (180, 180, 180), (110, 110, 110), (0, 0, 0)
_PAS = (1, 2, 5, 10, 20, 50, 100, 200, 500, 1000)


def _echelle(cadre) -> float:
    u0, v0, u1, v1 = cadre
    return COTE_PX / max(u1 - u0, v1 - v0)


def vers_pixel(cadre, u: float, v: float) -> tuple[float, float]:
    k = _echelle(cadre)
    return MARGE_PX + (u - cadre[0]) * k, MARGE_PX + (v - cadre[1]) * k


def pas_grille(etendue_mm: float) -> int:
    return next((p for p in _PAS if etendue_mm / p <= 15), _PAS[-1])


def _poser_fond(img: Image.Image, cadre, fond, estompe: bool) -> None:
    source, pose = fond
    largeur = pose["largeur_mm"]
    hauteur = largeur * source.height / source.width
    gauche, haut = pose["u"] - largeur / 2, pose["v"] - hauteur / 2
    # seule la partie visible est lue puis agrandie : un zoom fort ne doit pas fabriquer une image géante
    a, b = max(cadre[0], gauche), max(cadre[1], haut)
    c, d = min(cadre[2], gauche + largeur), min(cadre[3], haut + hauteur)
    if c <= a or d <= b:
        return
    k = _echelle(cadre)
    par_mm = source.width / largeur
    boite = ((a - gauche) * par_mm, (b - haut) * par_mm,
             min(source.width, (c - gauche) * par_mm), min(source.height, (d - haut) * par_mm))
    taille = (max(1, round((c - a) * k)), max(1, round((d - b) * k)))
    x, y = vers_pixel(cadre, a, b)
    reduite = source.convert("RGB").resize(taille, box=boite)
    if estompe:
        reduite = Image.blend(reduite, Image.new("RGB", taille, "white"), 0.5)
    img.paste(reduite, (round(x), round(y)))


def _grille(trait: ImageDraw.ImageDraw, cadre, police) -> None:
    u0, v0, u1, v1 = cadre
    pas = pas_grille(max(u1 - u0, v1 - v0))
    gauche, haut = vers_pixel(cadre, u0, v0)
    droite, bas = vers_pixel(cadre, u1, v1)
    for n in range(math.ceil(u0 / pas), math.floor(u1 / pas) + 1):
        x = vers_pixel(cadre, n * pas, v0)[0]
        trait.line([(x, haut), (x, bas)], fill=GRIS_GRILLE, width=1)
        trait.text((x, haut - 4), f"{n * pas}", fill=NOIR, font=police, anchor="md")
    for n in range(math.ceil(v0 / pas), math.floor(v1 / pas) + 1):
        y = vers_pixel(cadre, u0, n * pas)[1]
        trait.line([(gauche, y), (droite, y)], fill=GRIS_GRILLE, width=1)
        trait.text((gauche - 4, y), f"{n * pas}", fill=NOIR, font=police, anchor="rm")


def _coins_piece(piece: dict) -> list[tuple[float, float]]:
    """Empreinte de la pièce en repère plateau (inverse de `verification.sur_la_piece`)."""
    pose = piece["pose"]
    a = math.radians(pose["angle_deg"])
    return [(pose["u"] + x * math.cos(a) - y * math.sin(a), pose["v"] + x * math.sin(a) + y * math.cos(a))
            for x, y in piece["empreinte"]]


def dessiner(cadre, fond=None, estompe: bool = False, elements=(), plateau=None, piece: dict | None = None,
             rouges=frozenset()) -> bytes:
    """PNG de la zone `cadre` = (u0, v0, u1, v1) en mm. `fond` = (image PIL, pose `image_fond`)."""
    k = _echelle(cadre)
    taille = (MARGE_PX + round((cadre[2] - cadre[0]) * k) + _BORD_PX,
              MARGE_PX + round((cadre[3] - cadre[1]) * k) + _BORD_PX)
    img = Image.new("RGB", taille, "white")
    if fond:
        _poser_fond(img, cadre, fond, estompe)
    trait = ImageDraw.Draw(img)
    police = ImageFont.load_default(size=14)
    _grille(trait, cadre, police)
    px = lambda u, v: vers_pixel(cadre, u, v)                          # noqa: E731
    # le tracé va sur un calque, recopié dans la seule zone dessinée : en zoom, rien ne recouvre les graduations
    fond_gradue, img = img, img.copy()
    trait = ImageDraw.Draw(img)
    if plateau:
        trait.rectangle([px(0, 0), px(*plateau)], outline=NOIR, width=2)
    if piece and piece.get("empreinte"):
        coins = [px(u, v) for u, v in _coins_piece(piece)]
        trait.line([*coins, coins[0]], fill=GRIS_PIECE, width=3)
    etiquettes = []
    for e in elements:
        couleur = ROUGE if e.get("id") in rouges else BLEU
        if e.get("type") == "point":
            x, y = px(e["x"], e["y"])
            trait.ellipse([x - 6, y - 6, x + 6, y + 6], fill=couleur)
        else:
            points = [px(u, v) for u, v in e["chemin"]]
            trait.line(points, fill=couleur, width=3, joint="curve")
            x, y = points[0]
        nom = f"{e.get('id', '')} filled" if e.get("remplissage") else str(e.get("id", ""))
        etiquettes.append(((x + 6, y - 6), nom, couleur))
    for position, nom, couleur in etiquettes:                          # après les tracés, pour rester lisibles
        trait.text(position, nom, fill=couleur, font=police, anchor="ld", stroke_width=3, stroke_fill="white")
    x0, y0 = px(cadre[0], cadre[1])
    x1, y1 = px(cadre[2], cadre[3])
    zone = (round(x0) - 2, round(y0) - 2, min(taille[0], round(x1) + 3), min(taille[1], round(y1) + 3))
    fond_gradue.paste(img.crop(zone), zone[:2])
    sortie = io.BytesIO()
    fond_gradue.save(sortie, "PNG")
    return sortie.getvalue()
