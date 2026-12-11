"""Image de fond d'une recette et outils MCP importer_image / apercu_recette."""
import io

import pytest
from PIL import Image

from serveur_mcp import images, index, outils, rendu
from serveur_mcp.erreurs import ErreurMCP
from services import config, recettes

BASE = {"nom": "House", "elements": [], "reglages": {"vitesse_mm_s": 10, "debit_v": 3, "duree_point_s": 0.5,
        "hauteur_mm": 1, "hauteur_deplacement_mm": 10}}
FOND = {"id": "0123456789abcdef", "u": 100, "v": 80, "largeur_mm": 60}


def test_image_fond_gardee(tmp_path):
    r = recettes.creer({**BASE, "image_fond": FOND}, tmp_path)
    assert recettes.lire(r["id"], tmp_path)["image_fond"] == FOND
    recettes.mettre_a_jour(r["id"], lambda c: c, tmp_path)
    recettes.enregistrer(r["id"], BASE, tmp_path)                  # l'Atelier n'envoie pas le champ
    assert recettes.lire(r["id"], tmp_path)["image_fond"] == FOND


def test_recette_sans_image_sans_champ(tmp_path):
    assert "image_fond" not in recettes.creer(BASE, tmp_path)


@pytest.mark.parametrize("mauvais", [{**FOND, "id": "../x"}, {**FOND, "u": float("nan")}, {**FOND, "largeur_mm": 0}, "x"])
def test_image_fond_malformee_refusee(tmp_path, mauvais):
    with pytest.raises(recettes.ErreurRecette, match="Malformed background image"):
        recettes.creer({**BASE, "image_fond": mauvais}, tmp_path)


class FauxEmbedder:
    nom = "faux"

    def embarquer(self, textes):
        return [[0.0] for _ in textes]


@pytest.fixture
def ctx(tmp_path):
    cfg = config.read_config(tmp_path / "absent.json")
    cfg["calibration"] = {"largeur_mm": 300, "profondeur_mm": 200}
    dossier = tmp_path / "recettes"
    return outils.Contexte(dossier=dossier, lire_config=lambda: cfg,
                           index=index.Index(dossier, tmp_path / "i.json", FauxEmbedder()))


@pytest.fixture
def id_(ctx):
    return outils.creer_recette(ctx, "House")["id"]


def fichier(tmp_path, img, nom="a.png", **kw):
    chemin = tmp_path / nom
    img.save(chemin, **kw)
    return str(chemin)


def rangee(ctx, sortie):
    return Image.open(ctx.dossier_images / f"{sortie['image_fond']['id']}.png").convert("RGB")


def test_import_centre_100_mm(ctx, id_, tmp_path):
    r, png = images.importer_image(ctx, id_, fichier(tmp_path, Image.new("RGB", (200, 100), "black")))
    assert (r["image_fond"]["u"], r["image_fond"]["v"], r["image_fond"]["largeur_mm"]) == (150, 100, 100)
    assert r["hauteur_mm"] == 50 and r["avertissements"] == []
    assert outils.lire_recette(ctx, id_)["image_fond"] == r["image_fond"]
    assert png.startswith(b"\x89PNG")


def test_image_tres_haute_tient_dans_le_plateau(ctx, id_, tmp_path):
    r, _ = images.importer_image(ctx, id_, fichier(tmp_path, Image.new("RGB", (100, 1000))))
    assert r["hauteur_mm"] == pytest.approx(200) and r["image_fond"]["largeur_mm"] == pytest.approx(20)


def test_largeur_demandee_gardee_avec_avertissement(ctx, id_, tmp_path):
    r, _ = images.importer_image(ctx, id_, fichier(tmp_path, Image.new("RGB", (200, 100))), largeur_mm=400)
    assert r["image_fond"]["largeur_mm"] == 400 and r["avertissements"] == ["The image goes outside the table."]


def test_transparence_sur_blanc(ctx, id_, tmp_path):
    logo = Image.new("RGBA", (10, 10), (0, 0, 0, 0))
    r, _ = images.importer_image(ctx, id_, fichier(tmp_path, logo))
    assert rangee(ctx, r).getpixel((5, 5)) == (255, 255, 255)


def test_rotation_exif_appliquee(ctx, id_, tmp_path):
    exif = Image.Exif()
    exif[0x0112] = 6                                                # tournée d'un quart de tour
    r, _ = images.importer_image(ctx, id_, fichier(tmp_path, Image.new("RGB", (40, 20)), "p.jpg", exif=exif))
    assert rangee(ctx, r).size == (20, 40)


