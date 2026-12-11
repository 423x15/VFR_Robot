"""repeter : copies d'un motif en grille."""
import pytest

from serveur_mcp import index, outils, repetition, texte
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
    return outils.creer_recette(ctx, "Grid")["id"]


def lire(ctx, id_):
    return outils.lire_recette(ctx, id_)["elements"]


def test_grille_de_3_colonnes_sur_2_rangees(ctx, id_):
    outils.ajouter_element(ctx, id_, "cercle", {"centre": [30, 30], "rayon_mm": 5})
    outils.ajouter_element(ctx, id_, "point", {"x": 30, "y": 30, "duree_s": 2})
    r = repetition.repeter(ctx, id_, ["e1", "e2"], colonnes=3, lignes=2, pas_u_mm=40, pas_v_mm=50)
    els = lire(ctx, id_)
    assert len(els) == 2 + 2 * 5 and r["nb_copies"] == 5 and r["nb_elements"] == 12 and r["version"] == 4
    assert [e["id"] for e in els] == [f"e{i}" for i in range(1, 13)] and r["element_ids"] == [f"e{i}" for i in range(3, 13)]
    # ordre : rangée par rangée, chaque copie reprend les éléments dans l'ordre d'origine
    assert els[2]["params"]["centre"] == pytest.approx([70, 30]) and (els[3]["x"], els[3]["y"]) == (70, 30)
    assert els[4]["params"]["centre"] == pytest.approx([110, 30]) and els[6]["params"]["centre"] == pytest.approx([30, 80])
    assert els[10]["params"]["centre"] == pytest.approx([110, 80]) and els[11]["duree_s"] == 2
    assert r["cadre_mm"] == pytest.approx([25, 25, 115, 85])


def test_pas_negatif_et_copie_independante(ctx, id_):
    outils.ajouter_element(ctx, id_, "rectangle", {"coin": [200, 150], "largeur_mm": 20, "profondeur_mm": 10}, recouvrement_mm=4)
    repetition.repeter(ctx, id_, ["e1"], colonnes=2, lignes=1, pas_u_mm=-50, pas_v_mm=0)
    e1, e2 = lire(ctx, id_)
    assert e2["params"]["points_cles"][0]["u"] == pytest.approx(150) and e2["recouvrement_mm"] == 4
    assert e1["params"]["points_cles"][0]["u"] == 200                      # l'original n'a pas bougé ni été partagé
    e2["params"]["points_cles"][0]["u"] = 0


def test_texte_et_forme_remplie_copies(ctx, id_):
    texte.ajouter_texte(ctx, id_, "A", hauteur_mm=10, u=40, v=40)
    outils.ajouter_element(ctx, id_, "rectangle", {"coin": [100, 100], "largeur_mm": 40, "profondeur_mm": 30})
    outils.remplir_forme(ctx, id_, "e3", ecart_mm=4)
    n = len(lire(ctx, id_))
    repetition.repeter(ctx, id_, None, colonnes=2, lignes=1, pas_u_mm=100, pas_v_mm=0)       # None = tout le dessin
    els = lire(ctx, id_)
    assert len(els) == 2 * n
    assert els[n]["params"]["texte"]["lettre"] == "A" and els[n + 2]["remplissage"]["ecart_mm"] == 4


@pytest.mark.parametrize("args,match", [
    ({"colonnes": 1, "lignes": 1}, "at least 2"),
    ({"colonnes": 0, "lignes": 2}, "colonnes"),
    ({"colonnes": 2.5, "lignes": 2}, "colonnes"),
    ({"colonnes": 101, "lignes": 1}, "colonnes"),
    ({"colonnes": 3, "lignes": 1, "pas_u_mm": 0}, "pas_u_mm"),
    ({"colonnes": 1, "lignes": 3, "pas_v_mm": 0}, "pas_v_mm"),
    ({"colonnes": 2, "lignes": 1, "pas_u_mm": float("nan")}, "pas_u_mm"),
    ({"colonnes": 4, "lignes": 1, "pas_u_mm": 100}, "outside the table"),
    ({"colonnes": 2, "lignes": 1, "elements": ["e9"]}, "e9"),
    ({"colonnes": 2, "lignes": 1, "elements": []}, "elements"),
])
def test_refus_sans_toucher_la_recette(ctx, id_, args, match):
    outils.ajouter_element(ctx, id_, "cercle", {"centre": [30, 30], "rayon_mm": 5})
    args = {"elements": ["e1"], "pas_u_mm": 40, "pas_v_mm": 40, **args}
    with pytest.raises(ErreurMCP, match=match):
        repetition.repeter(ctx, id_, **args)
    assert outils.lire_recette(ctx, id_)["version"] == 2


