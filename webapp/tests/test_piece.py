"""Faces horizontales d'une pièce, ligne médiane d'une gorge et contour en retrait."""
import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent))

from pieces_test import boitier_gorge, plaque_l
from services.piece import analyser, contour, decaler, ligne_mediane
from services.stl import ErreurPiece, lire_stl


def faces(b):
    return analyser(lire_stl(b))


def face(p, z, nature):
    return next(f for f in p["faces"] if f["z"] == z and f["nature"] == nature)


def distance_a_la_mediane_theorique(q, r_ext, r_int):
    """Distance au rectangle arrondi 69 × 39 centré, rayon (r_ext + r_int) / 2."""
    r = (r_ext + r_int) / 2
    dx, dy = abs(q[0]) - (34.5 - r), abs(q[1]) - (19.5 - r)
    dehors = math.hypot(max(dx, 0), max(dy, 0))
    return abs(dehors + min(max(dx, dy), 0) - r)


def longueur(chemin):
    return sum(math.dist(a, b) for a, b in zip(chemin, chemin[1:]))


def test_faces_du_boitier():
    p = faces(boitier_gorge())
    assert p["dimensions"] == [80.0, 50.0, 20.0]
    assert sorted((x["z"], x["nature"]) for x in p["faces"]) == [(18.0, "ring"), (20.0, "ring"), (20.0, "solid")]
    fond = face(p, 18.0, "ring")
    assert fond["largeur_mm"] == pytest.approx(3.0, abs=0.05) and fond["profondeur_mm"] == pytest.approx(2.0)
    assert [x["aire_mm2"] for x in p["faces"]] == sorted((x["aire_mm2"] for x in p["faces"]), reverse=True)


@pytest.mark.parametrize("rayons,attendue", [((6, 3), 208.27), ((0, 0), 216.0)])
def test_ligne_mediane(rayons, attendue):
    p = faces(boitier_gorge(*rayons))
    t = ligne_mediane(p, face(p, 18.0, "ring")["id"])
    assert t["longueur_mm"] == pytest.approx(attendue, abs=0.2)
    assert t["chemin_local"][0] == t["chemin_local"][-1]
    assert max(distance_a_la_mediane_theorique(q, *rayons) for q in t["chemin_local"]) <= 0.1
    assert max(math.dist(a, b) for a, b in zip(t["chemin_local"], t["chemin_local"][1:])) <= 1.0 + 1e-6
    assert (t["hauteur_piece_mm"], t["profondeur_face_mm"]) == (20.0, 2.0)
    assert sorted(t["empreinte"]) == [[-40.0, -25.0], [-40.0, 25.0], [40.0, -25.0], [40.0, 25.0]]


def test_petit_rayon_exterieur_devient_un_coin_vif():
    p = faces(boitier_gorge(1.0, 0.0))                       # rayon extérieur < demi-largeur de la gorge
    t = ligne_mediane(p, face(p, 18.0, "ring")["id"])
    assert t["longueur_mm"] == pytest.approx(216.0, abs=0.5)


def test_pas_de_miroir():
    p = faces(plaque_l())
    t = contour(p, p["faces"][0]["id"], 2.0)
    arriere = [q for q in t["chemin_local"] if q[1] < -5]     # branche haute du L : arrière (v < 0) et à gauche (u < 0)
    assert arriere and all(q[0] < 0 for q in arriere)


def test_contour_retrait_nul_suit_le_bord():
    p = faces(boitier_gorge(0, 0))
    t = contour(p, face(p, 20.0, "solid")["id"], 0.0)
    assert longueur(t["chemin_local"]) == pytest.approx(2 * (66 + 36), abs=0.1)


def test_refus():
    p = faces(boitier_gorge())
    ile, bord = face(p, 20.0, "solid")["id"], face(p, 20.0, "ring")["id"]
    with pytest.raises(ErreurPiece, match="ring"):
        ligne_mediane(p, ile)
    with pytest.raises(ErreurPiece, match="constant width"):
        ligne_mediane(p, bord)                               # bord extérieur vif, gorge arrondie : largeur variable aux coins
    with pytest.raises(ErreurPiece, match="too large"):
        contour(p, ile, 30.0)
    with pytest.raises(ErreurPiece, match="inset"):
        contour(p, ile, -1.0)
    with pytest.raises(ErreurPiece, match="face"):
        contour(p, 999, 1.0)


