"""transformer_dessin : déplacer, agrandir ou centrer un dessin sans le redessiner."""
import pytest
from PIL import Image

from serveur_mcp import images, index, outils, transformation
from serveur_mcp.erreurs import ErreurMCP
from services import config, recettes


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
    return outils.creer_recette(ctx, "Move")["id"]


def lire(ctx, id_):
    return {e["id"]: e for e in outils.lire_recette(ctx, id_)["elements"]}


def boite(e):
    pts = [[e["x"], e["y"]]] if e["type"] == "point" else e["chemin"]
    return [min(p[0] for p in pts), min(p[1] for p in pts), max(p[0] for p in pts), max(p[1] for p in pts)]


def test_cercle_agrandi_autour_de_son_centre(ctx, id_):
    outils.ajouter_element(ctx, id_, "cercle", {"centre": [100, 100], "rayon_mm": 10})
    r = transformation.transformer_dessin(ctx, id_, echelle=2)
    c = lire(ctx, id_)["e1"]
    assert c["params"]["rayon"] == pytest.approx(20) and c["params"]["centre"] == pytest.approx([100, 100])
    assert boite(c) == pytest.approx([80, 80, 120, 120], abs=1e-6)
    assert r["version"] == 3 and r["ids"] == ["e1"] and r["cadre_mm"] == pytest.approx([80, 80, 120, 120])


def test_decalage_de_toutes_les_formes(ctx, id_):
    outils.ajouter_element(ctx, id_, "rectangle", {"coin": [10, 10], "largeur_mm": 40, "profondeur_mm": 20})
    outils.ajouter_element(ctx, id_, "ligne", {"debut": [0, 0], "fin": [30, 0]})
    outils.ajouter_element(ctx, id_, "point", {"x": 5, "y": 5, "duree_s": 1.5})
    transformation.transformer_dessin(ctx, id_, decalage_u=20, decalage_v=30)
    els = lire(ctx, id_)
    assert boite(els["e1"]) == pytest.approx([30, 40, 70, 60]) and els["e1"]["params"]["points_cles"][0]["u"] == pytest.approx(30)
    assert els["e2"]["chemin"] == [[20, 30], [50, 30]] and els["e2"]["params"]["longueur"] == pytest.approx(30)
    assert (els["e3"]["x"], els["e3"]["y"], els["e3"]["duree_s"]) == (25, 35, 1.5)


def test_selection_partielle_echelle_autour_du_centre_de_la_selection(ctx, id_):
    outils.ajouter_element(ctx, id_, "ligne", {"debut": [100, 50], "fin": [120, 50]})
    outils.ajouter_element(ctx, id_, "ligne", {"debut": [100, 80], "fin": [140, 80]})
    outils.ajouter_element(ctx, id_, "point", {"x": 250, "y": 150})
    transformation.transformer_dessin(ctx, id_, echelle=2, elements=["e1", "e2"])
    els = lire(ctx, id_)
    assert sum(els["e1"]["chemin"], []) == pytest.approx([80, 35, 120, 35])       # centre de la sélection : (120, 65)
    assert sum(els["e2"]["chemin"], []) == pytest.approx([80, 95, 160, 95])
    assert (els["e3"]["x"], els["e3"]["y"]) == (250, 150)


def test_image_suit_seulement_si_tout_le_dessin_bouge(ctx, id_, tmp_path):
    Image.new("RGB", (20, 10)).save(tmp_path / "a.png")
    images.importer_image(ctx, id_, str(tmp_path / "a.png"), u=100, v=60, largeur_mm=40)
    outils.ajouter_element(ctx, id_, "point", {"x": 100, "y": 60})
    outils.ajouter_element(ctx, id_, "point", {"x": 130, "y": 60})
    transformation.transformer_dessin(ctx, id_, decalage_u=10, elements=["e1"])
    assert outils.lire_recette(ctx, id_)["image_fond"]["u"] == 100
    r = transformation.transformer_dessin(ctx, id_, decalage_u=10, echelle=2)
    fond = outils.lire_recette(ctx, id_)["image_fond"]
    assert r["image_deplacee"] and fond["largeur_mm"] == pytest.approx(80)
    assert (fond["u"], fond["v"]) == pytest.approx((90, 60))              # centre du dessin (120, 60) : 120 + 2 × (100 − 120) + 10


