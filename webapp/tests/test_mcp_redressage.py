"""redresser_image : une photo prise de travers est remise à plat, à ses vraies dimensions."""
import io

import pytest
from PIL import Image, ImageDraw

from serveur_mcp import images, index, outils
from serveur_mcp.erreurs import ErreurMCP
from services import config

# Trapèze (carte vue en perspective) sur une photo de 200 × 100 px posée à 1 mm par pixel, coin haut-gauche en (0, 0).
COINS = [[60, 10], [140, 10], [180, 90], [20, 90]]


@pytest.fixture
def ctx(tmp_path):
    cfg = config.read_config(tmp_path / "absent.json")
    cfg["calibration"] = {"largeur_mm": 300, "profondeur_mm": 200}
    dossier = tmp_path / "recettes"
    return outils.Contexte(dossier=dossier, lire_config=lambda: cfg, index=index.Index(dossier, tmp_path / "i.json", None))


@pytest.fixture
def id_(ctx, tmp_path):
    photo = Image.new("RGB", (200, 100), "white")
    trait = ImageDraw.Draw(photo)
    trait.polygon([tuple(c) for c in COINS], fill="black")
    trait.ellipse([97, 34, 103, 40], fill=(255, 0, 0))               # croisement des diagonales = centre réel de la carte
    photo.save(tmp_path / "photo.png")
    id_ = outils.creer_recette(ctx, "Board")["id"]
    images.importer_image(ctx, id_, str(tmp_path / "photo.png"), u=100, v=50, largeur_mm=200)
    return id_


def rangee(ctx, fond):
    return Image.open(ctx.dossier_images / f"{fond['id']}.png").convert("RGB")


def test_carte_remise_a_plat_aux_dimensions_donnees(ctx, id_):
    r, png = images.redresser_image(ctx, id_, COINS, 100, 60)
    fond = r["image_fond"]
    assert (fond["largeur_mm"], fond["u"], fond["v"]) == (100, 150, 100)
    assert r["hauteur_mm"] == pytest.approx(60, abs=0.5)
    assert outils.lire_recette(ctx, id_)["image_fond"] == fond
    img = rangee(ctx, fond)
    l, h = img.size
    for x, y in ((0.05, 0.05), (0.95, 0.05), (0.95, 0.95), (0.05, 0.95)):          # plus de blanc dans les coins
        assert max(img.getpixel((int(x * l), int(y * h)))) < 60
    rouge, vert, _ = img.getpixel((l // 2, h // 2))                  # vraie perspective : le point tombe au centre
    assert rouge > 150 and vert < 90
    assert Image.open(io.BytesIO(png)).format == "PNG" and r["avertissements"] == []


def test_cordons_deja_traces_signales(ctx, id_):
    outils.ajouter_element(ctx, id_, "point", {"x": 10, "y": 10})
    r, _ = images.redresser_image(ctx, id_, COINS, 100, 60)
    assert r["avertissements"] == ["The beads already drawn did not move: check them or draw them again."]


@pytest.mark.parametrize("coins", [
    COINS[:3],                                                        # trois coins
    [COINS[0], COINS[2], COINS[1], COINS[3]],                         # ordre croisé
    [COINS[1], COINS[0], COINS[3], COINS[2]],                         # sens inverse : image en miroir
    [[10, 10], [10, 10], [10, 10], [10, 10]],
    [[0, 0], [100, 0], [100, "a"], [0, 50]],
])
def test_coins_refuses_sans_toucher_la_recette(ctx, id_, coins):
    with pytest.raises(ErreurMCP, match="corner|coins"):
        images.redresser_image(ctx, id_, coins, 100, 60)
    assert outils.lire_recette(ctx, id_)["version"] == 2


def test_sans_image_ou_dimensions_absurdes(ctx, id_):
    vide = outils.creer_recette(ctx, "Empty")["id"]
    with pytest.raises(ErreurMCP, match="no picture"):
        images.redresser_image(ctx, vide, COINS, 100, 60)
    with pytest.raises(ErreurMCP, match="hauteur_mm"):
        images.redresser_image(ctx, id_, COINS, 100, 0)


# Rectangle de 160 × 60 mm sur la photo : carte clairement en paysage.
PAYSAGE = [[20, 20], [180, 20], [180, 80], [20, 80]]


@pytest.mark.parametrize("coins,l,h", [
    (PAYSAGE, 37.5, 100),                                             # largeur et hauteur inversées
    (PAYSAGE[1:] + PAYSAGE[:1], 160, 60),                             # liste commencée au mauvais coin
])
def test_dimensions_incoherentes_avec_la_photo_refusees(ctx, id_, coins, l, h):
    with pytest.raises(ErreurMCP, match="swapped"):
        images.redresser_image(ctx, id_, coins, l, h)
    assert outils.lire_recette(ctx, id_)["version"] == 2


@pytest.mark.parametrize("coins,message", [
    ([[300, 20], [460, 20], [460, 80], [300, 80]], "outside the picture"),
    ([[0, 0], [100, 0], [200, 0.1], [0, 100]], "corner"),             # trois coins presque alignés
    ([[50, 50], [58, 50], [58, 55], [50, 55]], "too small"),
])
def test_coins_inexploitables_refuses(ctx, id_, coins, message):
    with pytest.raises(ErreurMCP, match=message):
        images.redresser_image(ctx, id_, coins, 100, 62)
    assert outils.lire_recette(ctx, id_)["version"] == 2


def test_hauteur_exacte_meme_sur_une_petite_photo(ctx, id_):
    r, _ = images.redresser_image(ctx, id_, [[50, 20], [90, 20], [90, 45], [50, 45]], 100, 62.4)   # 40 px de large
    assert r["hauteur_mm"] == pytest.approx(62.4, abs=0.1)