def test_decalage_qui_se_croise_refuse():
    haltere = [(0, 0), (20, 0), (20, 9), (22, 9), (22, 0), (42, 0), (42, 20), (22, 20), (22, 11), (20, 11), (20, 20), (0, 20)]
    with pytest.raises(ErreurPiece):
        decaler(haltere, 2.0)                                # le passage de 2 mm de large se refermerait


def test_contour_d_un_anneau_reste_sur_la_face():
    p = faces(boitier_gorge(0, 0))
    fond = face(p, 18.0, "ring")["id"]
    assert longueur(contour(p, fond, 1.0)["chemin_local"]) == pytest.approx(2 * (70 + 40), abs=0.1)
    for retrait in (3.0, 5.0):                               # sur le bord du trou, puis au-delà
        with pytest.raises(ErreurPiece, match="too large"):
            contour(p, fond, retrait)
    sans_largeur = {**p, "faces": [{**f, "largeur_mm": None} for f in p["faces"]]}
    assert contour(sans_largeur, fond, 1.0)["longueur_mm"] > 0


def _prisme(dessus):
    """Prisme 10 × 10 × 5 fermé sur les côtés ; `dessus` = triangles de la face supérieure."""
    c = [(0, 0), (10, 0), (10, 10), (0, 10)]
    cotes = []
    for p, q in zip(c, c[1:] + c[:1]):
        cotes += [((*p, 0), (*q, 0), (*q, 5)), ((*p, 0), (*q, 5), (*p, 5))]
    return [tuple(tuple((*s, 5) for s in t) for t in dessus), cotes]


def test_jonction_en_t_la_face_coupee_est_refusee():
    dessus, cotes = _prisme([((0, 0), (10, 0), (10, 10)), ((0, 0), (5, 5), (0, 10)), ((5, 5), (10, 10), (0, 10))])
    p = analyser([*dessus, *cotes])
    assert p["faces"] and all(f["nature"] == "other" for f in p["faces"])


def test_bruit_d_arrondi_les_sommets_restent_fondus():
    a, b = 4.123449, 4.123451                                    # de part et d'autre d'un arrondi à 1e-4
    dessus, cotes = _prisme([((0, 0), (10, 0), (a, a)), ((10, 0), (10, 10), (b, b)), ((10, 10), (0, 10), (a, a)),
                             ((0, 10), (0, 0), (b, b))])
    p = analyser([*dessus, *cotes])
    assert [(f["nature"], f["aire_mm2"]) for f in p["faces"]] == [("solid", 100.0)]


# ---------------------------------------------------------------- régions lisses (faces inclinées ou courbes)

def _boite(points):
    return [(round(min(p[k] for p in points), 3), round(max(p[k] for p in points), 3)) for k in (0, 1)]


def test_region_inclinee_et_son_bord():
    from pieces_test import plan_incline
    from services.piece import regions
    r = regions(analyser(lire_stl(plan_incline(30))))
    assert len(r) == 1 and r[0]["triangles"]
    assert _boite(r[0]["bord"]) == [(-30.0, 30.0), (-20.0, 20.0)]
    assert r[0]["bord"][0] == r[0]["bord"][-1]
    assert max(math.dist(a, b) for a, b in zip(r[0]["bord"], r[0]["bord"][1:])) <= 1.0 + 1e-6


def test_region_courbe_d_un_seul_tenant():
    from pieces_test import dome
    from services.piece import regions
    r = regions(analyser(lire_stl(dome())))
    assert len(r) == 1 and _boite(r[0]["bord"]) == [(-40.0, 40.0), (-40.0, 40.0)]


def test_region_d_un_maillage_ouvert_sans_bord():
    from services.piece import regions
    feuille = [((0, 0, 1), (10, 0, 1), (10, 10, 1)), ((0, 0, 1), (10, 10, 1), (0, 10, 1))]
    r = regions(analyser(feuille))
    assert len(r) == 1 and r[0]["bord"] is None
