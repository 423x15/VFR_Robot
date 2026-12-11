"""Rendu gradué vu de dessus."""
import io

import pytest

pytest.importorskip("PIL")

from PIL import Image                                                 # noqa: E402

from serveur_mcp import rendu                                         # noqa: E402

CADRE = (0, 0, 200, 100)
BLEU, ROUGE = (0, 90, 255), (220, 0, 0)


def ouvrir(png):
    return Image.open(io.BytesIO(png)).convert("RGB")


def pixel(img, u, v):
    x, y = rendu.vers_pixel(CADRE, u, v)
    return img.getpixel((round(x), round(y)))


def test_repere_et_taille():
    assert rendu.vers_pixel(CADRE, 0, 0) == (40, 40)
    assert rendu.vers_pixel(CADRE, 200, 100) == (1240, 640)
    assert ouvrir(rendu.dessiner(CADRE)).size == (1250, 650)


def test_pas_de_grille():
    assert [rendu.pas_grille(e) for e in (12, 100, 300, 2000)] == [1, 10, 20, 200]


def test_image_posee_au_bon_endroit_et_estompee():
    noir = Image.new("RGB", (20, 10), "black")
    pose = {"u": 55, "v": 45, "largeur_mm": 40}                     # couvre u 35..75, v 35..55
    img = ouvrir(rendu.dessiner(CADRE, fond=(noir, pose)))
    assert pixel(img, 55, 45) == (0, 0, 0) and pixel(img, 85, 45) == (255, 255, 255)
    pale = pixel(ouvrir(rendu.dessiner(CADRE, fond=(noir, pose), estompe=True)), 55, 45)
    assert 110 < pale[0] < 145


def test_cordon_bleu_et_hors_plateau_rouge():
    elements = [{"id": "e1", "type": "cordon", "chemin": [[15, 55], [95, 55]]},
                {"id": "e2", "type": "point", "x": 155, "y": 75}]
    img = ouvrir(rendu.dessiner(CADRE, elements=elements, rouges={"e2"}))
    assert pixel(img, 55, 55) == BLEU
    assert pixel(img, 155, 75) == ROUGE


def test_piece_tournee_dessinee():
    piece = {"pose": {"u": 100, "v": 50, "angle_deg": 90}, "empreinte": [[-30, -10], [30, -10], [30, 10], [-30, 10]]}
    img = ouvrir(rendu.dessiner(CADRE, piece=piece))
    assert pixel(img, 110, 35) == rendu.GRIS_PIECE                   # bord droit après un quart de tour : u = 110


def test_zoom_sur_une_partie_de_l_image():
    img = Image.new("RGB", (100, 100), "white")
    img.paste((0, 0, 0), (0, 0, 50, 100))                            # moitié gauche noire
    cadre = (40, 40, 60, 60)
    vue = ouvrir(rendu.dessiner(cadre, fond=(img, {"u": 50, "v": 50, "largeur_mm": 100})))
    def px(u, v):
        x, y = rendu.vers_pixel(cadre, u, v)
        return vue.getpixel((round(x), round(y)))
    assert px(44.5, 44.5) == (0, 0, 0) and px(55.5, 44.5) == (255, 255, 255)


def test_zoom_fort_sur_une_tres_grande_image_ne_l_agrandit_pas_en_entier(monkeypatch):
    tailles = []
    original = Image.Image.resize
    def espion(self, taille, *a, **k):
        tailles.append(taille)
        return original(self, taille, *a, **k)
    monkeypatch.setattr(Image.Image, "resize", espion)
    rendu.dessiner((0, 0, 2, 2), fond=(Image.new("RGB", (200, 200)), {"u": 0, "v": 0, "largeur_mm": 2000}))
    assert max(max(t) for t in tailles) <= rendu.COTE_PX


def test_zoom_ne_deborde_pas_sur_les_graduations():
    cadre = (10, 10, 12, 12)
    vue = ouvrir(rendu.dessiner(cadre, elements=[{"id": "e1", "type": "cordon", "chemin": [[0, 10.5], [20, 10.5]]}]))
    y = round(rendu.vers_pixel(cadre, 10, 10.5)[1])
    assert vue.getpixel((5, y)) == (255, 255, 255)                    # marge de gauche : pas de cordon
    assert vue.getpixel((600, y)) == BLEU
