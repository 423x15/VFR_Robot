"""Générateurs de formes du MCP : parité avec front/js/pages/atelier/formes.js et refus des formes dégénérées."""
import math

import pytest

from serveur_mcp import formes
from serveur_mcp.erreurs import ErreurMCP
from services import recettes


def proche(a, b, tol=1e-6):
    return len(a) == len(b) and all(abs(x - y) <= tol for x, y in zip(a, b))


def longueur(chemin):
    return sum(math.dist(a, b) for a, b in zip(chemin, chemin[1:]))


# Valeurs de référence : exécution de cheminCercle / cheminSpirale / cheminSinusoide / echantillonnerCourbe (node, 2026-12-09)
def test_cercle_parite_js():
    c = formes.chemin_cercle([50, 50], 10)
    assert len(c) == 65
    assert proche(c[0], [50, 40]) and proche(c[1], [50.98017140329561, 40.04815273327803])
    assert proche(c[32], [50, 60]) and proche(c[-1], [50, 40])


def test_spirale_parite_js():
    c = formes.chemin_spirale([50, 50], 10, 3)
    assert len(c) == 193
    assert proche(c[0], [50, 50]) and proche(c[1], [50.05183253784751, 50.005105059392164])
    assert proche(c[96], [45, 50]) and proche(c[-1], [60, 50])


def test_sinusoide_parite_js():
    c = formes.chemin_sinusoide([10, 10], [60, 10], 5, 2)
    assert len(c) == 81
    assert proche(c[1], [10.625, 10.782172325201154]) and proche(c[40], [35, 10]) and proche(c[-1], [60, 10])


def test_rectangle_parite_js():
    c = formes.chemin_rectangle([10, 10], 40, 20)
    assert len(c) == 121 and proche(c[0], c[-1])
    assert proche(c[40], [50, 10]) and proche(c[60], [50, 30]) and abs(longueur(c) - 120) < 1e-9


def test_ligne():
    assert formes.chemin_ligne([0, 0], [10, 0]) == [[0.0, 0.0], [10.0, 0.0]]


def test_profils():
    assert formes.profil("sinus", min_v=2, max_v=4, periode_mm=10) == {"type": "sinus", "min_v": 2, "max_v": 4, "periode_mm": 10}
    assert formes.profil("constant", debit_v=3) == {"type": "constant", "debit_v": 3}
    assert formes.profil("rampe", debut_v=1, fin_v=5) == {"type": "rampe", "debut_v": 1, "fin_v": 5}
    assert formes.profil("perso", noeuds=[[0, 1], [0.5, 4], [1, 2]])["noeuds"][1] == [0.5, 4]


@pytest.mark.parametrize("type_,kw", [
    ("sinus", {"min_v": -1, "max_v": 4, "periode_mm": 10}), ("sinus", {"min_v": 2, "max_v": 11, "periode_mm": 10}),
    ("sinus", {"min_v": 2, "max_v": 4, "periode_mm": 0.5}), ("sinus", {"min_v": 2, "max_v": 4, "periode_mm": 2000}),
    ("sinus", {"min_v": 2, "max_v": 4, "periode_mm": float("nan")}), ("constant", {"debit_v": 10.5}),
    ("rampe", {"debut_v": 1, "fin_v": float("inf")}), ("perso", {"noeuds": [[0, 1]]}),
    ("perso", {"noeuds": [[0, 1], [1.5, 2]]}), ("perso", {"noeuds": [[0, 1], [0.5, 12]]}), ("inconnu", {}),
])
def test_profil_invalide_refuse(type_, kw):
    with pytest.raises(ErreurMCP):
        formes.profil(type_, **kw)


PARAMS = {
    "ligne": {"debut": [10, 10], "fin": [60, 10]},
    "rectangle": {"coin": [10, 10], "largeur_mm": 40, "profondeur_mm": 20},
    "cercle": {"centre": [50, 50], "rayon_mm": 10},
    "spirale": {"centre": [50, 50], "rayon_mm": 10, "tours": 3},
    "sinusoide": {"debut": [10, 10], "fin": [60, 10], "amplitude_mm": 5, "periodes": 2},
    "polyligne": {"points": [[10, 10], [20, 30], [40, 10]]},
    "point": {"x": 25, "y": 25, "duree_s": 0.5, "debit_v": 4},
}


@pytest.mark.parametrize("forme", sorted(PARAMS))
def test_element_accepte_par_la_validation_des_recettes(forme):
    e = formes.construire_element(forme, PARAMS[forme], "e1")
    recettes._valider_element(e)
    assert e["id"] == "e1"
    assert e["type"] == ("point" if forme == "point" else "cordon")


