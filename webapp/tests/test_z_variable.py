"""Z variable : le découpage en segments doit suivre la hauteur, pas seulement le tracé XY.
Défaut corrigé le 2026-12-03 : un trait droit à hauteur variable devenait un seul segment, les hauteurs intermédiaires étaient perdues."""
import sys
import threading
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from services.robot import ServiceRobot
from services.trajectoire import reechantillonner, segmenter_chemin

PTS = reechantillonner([(10.0, 10.0), (110.0, 10.0)], 1.0)


def _bosse(x):                       # Z+ fait descendre : la pointe doit MONTER à Z 40 au milieu
    return 56.0 - 16.0 * max(0.0, 1 - abs(x - 60.0) / 50.0)


def _dome(x):
    return 56.0 - 16.0 * max(0.0, 1 - ((x - 60.0) / 50.0) ** 2)


@pytest.mark.parametrize("profil", [_bosse, _dome])
@pytest.mark.parametrize("continu", [True, False])
def test_le_robot_recoit_un_z_fidele_sur_un_trait_droit(profil, continu, monkeypatch):
    service = ServiceRobot(sim=True)
    cibles = [(*PTS[0], profil(PTS[0][0]))]
    pilote = service._robot
    monkeypatch.setattr(pilote, "chemin_continu", lambda pts, v, timeout_s=0: cibles.extend((x, y, z) for x, y, z, _ in pts))
    ligne = pilote.ligne_a
    monkeypatch.setattr(pilote, "ligne_a", lambda x, y, z, v, *a: (cibles.append((x, y, z)), ligne(x, y, z, v, *a)))
    zs = [profil(x) for x, _ in PTS]
    service.executer_chemin(PTS, zs, 100.0, lambda *a: None, threading.Event(), continu=continu, sans_arcs=True,
                            vitesse_approche_mm_s=100.0, tolerance_arc_mm=0.8)
    trajet = cibles[cibles.index((*PTS[0], zs[0]), 0):]
    trajet = [c for i, c in enumerate(trajet) if i == 0 or c[0] > trajet[i - 1][0]]      # sans l'approche
    for x, z in zip((p[0] for p in PTS), zs):                       # le Z réellement parcouru en chaque point
        (x0, _, z0), (x1, _, z1) = next((a, b) for a, b in zip(trajet, trajet[1:]) if a[0] - 1e-6 <= x <= b[0] + 1e-6)
        assert z0 + (z1 - z0) * (x - x0) / (x1 - x0) == pytest.approx(z, abs=0.11), x


def test_plan_incline_reste_un_seul_segment():
    zs = [56.0 - 0.1 * x for x, _ in PTS]
    assert len(segmenter_chemin(PTS, 0.8, z=zs)) == 1


def test_a_z_variable_jamais_d_arc():
    import math
    cercle = [(50 + 20 * math.cos(a / 30), 50 + 20 * math.sin(a / 30)) for a in range(100)]
    assert all(s["type"] == "ligne" for s in segmenter_chemin(cercle, 0.5, z=[50.0] * len(cercle)))
