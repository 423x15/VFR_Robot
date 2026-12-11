"""Image de fond d'une recette et outils MCP importer_image / apercu_recette."""
import pytest

from services import recettes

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