def test_grande_image_reduite(ctx, id_, tmp_path):
    r, _ = images.importer_image(ctx, id_, fichier(tmp_path, Image.new("RGB", (4000, 2000))))
    assert rangee(ctx, r).size == (1600, 800)


@pytest.mark.parametrize("cas,message", [("absent", "Image file not found"), ("dossier", "Image file not found"),
                                         ("texte", "Not a readable")])
def test_fichier_refuse_sans_toucher_la_recette(ctx, id_, tmp_path, cas, message):
    (tmp_path / "faux.png").write_text("pas une image")
    chemin = {"absent": tmp_path / "rien.png", "dossier": tmp_path, "texte": tmp_path / "faux.png"}[cas]
    with pytest.raises(ErreurMCP, match=message):
        images.importer_image(ctx, id_, str(chemin))
    assert outils.lire_recette(ctx, id_)["version"] == 1


def test_apercu_liste_hors_plateau_et_remplies(ctx, id_):
    outils.ajouter_element(ctx, id_, "cercle", {"centre": [50, 50], "rayon_mm": 10})
    outils.ajouter_element(ctx, id_, "ligne", {"debut": [250, 100], "fin": [340, 100]})
    outils.remplir_forme(ctx, id_, "e1")
    r, png = images.apercu_recette(ctx, id_)
    assert r["hors_plateau"] == ["e2"] and r["remplies"] == ["e1"]
    assert r["cadre_mm"] == [0, 0, 340, 200] and r["plateau_mm"] == [300, 200]
    assert "Fill lines are not drawn." in r["notes"] and png.startswith(b"\x89PNG")


def test_apercu_avec_image_disparue(ctx, id_, tmp_path):
    s, _ = images.importer_image(ctx, id_, fichier(tmp_path, Image.new("RGB", (20, 10))))
    (ctx.dossier_images / f"{s['image_fond']['id']}.png").unlink()
    r, png = images.apercu_recette(ctx, id_)
    assert "The background image file is not on this computer." in r["notes"] and png.startswith(b"\x89PNG")


def test_apercu_sans_calibration(ctx, id_):
    ctx.lire_config()["calibration"] = None
    assert images.apercu_recette(ctx, id_)[0]["cadre_mm"] == [0, 0, 100, 100]
    outils.ajouter_element(ctx, id_, "ligne", {"debut": [10, 20], "fin": [50, 20]})
    r, _ = images.apercu_recette(ctx, id_)
    assert r["cadre_mm"] == [5, 15, 55, 25] and r["plateau_mm"] is None and r["hors_plateau"] == []


def test_apercu_recette_inconnue(ctx):
    with pytest.raises(ErreurMCP, match="Recipe not found."):
        images.apercu_recette(ctx, "inconnue")


@pytest.mark.parametrize("chemin", [r"\\serveur\partage\a.png", "//serveur/partage/a.png", r"\\.\COM1", "a.png", "COM1"])
def test_chemin_reseau_ou_relatif_refuse_avant_tout_acces(ctx, id_, monkeypatch, chemin):
    def interdit(*a, **k):
        raise AssertionError("le disque ne doit pas être touché")
    monkeypatch.setattr(images.Path, "is_file", interdit)             # sur Windows, rien que ça ouvrirait le réseau
    with pytest.raises(ErreurMCP, match="full path of a file on this computer"):
        images.importer_image(ctx, id_, chemin)


def test_apercu_zoome_sur_une_zone_avec_l_image_nette(ctx, id_, tmp_path):
    images.importer_image(ctx, id_, fichier(tmp_path, Image.new("RGB", (200, 100), "black")))   # u 100..200, v 75..125
    r, png = images.apercu_recette(ctx, id_, zone=[120, 90, 140, 100])
    assert r["cadre_mm"] == [120, 90, 140, 100]
    vue = Image.open(io.BytesIO(png)).convert("RGB")
    x, y = rendu.vers_pixel((120, 90, 140, 100), 127, 93)
    assert vue.getpixel((round(x), round(y))) == (0, 0, 0)           # pas estompée : on doit lire les détails


@pytest.mark.parametrize("zone", [[1, 2, 3], [10, 10, 10, 20], [10, 10, 5, 20], [0, 0, 1, 1], [0, 0, "a", 5], [0, 0, 9000, 10]])
def test_apercu_zone_refusee(ctx, id_, zone):
    with pytest.raises(ErreurMCP, match="zone"):
        images.apercu_recette(ctx, id_, zone=zone)