def test_trop_d_elements(ctx, id_):
    for i in range(6):
        outils.ajouter_element(ctx, id_, "point", {"x": 10 + i, "y": 10})
    with pytest.raises(ErreurMCP, match="500"):
        repetition.repeter(ctx, id_, None, colonnes=20, lignes=5, pas_u_mm=1, pas_v_mm=1)   # 6 × 99 + 6 > 500
    assert outils.lire_recette(ctx, id_)["version"] == 7


def test_forme_remplie_sans_son_trou_et_recette_avec_piece(ctx, id_):
    outils.ajouter_element(ctx, id_, "rectangle", {"coin": [50, 50], "largeur_mm": 100, "profondeur_mm": 60})
    outils.ajouter_element(ctx, id_, "cercle", {"centre": [100, 80], "rayon_mm": 10})
    outils.remplir_forme(ctx, id_, "e1", ecart_mm=3)
    with pytest.raises(ErreurMCP, match="hole"):
        repetition.repeter(ctx, id_, ["e1"], colonnes=2, lignes=1, pas_u_mm=120, pas_v_mm=0)
    piece = {"id": "0123456789abcdef", "pose": {"u": 100, "v": 100, "angle_deg": 0}, "z0": None, "marge": 3,
             "hauteur_max": 5, "empreinte": [[-10, -10], [10, -10], [10, 10], [-10, 10]]}
    recettes.mettre_a_jour(id_, lambda c: {**c, "piece": piece}, ctx.dossier)
    with pytest.raises(ErreurMCP, match="placer_piece"):
        repetition.repeter(ctx, id_, ["e2"], colonnes=2, lignes=1, pas_u_mm=50, pas_v_mm=0)
    with pytest.raises(ErreurMCP, match="Recipe not found."):
        repetition.repeter(ctx, "inconnue", ["e2"], colonnes=2, lignes=1, pas_u_mm=50, pas_v_mm=0)


@pytest.mark.parametrize("pas", [1e-9, -1e-5, 0.1, 0.49])
def test_copies_quasi_superposees_refusees(ctx, id_, pas):
    outils.ajouter_element(ctx, id_, "cercle", {"centre": [30, 30], "rayon_mm": 5})
    with pytest.raises(ErreurMCP, match="at least 0.5 mm"):
        repetition.repeter(ctx, id_, ["e1"], colonnes=2, lignes=1, pas_u_mm=pas)
    assert outils.lire_recette(ctx, id_)["version"] == 2
    repetition.repeter(ctx, id_, ["e1"], colonnes=2, lignes=1, pas_u_mm=0.5)       # la limite elle-même passe


def test_une_copie_ne_creuse_pas_en_silence_une_forme_remplie(ctx, id_):
    outils.ajouter_element(ctx, id_, "rectangle", {"coin": [100, 50], "largeur_mm": 60, "profondeur_mm": 60})
    outils.ajouter_element(ctx, id_, "cercle", {"centre": [30, 60], "rayon_mm": 5})
    outils.remplir_forme(ctx, id_, "e1", ecart_mm=3)
    with pytest.raises(ErreurMCP, match="hole"):
        repetition.repeter(ctx, id_, ["e2"], colonnes=2, lignes=1, pas_u_mm=100)        # la copie tombe à (130, 60), dans e1
    assert outils.lire_recette(ctx, id_)["version"] == 4
    repetition.repeter(ctx, id_, ["e2"], colonnes=2, lignes=1, pas_u_mm=-20)            # tombe hors du remplissage : accepté


def test_originaux_hors_plateau_ne_bloquent_pas_la_verification_des_copies(ctx, id_):
    outils.ajouter_element(ctx, id_, "point", {"x": 10, "y": 10})
    recettes.mettre_a_jour(id_, lambda c: {**c, "elements": [*c["elements"], {"id": "e2", "type": "point", "x": 10, "y": 400,
                           "duree_s": None, "debit_v": None}]}, ctx.dossier)
    r = repetition.repeter(ctx, id_, ["e1"], colonnes=2, lignes=1, pas_u_mm=20)          # copie de e1 : dans le plateau
    assert r["nb_copies"] == 1
