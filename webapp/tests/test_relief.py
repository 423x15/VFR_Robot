"""Relief d'une pièce posée sur le plateau : hauteur de la surface en tout point, maximum exact sur un disque."""
import math
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent))

from pieces_test import dome, plan_incline, plaque_trouee
from services.relief import Relief
from services.stl import lire_stl

POSE0 = {"u": 150.0, "v": 150.0, "angle_deg": 0.0}
T30 = math.tan(math.radians(30))


def relief(b, **pose):
    return Relief(lire_stl(b), {**POSE0, **pose})


def test_plan_incline():
    r = relief(plan_incline(30))
    assert r.hauteur(150, 150) == pytest.approx(30 * T30, abs=0.001)
    assert r.hauteur(150, 150, 0.5) == pytest.approx(30.5 * T30, abs=0.001)
    assert r.hauteur(20, 20, 5.0) == 0.0
    assert r.hauteur_max == pytest.approx(60 * T30, abs=0.001)


def test_pose_pivotee_sans_miroir():
    r = relief(plan_incline(30), angle_deg=90.0)
    assert r.hauteur(150, 175) > r.hauteur(150, 125)          # le côté haut (+u local) part vers l'avant
    assert r.empreinte[0] == pytest.approx([170, 120])


def test_y_stl_vers_l_arriere():
    pointe = [((0, 0, 0), (10, 0, 0), (0, 10, 0)), ((0, 10, 0), (1, 10, 0), (0, 9, 8))]      # relief côté y STL grand
    r = Relief(pointe, POSE0)
    assert r.hauteur(145, 146, 1.0) > 5 and r.hauteur(145, 154, 1.0) == 0.0                  # y grand = v petit (arrière)


def test_pic_entre_deux_echantillons_jamais_manque():
    arete = [((0, 0, 0), (4.99, 0, 9), (4.99, 10, 9)), ((4.99, 0, 9), (10, 0, 0), (4.99, 10, 9))]
    r = Relief(arete, {"u": 5.0, "v": 5.0, "angle_deg": 0.0})
    assert r.hauteur(5.4, 5.0, 0.5) == pytest.approx(9.0, abs=0.001)


def test_point_haut_du_dome_et_trou():
    d = relief(dome())
    assert d.point_haut == pytest.approx((150, 150), abs=2.0) and d.hauteur_max == pytest.approx(12, abs=0.001)
    t = relief(plaque_trouee())
    assert t.hauteur(150, 150) == 0.0 and t.hauteur(137, 150) == pytest.approx(5)


def test_grille_coherente():
    r = relief(dome(), angle_deg=0.0)
    g = r.grille(2.0)
    assert len(g["h"]) == g["nx"] * g["ny"] and (g["nx"], g["ny"]) == (40, 40)
    for i, j in ((0, 0), (20, 20), (39, 5), (7, 31)):
        u, v = g["u0"] + (i + 0.5) * g["pas"], g["v0"] + (j + 0.5) * g["pas"]
        assert g["h"][j * g["nx"] + i] == pytest.approx(r.hauteur(150 + u, 150 + v), abs=0.001)


def test_grille_bornee():
    g = relief(dome()).grille(0.01)
    assert g["nx"] * g["ny"] <= 200_000


def test_gros_maillage_rapide():
    gros = lire_stl(dome(0.4))                                # environ 80 000 triangles
    t0 = time.time()
    r = Relief(gros, POSE0)
    for k in range(200):
        r.hauteur(120 + k * 0.3, 150, 5.0)
    assert time.time() - t0 < 8


def test_depasse_repond_comme_le_maximum_exact():
    import random
    from pieces_test import dome
    from services.relief import Relief
    from services.stl import lire_stl
    r = Relief(lire_stl(dome()), {"u": 150.0, "v": 150.0, "angle_deg": 30.0})
    alea = random.Random(1)
    for _ in range(400):
        u, v, rayon = alea.uniform(90, 210), alea.uniform(90, 210), alea.choice([0.0, 0.6, 5.5, 20.5])
        haut = r.hauteur(u, v, rayon)
        for seuil in (haut - 0.01, haut + 0.01, alea.uniform(0, 12)):
            assert r.depasse(u, v, rayon, seuil) == (haut > seuil) or seuil < 0
