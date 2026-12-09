"""Vérification d'une recette sans rien exécuter : plateau, tensions, vitesse, garde-fou de débit."""
import pytest

from serveur_mcp import verification
from services import robot as service_robot

CFG = {"calibration": {"largeur_mm": 300, "profondeur_mm": 320},
       "doseur": {"debit_max_ml_min": None, "debit_min_ml_min": None}}
REGLAGES = {"vitesse_mm_s": 10, "debit_v": 5, "duree_point_s": 0.5, "hauteur_mm": 5, "hauteur_deplacement_mm": 20}


def recette(elements, **extra):
    return {"id": "r", "nom": "T", "reglages": dict(REGLAGES), "elements": elements, **extra}


def cordon(chemin=((10, 10), (50, 10)), **kw):
    return {"id": "e1", "type": "cordon", "forme": "libre", "params": {}, "chemin": [list(p) for p in chemin],
            "profil": None, "vitesse_mm_s": None, "hauteur_mm": None, **kw}


def test_recette_valide():
    r = verification.verifier(recette([cordon()]), CFG)
    assert r["ok"] is True and r["erreurs"] == [] and r["avertissements"] == []
    assert r["duree_s"] == pytest.approx(4.0)


def test_point_hors_plateau():
    r = verification.verifier(recette([{"id": "e1", "type": "point", "x": 400, "y": 5, "duree_s": 0.5, "debit_v": 4}]), CFG)
    assert r["ok"] is False and r["erreurs"][0].startswith("element 1:")


def test_sommet_de_cordon_hors_plateau():
    r = verification.verifier(recette([cordon(), cordon(chemin=((10, 10), (10, 400)))]), CFG)
    assert any(e.startswith("element 2:") for e in r["erreurs"]) and not any(e.startswith("element 1:") for e in r["erreurs"])


@pytest.mark.parametrize("profil", [
    {"type": "sinus", "min_v": 2, "max_v": 12, "periode_mm": 10},
    {"type": "rampe", "debut_v": -1, "fin_v": 4},
    {"type": "constant", "debit_v": 11},
    {"type": "perso", "noeuds": [[0, 1], [1, 10.5]]},
])
def test_tension_de_profil_hors_bornes(profil):
    r = verification.verifier(recette([cordon(profil=profil)]), CFG)
    assert r["ok"] is False and any("0" in e and "10" in e for e in r["erreurs"])


def test_vitesse_et_duree_hors_bornes():
    assert verification.verifier(recette([cordon(vitesse_mm_s=150)]), CFG)["ok"] is False
    assert verification.verifier(recette([{"id": "e1", "type": "point", "x": 5, "y": 5, "duree_s": 120, "debit_v": 4}]), CFG)["ok"] is False


def test_sans_calibration_avertissement_seulement():
    r = verification.verifier(recette([cordon(chemin=((10, 10), (900, 10)))]), {"doseur": {}})
    assert r["ok"] is True and any("not calibrated" in a for a in r["avertissements"])


def test_recette_vide_avertissement():
    assert any("no element" in a for a in verification.verifier(recette([]), CFG)["avertissements"])


def test_garde_fou_de_debit():
    cfg = {**CFG, "doseur": {"debit_max_ml_min": 0.35, "debit_min_ml_min": 0.0044}}
    r = verification.verifier(recette([cordon()], diametre_cordon_mm=2), cfg)       # 2 mm à 10 mm/s : 5,4× le maximum
    assert any("estimate" in a and "maximum" in a for a in r["avertissements"])
    r2 = verification.verifier(recette([cordon()], diametre_cordon_mm=0.5, ), cfg)
    assert not any("maximum" in a for a in r2["avertissements"])


def test_pas_de_derive_de_la_vitesse_maximale():
    assert verification.VITESSE_MAX_MM_S == service_robot.VITESSE_MAX_MM_S


def test_estimation_avec_la_vitesse_du_banc_pas_celle_de_la_recette():
    """L'Atelier fait tourner tout cordon à la vitesse du Bench : une vitesse lente dans la recette ne rend rien faisable."""
    cfg = {**CFG, "vitesse_avance_mm_s": 50.0, "doseur": {"debit_max_ml_min": 0.35, "debit_min_ml_min": None}}
    r = verification.verifier(recette([cordon(vitesse_mm_s=1.5)], diametre_cordon_mm=2), cfg)
    assert any("maximum" in a for a in r["avertissements"])
    assert any("Bench speed" in a for a in r["avertissements"])


def test_pas_d_avertissement_de_vitesse_quand_elle_est_celle_du_banc():
    cfg = {**CFG, "vitesse_avance_mm_s": 10.0}
    assert not any("Bench speed" in a for a in verification.verifier(recette([cordon()]), cfg)["avertissements"])


def test_duree_de_point_minimale_comme_le_runtime():
    from services import trajectoire
    assert (verification.DUREE_POINT_MIN_S, verification.DUREE_POINT_MAX_S) == (trajectoire.DUREE_POINT_MIN_S, trajectoire.DUREE_POINT_MAX_S)
    point = {"id": "e1", "type": "point", "x": 5, "y": 5, "duree_s": 0.05, "debit_v": 4}
    assert verification.verifier(recette([point]), CFG)["ok"] is False
