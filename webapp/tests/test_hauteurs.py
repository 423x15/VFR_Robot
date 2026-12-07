"""Hauteurs en mm (au-dessus du plateau, d'une épaisseur ou d'une pièce) -> Z robot, à partir du zéro du plateau. Z+ descend."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))
sys.path.insert(0, str(Path(__file__).parent))

from pieces_test import dome
from test_execution_projet import CFG_CAL
from services import hauteurs
from services.relief import Relief, ReliefPlat
from services.stl import lire_stl
from services.trajectoire import valider_projet
from services.trajectoire_relief import preparer_hauteurs

PLAT = {**CFG_CAL, "calibration": {**CFG_CAL["calibration"], "plan_z": {"z0": 60.0, "gu": 0.0, "gv": 0.0}}}
# plateau qui descend de 0,002 mm par mm vers la droite : 0,6 mm sur 300 mm
INCLINE = {**CFG_CAL, "calibration": {**CFG_CAL["calibration"], "plan_z": {"z0": 60.0, "gu": 0.002, "gv": 0.0}}}


def cordon(points, h=5.0, **kw):
    return {"type": "cordon", "points": points, "tensions": [3.0] * len(points), "vitesse_mm_s": 20.0, "hauteur_mm": h, **kw}


def point(u, v, h=5.0):
    return {"type": "point", "x": u, "y": v, "duree_s": 0.5, "debit_v": 3.0, "hauteur_mm": h}


def test_a_plat_z_constant_et_deplacement():
    (c, p), zd = hauteurs.vers_absolu([cordon([(10, 10), (100, 10)]), point(50, 50, 2.0)], 20.0, 0.0, PLAT)
    assert c["z_depot_mm"] == pytest.approx(55.0) and "z_mm" not in c
    assert p["z_depot_mm"] == pytest.approx(58.0)
    assert zd == pytest.approx(40.0)
    assert valider_projet([c, p], zd, PLAT) is None


def test_epaisseur_ajoutee_partout():
    (c,), zd = hauteurs.vers_absolu([cordon([(10, 10), (100, 10)])], 20.0, 12.5, PLAT)
    assert c["z_depot_mm"] == pytest.approx(60 - 12.5 - 5)
    assert zd == pytest.approx(60 - 12.5 - 20)


def test_plateau_incline_z_par_point_au_dela_de_la_tolerance():
    (court,), _ = hauteurs.vers_absolu([cordon([(10, 10), (40, 10)])], 20.0, 0.0, INCLINE)     # 0,06 mm d'écart
    assert "z_mm" not in court and court["z_depot_mm"] == pytest.approx(60.02 - 5)              # côté le plus haut
    (long,), zd = hauteurs.vers_absolu([cordon([(10, 10), (200, 10)])], 20.0, 0.0, INCLINE)     # 0,38 mm d'écart
    assert long["z_mm"] == pytest.approx([60.02 - 5, 60.4 - 5])
    assert zd == pytest.approx(60.0 - 20)                                                       # plus haut coin du plateau


def test_hauteur_par_point():
    (c,), _ = hauteurs.vers_absolu([cordon([(10, 10), (50, 10), (90, 10)], hauteurs_mm=[5, 3, 5])], 20.0, 0.0, PLAT)
    assert c["z_mm"] == pytest.approx([55, 57, 55]) and c["z_depot_mm"] == pytest.approx(55)


def test_refus_sans_zero_et_hauteur_au_dessus_du_deplacement():
    with pytest.raises(ValueError, match="table zero"):
        hauteurs.vers_absolu([cordon([(10, 10), (100, 10)])], 20.0, 0.0, CFG_CAL)
    with pytest.raises(ValueError, match="travel height"):
        hauteurs.vers_absolu([cordon([(10, 10), (100, 10)], h=25.0)], 20.0, 0.0, PLAT)
    with pytest.raises(ValueError, match="robot travel"):
        hauteurs.vers_absolu([cordon([(10, 10), (100, 10)])], 80.0, 0.0, PLAT)                 # Z de déplacement < 0


def test_sur_piece_z_suit_la_surface_a_l_ecart_voulu():
    r = Relief(lire_stl(dome()), {"u": 150.0, "v": 150.0, "angle_deg": 0.0})
    (e,), zd, refus = preparer_hauteurs([cordon([(140, 150), (160, 150)], h=4.0)], r, PLAT, 10.0)
    assert not refus
    for (u, v), z in zip(e["points"], e["z_mm"]):
        assert z == pytest.approx(60.0 - (r.hauteur(u, v, 0.5) + 4.0), abs=0.05)
    assert zd == pytest.approx(60.0 - (r.hauteur_max + 10.0))


def test_relief_plat_pour_l_apercu():
    r = ReliefPlat(7.5)
    assert r.hauteur(12, 34, 0.5) == 7.5 and r.hauteur_max == 7.5 and not r.depasse(1, 2, 5, 7.6)