def test_centrer_sur_le_plateau(ctx, id_):
    outils.ajouter_element(ctx, id_, "rectangle", {"coin": [10, 10], "largeur_mm": 40, "profondeur_mm": 20})
    r = transformation.transformer_dessin(ctx, id_, centrer=True)
    assert boite(lire(ctx, id_)["e1"]) == pytest.approx([130, 90, 170, 110]) and r["decalage"] == pytest.approx([120, 80])


def test_sinusoide_courbe_texte_profil_et_remplissage(ctx, id_):
    from serveur_mcp import texte
    outils.ajouter_element(ctx, id_, "sinusoide", {"debut": [100, 50], "fin": [150, 50], "amplitude_mm": 5, "periodes": 3},
                           profil={"type": "sinus", "min_v": 2, "max_v": 4, "periode_mm": 10})
    outils.ajouter_element(ctx, id_, "rectangle", {"coin": [150, 100], "largeur_mm": 40, "profondeur_mm": 30})
    outils.remplir_forme(ctx, id_, "e2", ecart_mm=3)
    texte.ajouter_texte(ctx, id_, "A", hauteur_mm=10, u=190, v=150)
    courbe = {"id": "e9", "type": "cordon", "forme": "courbe", "chemin": [[110, 150], [130, 150], [130, 170], [110, 170], [110, 150]],
              "params": {"points_cles": [{"u": 110, "v": 150, "rayon_mm": 4}, {"u": 130, "v": 150, "rayon_mm": 4},
                                         {"u": 130, "v": 170, "rayon_mm": 4}, {"u": 110, "v": 170, "rayon_mm": 4}], "ferme": True},
              "profil": None, "vitesse_mm_s": None, "hauteur_mm": None}
    recettes.mettre_a_jour(id_, lambda c: {**c, "elements": [*c["elements"], courbe]}, ctx.dossier)
    transformation.transformer_dessin(ctx, id_, echelle=1.4)
    els = lire(ctx, id_)
    assert els["e1"]["params"]["amplitude"] == pytest.approx(7) and els["e1"]["profil"]["periode_mm"] == pytest.approx(14)
    assert els["e2"]["remplissage"]["ecart_mm"] == 3 and els["e2"]["params"]["largeur"] == pytest.approx(56)
    assert els["e3"]["params"]["texte"]["lettre"] == "A"
    assert [p["rayon_mm"] for p in els["e9"]["params"]["points_cles"]] == pytest.approx([5.6, 5.6, 5.6, 5.6])
    assert els["e9"]["params"]["ferme"] is True and els["e9"]["chemin"][0] == els["e9"]["chemin"][-1]


def test_rien_a_faire(ctx, id_):
    outils.ajouter_element(ctx, id_, "point", {"x": 5, "y": 5})
    r = transformation.transformer_dessin(ctx, id_)
    assert r["version"] == 2 and "nothing" in r["message"].lower()


@pytest.mark.parametrize("args,match", [
    ({"decalage_u": 400}, "outside the table"),
    ({"echelle": 20}, "outside the table"),
    ({"echelle": 0.01}, "echelle"),
    ({"echelle": 21}, "echelle"),
    ({"echelle": float("nan")}, "echelle"),
    ({"centrer": True, "decalage_u": 5}, "centrer"),
    ({"elements": ["e99"]}, "e99"),
    ({"elements": []}, "elements"),
])
def test_refus_sans_toucher_la_recette(ctx, id_, args, match):
    outils.ajouter_element(ctx, id_, "rectangle", {"coin": [100, 100], "largeur_mm": 40, "profondeur_mm": 30})
    with pytest.raises(ErreurMCP, match=match):
        transformation.transformer_dessin(ctx, id_, **args)
    assert outils.lire_recette(ctx, id_)["version"] == 2


