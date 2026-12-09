"""Outil `remplir_forme` : pose le champ `remplissage` que l'Atelier sait déjà dessiner et exécuter."""
import pytest

from serveur_mcp import outils
from serveur_mcp.erreurs import ErreurMCP
from tests.test_mcp_outils import ctx  # noqa: F401 — fixture

CERCLE = {"centre": [50, 50], "rayon_mm": 10}


def _recette(ctx, forme="cercle", params=CERCLE):
    r = outils.creer_recette(ctx, "Fill")
    e = outils.ajouter_element(ctx, r["id"], forme, params)
    return r["id"], e["element_id"]


def _element(ctx, id_):
    return outils.lire_recette(ctx, id_)["elements"][0]


@pytest.mark.parametrize("forme, params", [
    ("cercle", CERCLE),
    ("rectangle", {"coin": [10, 10], "largeur_mm": 40, "profondeur_mm": 20}),
    ("polyligne", {"points": [[10, 10], [40, 10], [40, 30], [10, 10]]}),
])
def test_remplir_une_forme_fermee_avec_les_valeurs_de_l_atelier(ctx, forme, params):
    id_, e = _recette(ctx, forme, params)
    outils.remplir_forme(ctx, id_, e)
    assert _element(ctx, id_)["remplissage"] == {"motif": "zigzag", "ecart_mm": 2.0, "angle_deg": 0.0, "contour": True}


def test_reglages_choisis_puis_modifies_un_par_un(ctx):
    id_, e = _recette(ctx)
    outils.remplir_forme(ctx, id_, e, ecart_mm=3, angle_deg=225, contour=False)
    assert _element(ctx, id_)["remplissage"] == {"motif": "zigzag", "ecart_mm": 3.0, "angle_deg": 45.0, "contour": False}
    outils.remplir_forme(ctx, id_, e, ecart_mm=1.5)
    assert _element(ctx, id_)["remplissage"] == {"motif": "zigzag", "ecart_mm": 1.5, "angle_deg": 45.0, "contour": False}


def test_retirer_le_remplissage(ctx):
    id_, e = _recette(ctx)
    outils.remplir_forme(ctx, id_, e)
    outils.remplir_forme(ctx, id_, e, actif=False)
    assert _element(ctx, id_)["remplissage"] is None


@pytest.mark.parametrize("forme, params", [
    ("ligne", {"debut": [10, 10], "fin": [40, 10]}),
    ("spirale", {"centre": [50, 50], "rayon_mm": 10, "tours": 3}),
    ("polyligne", {"points": [[10, 10], [40, 10], [40, 30], [10, 30]]}),
    ("point", {"x": 10, "y": 10}),
])
def test_refuse_une_forme_non_fermee(ctx, forme, params):
    id_, e = _recette(ctx, forme, params)
    with pytest.raises(ErreurMCP, match="closed shape"):
        outils.remplir_forme(ctx, id_, e)


@pytest.mark.parametrize("reglage", [{"ecart_mm": 0.5}, {"ecart_mm": 25}, {"angle_deg": float("nan")}])
def test_refuse_un_reglage_hors_bornes(ctx, reglage):
    id_, e = _recette(ctx)
    with pytest.raises(ErreurMCP):
        outils.remplir_forme(ctx, id_, e, **reglage)


def test_element_inconnu(ctx):
    id_, _ = _recette(ctx)
    with pytest.raises(ErreurMCP, match="not found"):
        outils.remplir_forme(ctx, id_, "e9")


def test_changer_les_dimensions_garde_le_remplissage(ctx):
    id_, e = _recette(ctx)
    outils.remplir_forme(ctx, id_, e, ecart_mm=3)
    outils.modifier_element(ctx, id_, e, {"params": {"centre": [50, 50], "rayon_mm": 15}})
    assert _element(ctx, id_)["remplissage"]["ecart_mm"] == 3.0


def test_verification_dit_que_la_duree_ignore_le_remplissage(ctx):
    id_, e = _recette(ctx)
    outils.remplir_forme(ctx, id_, e)
    assert any("fill" in a for a in outils.verifier_recette(ctx, id_)["avertissements"])


def test_retirer_une_forme_laisse_les_autres(ctx):
    id_, e1 = _recette(ctx)
    e2 = outils.ajouter_element(ctx, id_, "point", {"x": 10, "y": 10})["element_id"]
    r = outils.retirer_element(ctx, id_, e1)
    assert r["nb_elements"] == 1
    assert [e["id"] for e in outils.lire_recette(ctx, id_)["elements"]] == [e2]


def test_retirer_une_forme_inconnue_ne_change_rien(ctx):
    id_, _ = _recette(ctx)
    avant = outils.lire_recette(ctx, id_)["version"]
    with pytest.raises(ErreurMCP, match="not found"):
        outils.retirer_element(ctx, id_, "e9")
    assert outils.lire_recette(ctx, id_)["version"] == avant


def test_refuse_une_forme_qui_se_croise(ctx):
    id_, e = _recette(ctx, "polyligne", {"points": [[10, 10], [40, 30], [40, 10], [10, 30], [10, 10]]})
    with pytest.raises(ErreurMCP, match="crosses itself"):
        outils.remplir_forme(ctx, id_, e)


@pytest.mark.parametrize("reglage", [{"ecart_mm": 15, "contour": False}, {"ecart_mm": 8}])
def test_refuse_une_forme_trop_petite_pour_l_ecartement(ctx, reglage):
    id_, e = _recette(ctx, "rectangle", {"coin": [10, 10], "largeur_mm": 10, "profondeur_mm": 10})
    with pytest.raises(ErreurMCP, match="Too small to fill"):
        outils.remplir_forme(ctx, id_, e, **reglage)


def test_verification_en_erreur_si_la_forme_devient_trop_petite(ctx):
    id_, e = _recette(ctx)
    outils.remplir_forme(ctx, id_, e, ecart_mm=5)
    outils.modifier_element(ctx, id_, e, {"params": {"centre": [50, 50], "rayon_mm": 2}})
    r = outils.verifier_recette(ctx, id_)
    assert not r["ok"] and any("Too small to fill" in x for x in r["erreurs"])
