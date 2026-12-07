"""Éléments d'un projet avec pièce -> chemins à hauteur variable, refus de pente et de collision. Z+ fait descendre."""
import math
import sys
import threading
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))
sys.path.insert(0, str(Path(__file__).parent))

from pieces_test import dome, marche, plan_incline, plaque_trouee, rainure_etroite
from test_execution_projet import CFG_CAL, FauxDoseur, cordon, point
from services.relief import Relief
from services.robot import ServiceRobot
from services.stl import lire_stl
from services.trajectoire import executer_projet, valider_projet
from services.trajectoire_relief import preparer

POSE = {"u": 150.0, "v": 150.0, "angle_deg": 0.0}
Z0, MARGE = 30.0, 5.0


def relief(b):
    return Relief(lire_stl(b), POSE)


def pret(elements, r, z0=Z0):
    return preparer(elements, r, z0, MARGE, CFG_CAL)


def test_plan_incline_z_suit_la_surface():
    r = relief(plan_incline(30))
    (e,), zd, refus = pret([cordon([(125, 150), (175, 150)])], r)
    assert not refus and zd == Z0 - MARGE and e["relief"] is True
    assert len(e["points"]) == len(e["z_mm"]) == len(e["tensions"]) >= 101
    assert e["points"][0] == (125, 150) and e["points"][-1] == (175, 150)
    for (u, v), z in zip(e["points"], e["z_mm"]):
        assert z == pytest.approx(Z0 + r.hauteur_max - r.hauteur(u, v, 0.5), abs=0.05)
    assert valider_projet([e], zd, CFG_CAL) is None


def test_les_sommets_dessines_sont_conserves_et_les_tensions_interpolees():
    (e,), _, _ = pret([cordon([(125, 150), (150.3, 150.2), (175, 150)], tensions=[2.0, 6.0, 2.0])], relief(plan_incline(10)))
    k = e["points"].index((150.3, 150.2))
    assert e["tensions"][k] == pytest.approx(6.0, abs=1e-6)


def test_hors_piece_le_plateau_et_point_de_dosage():
    r = relief(plan_incline(30))
    (c, p), _, refus = pret([cordon([(20, 20), (40, 20)]), point(150, 150)], r)
    assert not refus and set(round(z, 6) for z in c["z_mm"]) == {round(Z0 + r.hauteur_max, 6)}
    assert p["z_depot_mm"] == pytest.approx(Z0 + r.hauteur_max - r.hauteur(150, 150, 0.5), abs=0.05)


# Une pente raide n'est plus un refus (2026-12-07) : marche et trou sont franchis, la pointe passe au-dessus de la surface.
@pytest.mark.parametrize("piece, element, raison", [
    (marche(), cordon([(140, 150), (160, 150)]), None),
    (plaque_trouee(), cordon([(135, 150), (165, 150)]), None),
    (rainure_etroite(), point(150, 150), "dispenser body"),
    (marche(), point(149.0, 150), None),
])
def test_refus(piece, element, raison):
    elements, _, refus = pret([element], relief(piece))
    if raison is None:
        assert not refus
        return
    assert refus and raison in refus[0]["raison"] and refus[0]["element"] == 1 and "u" in refus[0]


def test_corps_de_l_aiguille_dans_une_rainure():
    r = relief(rainure_etroite())
    assert r.hauteur(150, 150, 0.5) == pytest.approx(5) and r.hauteur(150, 150, 5) == pytest.approx(20)
    _, _, refus = pret([cordon([(150, 140), (150, 160)])], r)
    assert refus and "dispenser body" in refus[0]["raison"]


def test_reglage_trop_haut_ou_hors_course():
    r = relief(plan_incline(30))
    _, _, refus = pret([point(150, 150)], r, z0=3.0)
    assert refus and "too tall" in refus[0]["raison"]
    _, _, refus = pret([point(20, 20)], r, z0=90.0)
    assert refus and "robot travel" in refus[0]["raison"]


@pytest.mark.parametrize("piece, trait, continu", [
    (dome, [(112, 150), (188, 150)], True), (dome, [(120, 125), (180, 172)], False),
    (plan_incline, [(124, 140), (176, 165)], True)])
def test_aucun_segment_envoye_ne_passe_sous_la_surface(piece, trait, continu, monkeypatch):
    piece = piece()
    r = relief(piece)
    elements, zd, refus = pret([cordon(trait, vitesse_mm_s=100.0)], r)
    assert not refus, refus
    service = ServiceRobot(sim=True)
    pilote, journal = service._robot, []
    for nom in ("ligne_a", "aller_a"):
        f = getattr(pilote, nom)
        monkeypatch.setattr(pilote, nom, lambda x, y, z, *a, _f=f: (journal.append((x, y, z)), _f(x, y, z, *a))[1])
    monkeypatch.setattr(pilote, "chemin_continu", lambda pts, v, timeout_s=0: journal.extend((x, y, z) for x, y, z, _ in pts))
    fins, erreurs = [], []
    executer_projet(elements, zd, service, FauxDoseur([]), {**CFG_CAL, "trace_continu_m7": continu, "vitesse_approche_mm_s": 100.0},
                    lambda *a: None, lambda *a: None, lambda: fins.append(1), erreurs.append, threading.Event(), sans_dosage=True)
    assert fins and not erreurs, erreurs
    depart = elements[0]["points"][0]
    i = next(k for k, c in enumerate(journal) if math.dist(c[:2], depart) < 1e-3 and abs(c[2] - elements[0]["z_mm"][0]) < 1e-3)
    assert i > 0 and journal[i - 1][2] == pytest.approx(zd) and math.dist(journal[i - 1][:2], depart) < 1e-3   # descente verticale
    fin = elements[0]["points"][-1]
    j = next(k for k in range(i + 1, len(journal)) if math.dist(journal[k][:2], fin) < 1e-3)
    trajet = journal[i:j + 1]
    assert len(trajet) >= 2                       # un plan incliné se parcourt en un seul segment
    for a, b in zip(trajet, trajet[1:]):
        for k in range(21):
            x, y, z = (a[n] + (b[n] - a[n]) * k / 20 for n in range(3))
            assert z <= Z0 + r.hauteur_max - r.hauteur(x, y, 0.5) + 0.2, (x, y, z)


@pytest.mark.parametrize("saut", [0.3, 0.7, 0.82])
@pytest.mark.parametrize("trait", [[(140, 150), (160, 150)], [(160.13, 150), (140.0, 151.7)]])
def test_petite_marche_le_bord_de_la_pointe_passe_au_dessus(saut, trait):
    r = relief(marche(5, 5 + saut))
    (e,), _, refus = pret([cordon(trait)], r)
    assert not refus
    h = [Z0 + r.hauteur_max - z for z in e["z_mm"]]
    for (a, ha), (b, hb) in zip(zip(e["points"], h), zip(e["points"][1:], h[1:])):
        for k in range(41):
            t = k / 40
            q = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
            assert ha + (hb - ha) * t >= r.hauteur(*q, 0.5) - 0.1, (q, saut)


def test_assez_haut_au_dessus_de_la_rainure_plus_de_collision():
    """Le corps de l'aiguille se contrôle à la vraie hauteur de la pointe : 15 mm au-dessus du fond, il passe."""
    from services.trajectoire_relief import geometrie
    from services.aiguille import DEFAUT
    r = relief(rainure_etroite())
    assert geometrie({**cordon([(150, 140), (150, 160)]), "hauteur_mm": 0}, r, DEFAUT)[2]
    assert not geometrie({**cordon([(150, 140), (150, 160)]), "hauteur_mm": 15}, r, DEFAUT)[2]
