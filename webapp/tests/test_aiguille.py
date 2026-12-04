"""Forme de l'aiguille : cotes, paliers de collision, et leur effet sur les hauteurs et les refus."""
import math
import sys
from dataclasses import asdict
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent))

from pieces_test import paroi, plan_incline
from services.aiguille import CONE, CORPS, DEFAUT, depuis_config, empreinte, valider
from services.piece import analyser, aretes_ouvertes
from services.relief import Relief
from services.stl import lire_stl
from services.trajectoire_relief import geometrie

POSE = {"u": 150.0, "v": 150.0, "angle_deg": 0.0}
TRAIT = {"type": "cordon", "points": [(150.0, 140.0), (150.0, 160.0)]}


def relief(b):
    return Relief(lire_stl(b), POSE)


def forme(**k):
    return valider({**asdict(DEFAUT), **k})


def test_defaut_et_paliers():
    assert depuis_config({}) == (DEFAUT, False)
    assert DEFAUT.rayon_pointe == 0.5 and DEFAUT.paliers() == [(10.0, 5.5, CORPS)]


def test_cone_decoupe_prudemment():
    a = forme(cone_bas_mm=4, cone_haut_mm=8, cone_longueur_mm=2)
    assert a.paliers() == [(10.0, 3.5, CONE), (11.0, 4.5, CONE), (12.0, 5.5, CORPS)]


@pytest.mark.parametrize("modif", [{"diametre_mm": 0}, {"corps_mm": 151}, {"longueur_mm": -1},
                                   {"cone_haut_mm": 2, "cone_bas_mm": 3}, {"corps_mm": "large"}, {"corps_mm": float("nan")}])
def test_cotes_refusees(modif):
    with pytest.raises(ValueError):
        forme(**modif)


@pytest.mark.parametrize("brut", [{"diametre_mm": 1}, "abc", {**asdict(DEFAUT), "corps_mm": -3}, None])
def test_config_retouchee_vaut_non_enregistree(brut):
    assert depuis_config({"aiguille": brut}) == (DEFAUT, False)


def test_config_valide_et_empreinte():
    a, ok = depuis_config({"aiguille": {**asdict(DEFAUT), "corps_mm": 30}})
    assert ok and a.corps_mm == 30.0
    assert empreinte(forme(diametre_mm=1)) == empreinte(forme(diametre_mm=1.0)) == empreinte(DEFAUT) != empreinte(a)


def test_la_piece_de_paroi_est_fermee():
    assert aretes_ouvertes(analyser(lire_stl(paroi(15)))) == 0


@pytest.mark.parametrize("distance, refuse", [(15.0, True), (16.0, False)])
def test_paroi_sous_un_corps_large(distance, refuse):
    points, _, refus, raisons = geometrie(TRAIT, relief(paroi(distance)), forme(corps_mm=30))
    assert [r["raison"] for r in refus] == ([CORPS] if refuse else [])
    assert len(raisons) == len(points) and (all(r == CORPS for r in raisons) if refuse else not any(raisons))
    if refuse:
        assert refus[0]["h"] == pytest.approx(1.0)


def test_le_cone_est_nomme():
    a = forme(cone_bas_mm=30, cone_haut_mm=30, cone_longueur_mm=3, corps_mm=30)
    _, _, refus, _ = geometrie(TRAIT, relief(paroi(15)), a)
    assert [r["raison"] for r in refus] == [CONE]


def test_diametre_de_pointe_change_la_hauteur_de_dosage():
    r = relief(plan_incline(30))
    point = {"type": "point", "x": 150.0, "y": 150.0}
    fin, gros = (geometrie(point, r, forme(diametre_mm=d))[1][0] for d in (1, 4))
    assert gros - fin == pytest.approx(1.5 * math.tan(math.radians(30)), abs=0.1)


def test_partie_plus_haute_que_la_piece_non_calculee(monkeypatch):
    r = relief(paroi(5, hauteur=9))
    rayons = []
    vraie, vrai_depasse = r.hauteur, r.depasse
    monkeypatch.setattr(r, "hauteur", lambda u, v, rayon=0.0: rayons.append(rayon) or vraie(u, v, rayon))
    monkeypatch.setattr(r, "depasse", lambda u, v, rayon, seuil: rayons.append(rayon) or vrai_depasse(u, v, rayon, seuil))
    geometrie(TRAIT, r, forme(corps_mm=60))
    assert rayons and max(rayons) < 1.0