def test_formes_stockees_comme_l_atelier():
    c = formes.construire_element("cercle", PARAMS["cercle"], "e1")
    assert c["forme"] == "cercle" and c["params"] == {"rayon": 10, "centre": [50, 50]}
    s = formes.construire_element("sinusoide", PARAMS["sinusoide"], "e2")
    assert s["params"]["amplitude"] == 5 and s["params"]["periodes"] == 2 and abs(s["params"]["longueur"] - 50) < 1e-9
    r = formes.construire_element("rectangle", PARAMS["rectangle"], "e3")
    assert r["forme"] == "courbe" and r["params"]["ferme"] is True and r["params"]["modele"] == "rectangle"
    assert [(p["u"], p["v"], p["rayon_mm"]) for p in r["params"]["points_cles"]] == [(10, 10, 0), (50, 10, 0), (50, 30, 0), (10, 30, 0)]
    assert formes.construire_element("polyligne", PARAMS["polyligne"], "e4")["forme"] == "libre"


def test_reglages_d_element_et_profil_conserves():
    p = formes.profil("sinus", min_v=2, max_v=4, periode_mm=10)
    e = formes.construire_element("rectangle", PARAMS["rectangle"], "e1", profil_=p, vitesse_mm_s=12, hauteur_mm=3)
    assert e["profil"] == p and e["vitesse_mm_s"] == 12 and e["hauteur_mm"] == 3


def test_profil_donne_en_dict_est_valide():
    with pytest.raises(ErreurMCP):
        formes.construire_element("ligne", PARAMS["ligne"], "e1", profil_={"type": "sinus", "min_v": 2, "max_v": 99, "periode_mm": 10})


@pytest.mark.parametrize("forme,params", [
    ("ligne", {"debut": [5, 5], "fin": [5, 5]}),
    ("cercle", {"centre": [50, 50], "rayon_mm": 0}), ("cercle", {"centre": [50, 50], "rayon_mm": -3}),
    ("spirale", {"centre": [50, 50], "rayon_mm": 10, "tours": 0}), ("spirale", {"centre": [50, 50], "rayon_mm": 0, "tours": 2}),
    ("sinusoide", {"debut": [10, 10], "fin": [60, 10], "amplitude_mm": 5, "periodes": 0}),
    ("sinusoide", {"debut": [10, 10], "fin": [10, 10], "amplitude_mm": 5, "periodes": 2}),
    ("sinusoide", {"debut": [10, 10], "fin": [60, 10], "amplitude_mm": 5, "periodes": 500}),
    ("rectangle", {"coin": [10, 10], "largeur_mm": 0, "profondeur_mm": 20}),
    ("rectangle", {"coin": [10, 10], "largeur_mm": 40, "profondeur_mm": -1}),
    ("polyligne", {"points": [[1, 1]]}), ("polyligne", {"points": [[1, 1], [float("nan"), 2]]}),
    ("polyligne", {"points": [[1, 1], [2, 2, 3]]}),
    ("point", {"x": float("inf"), "y": 1, "duree_s": 0.5, "debit_v": 4}),
    ("point", {"x": 1, "y": 1, "duree_s": 0.5, "debit_v": 11}), ("point", {"x": 1, "y": 1, "duree_s": 0, "debit_v": 4}),
    ("triangle", {}),
])
def test_formes_degenerees_refusees(forme, params):
    with pytest.raises(ErreurMCP):
        formes.construire_element(forme, params, "e1")


@pytest.mark.parametrize("forme", sorted(PARAMS))
def test_aucun_non_fini_dans_le_resultat(forme):
    e = formes.construire_element(forme, PARAMS[forme], "e1")
    pts = e.get("chemin") or [[e["x"], e["y"]]]
    assert all(math.isfinite(x) for p in pts for x in p)


def test_reglage_hors_bornes_refuse():
    with pytest.raises(ErreurMCP):
        formes.construire_element("ligne", PARAMS["ligne"], "e1", vitesse_mm_s=500)
    with pytest.raises(ErreurMCP):
        formes.construire_element("ligne", PARAMS["ligne"], "e1", hauteur_mm=0)


def test_duree_de_point_comme_le_runtime():
    from services import trajectoire
    assert (formes.DUREE_POINT_MIN_S, formes.DUREE_POINT_MAX_S) == (trajectoire.DUREE_POINT_MIN_S, trajectoire.DUREE_POINT_MAX_S)
    with pytest.raises(ErreurMCP):
        formes.construire_element("point", {"x": 1, "y": 1, "duree_s": 0.05, "debit_v": 4}, "e1")
    formes.construire_element("point", {"x": 1, "y": 1, "duree_s": 0.1, "debit_v": 4}, "e1")