def test_centrer_sans_plateau_et_profil_hors_bornes(ctx, id_):
    outils.ajouter_element(ctx, id_, "ligne", {"debut": [0, 0], "fin": [10, 0]}, profil={"type": "sinus", "min_v": 1, "max_v": 2, "periode_mm": 900})
    with pytest.raises(ErreurMCP, match="period"):
        transformation.transformer_dessin(ctx, id_, echelle=2)                # 1800 mm > 1000
    ctx.lire_config()["calibration"] = None
    with pytest.raises(ErreurMCP, match="calibrated"):
        transformation.transformer_dessin(ctx, id_, centrer=True)


def test_recette_avec_piece_refusee_et_recette_inconnue(ctx, id_):
    piece = {"id": "0123456789abcdef", "pose": {"u": 100, "v": 100, "angle_deg": 0}, "z0": None, "marge": 3,
             "hauteur_max": 5, "empreinte": [[-10, -10], [10, -10], [10, 10], [-10, 10]]}
    recettes.mettre_a_jour(id_, lambda c: {**c, "piece": piece}, ctx.dossier)
    outils.ajouter_element(ctx, id_, "point", {"x": 100, "y": 100})
    with pytest.raises(ErreurMCP, match="placer_piece"):
        transformation.transformer_dessin(ctx, id_, decalage_u=5)
    with pytest.raises(ErreurMCP, match="Recipe not found."):
        transformation.transformer_dessin(ctx, "inconnue", decalage_u=5)


def test_forme_remplie_et_son_trou_ne_se_separent_pas(ctx, id_):
    outils.ajouter_element(ctx, id_, "rectangle", {"coin": [50, 50], "largeur_mm": 100, "profondeur_mm": 60})
    outils.ajouter_element(ctx, id_, "cercle", {"centre": [100, 80], "rayon_mm": 10})
    outils.ajouter_element(ctx, id_, "cercle", {"centre": [250, 150], "rayon_mm": 10})          # sans rapport avec le remplissage
    outils.remplir_forme(ctx, id_, "e1", ecart_mm=3)
    for choix in (["e1"], ["e2"]):
        with pytest.raises(ErreurMCP, match="hole"):
            transformation.transformer_dessin(ctx, id_, decalage_u=10, elements=choix)
    assert outils.lire_recette(ctx, id_)["version"] == 5
    transformation.transformer_dessin(ctx, id_, decalage_u=10, elements=["e1", "e2"])           # ensemble : accepté
    transformation.transformer_dessin(ctx, id_, decalage_u=-10, elements=["e3"])                 # étranger au remplissage : accepté


def test_avertissements_apres_un_changement_d_echelle(ctx, id_):
    outils.ajouter_element(ctx, id_, "rectangle", {"coin": [50, 50], "largeur_mm": 40, "profondeur_mm": 30}, recouvrement_mm=5)
    outils.ajouter_element(ctx, id_, "rectangle", {"coin": [150, 50], "largeur_mm": 40, "profondeur_mm": 30})
    outils.remplir_forme(ctx, id_, "e2")
    r = transformation.transformer_dessin(ctx, id_, echelle=1.5)
    texte_ = " ".join(r["avertissements"])
    assert "e1" in texte_ and "overlap" in texte_ and "e2" in texte_ and "fill" in texte_
    assert transformation.transformer_dessin(ctx, id_, decalage_u=5)["avertissements"] == []     # un simple décalage n'en donne pas


def test_forme_presque_fermee_qui_cesse_de_l_etre(ctx, id_):
    outils.ajouter_element(ctx, id_, "polyligne", {"points": [[100, 100], [140, 100], [140, 130], [100, 130], [100, 100.3]]})
    r = transformation.transformer_dessin(ctx, id_, echelle=3)
    assert any("e1" in a and "closed" in a for a in r["avertissements"])


def test_element_sans_identifiant_et_piece_ajoutee_entre_temps(ctx, id_):
    outils.ajouter_element(ctx, id_, "point", {"x": 10, "y": 10})
    recettes.mettre_a_jour(id_, lambda c: {**c, "elements": [*c["elements"], {"type": "point", "x": 20, "y": 20}]}, ctx.dossier)
    with pytest.raises(ErreurMCP, match="no id"):
        transformation.transformer_dessin(ctx, id_, decalage_u=5)
