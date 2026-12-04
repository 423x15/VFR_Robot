"""Trajet complet pour l'animation : mêmes points et même ordre que ce que reçoit le robot."""
import sys
import threading
import time
from dataclasses import asdict
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))
sys.path.insert(0, str(Path(__file__).parent))

from pieces_test import dome, paroi, plan_incline
from services.aiguille import CORPS, DEFAUT, valider
from services.relief import Relief
from services.stl import lire_stl
from services.trajectoire import _repere, executer_projet
from services.trajectoire_relief import preparer
from services.trajet import construire
from test_api_relief import banc, importer            # noqa: F401  (fixture)
from test_execution_projet import CFG_CAL, FauxDoseur, FauxRobot, cordon, point

POSE = {"u": 150.0, "v": 150.0, "angle_deg": 0.0}
Z0, MARGE = 30.0, 5.0
ELEMENTS = [cordon([(130, 150), (170, 155)]), point(150, 140)]


def relief(b):
    return Relief(lire_stl(b), POSE)


def trajet(elements, r, aiguille=DEFAUT):
    return construire(elements, r, MARGE, aiguille, v_approche=30.0)


def test_ordre_hauteurs_et_durees():
    r = relief(plan_incline(30))
    t = trajet(ELEMENTS, r)
    assert [(x["type"], x["element"]) for x in t] == [("descend", 1), ("dose", 1), ("lift", 1), ("travel", 2),
                                                      ("descend", 2), ("dwell", 2), ("lift", 2)]
    haut = r.hauteur_max + MARGE
    assert t[0]["points"][0][2] == pytest.approx(haut) and t[3]["points"][0] == t[2]["points"][-1]
    assert [p[2] for p in t[3]["points"]] == pytest.approx([haut, haut])
    assert all(len(x["raisons"]) == len(x["points"]) for x in t) and not any(any(x["raisons"]) for x in t)
    v = ELEMENTS[0]["vitesse_mm_s"]
    longueur = sum(((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 + (b[2] - a[2]) ** 2) ** 0.5 for a, b in zip(t[1]["points"], t[1]["points"][1:]))
    assert t[1]["duree_s"] == pytest.approx(longueur / v) and t[5]["duree_s"] == ELEMENTS[1]["duree_s"]
    assert t[3]["duree_s"] == pytest.approx(((20 ** 2 + 15 ** 2) ** 0.5) / 30.0)


class Espion(FauxRobot):
    def __init__(self):
        super().__init__([])
        self.mouvements = []

    def deplacer_a(self, x, y, z, vitesse_mm_s, z_en_dernier, stop_event=None):
        self.mouvements.append(("aller", (x, y, z)))

    def executer_chemin(self, points, z_mm, vitesse_mm_s, callback, stop_event, au_depart=None, **kw):
        z = z_mm if isinstance(z_mm, list) else [z_mm] * len(points)
        self.mouvements.append(("chemin", [(x, y, h) for (x, y), h in zip(points, z)]))


def test_trajet_egal_aux_mouvements_du_robot():
    r = relief(plan_incline(30))
    prets, zd, refus = preparer(ELEMENTS, r, Z0, MARGE, CFG_CAL)
    assert not refus
    robot = Espion()
    executer_projet(prets, zd, robot, FauxDoseur([]), CFG_CAL, lambda *a: None, lambda *a: None, lambda: None,
                    pytest.fail, threading.Event(), sans_dosage=True)

    def vers_robot(p):
        u, v, h = p
        return (*_repere(CFG_CAL, [(u, v)])[0][0], Z0 + r.hauteur_max - h)

    t = {(x["type"], x["element"]): [vers_robot(p) for p in x["points"]] for x in trajet(ELEMENTS, r)}
    attendu = [("aller", t["descend", 1][0]), ("chemin", t["dose", 1]),
               ("aller", t["travel", 2][-1]), ("aller", t["descend", 2][-1]), ("aller", t["lift", 2][-1])]
    assert [m[0] for m in robot.mouvements] == [m[0] for m in attendu]
    for (_, recu), (genre, voulu) in zip(robot.mouvements, attendu):
        recus, voulus = (recu, voulu) if genre == "chemin" else ([recu], [voulu])
        assert len(recus) == len(voulus)
        for a, b in zip(recus, voulus):
            assert a == pytest.approx(b, abs=1e-6)
    assert t["descend", 1][-1] == t["dose", 1][0]


def test_refus_marques_sur_un_trajet_complet():
    t = trajet([cordon([(150, 140), (150, 160)])], relief(paroi(15)), valider({**asdict(DEFAUT), "corps_mm": 30}))
    assert [x["type"] for x in t] == ["descend", "dose", "lift"]
    assert set(t[1]["raisons"]) == {CORPS} and t[0]["raisons"][-1] == CORPS and t[0]["raisons"][0] is None


def test_sans_element():
    assert trajet([], relief(plan_incline(30))) == []


def corps(i, elements, chemins=()):
    return {"pose": POSE, "chemins": list(chemins), "trajet": {"marge": MARGE, "elements": elements}}


def test_apercu_rend_le_trajet_sans_z0_ni_aiguille(banc):             # noqa: F811
    c, robot = banc
    i = importer(c)
    r = c.post(f"/api/piece/{i}/apercu", json=corps(i, [{"type": "cordon", "points": [[130, 150], [170, 150]], "vitesse_mm_s": 20},
                                                        {"type": "point", "x": 150, "y": 140, "duree_s": 0.5}]))
    assert r.status_code == 200, r.text
    assert [x["type"] for x in r.json()["trajet"]][:3] == ["descend", "dose", "lift"] and not robot.j
    vide = c.post(f"/api/piece/{i}/apercu", json=corps(i, []))
    assert vide.status_code == 200 and vide.json()["trajet"] == []


def test_apercu_sans_trajet_inchange(banc):                            # noqa: F811
    c, _ = banc
    i = importer(c)
    r = c.post(f"/api/piece/{i}/apercu", json={"pose": POSE, "chemins": []})
    assert r.json() == {"chemins": [], "trajet": []}


def test_dessin_trop_long_refuse(banc):                                # noqa: F811
    c, _ = banc
    i = importer(c)
    long = [[0, 0], [1900, 0]] * 15
    r = c.post(f"/api/piece/{i}/apercu", json=corps(i, [{"type": "cordon", "points": long, "vitesse_mm_s": 20}]))
    assert r.status_code == 422


def test_duree_raisonnable_avec_un_corps_large(banc, monkeypatch):     # noqa: F811
    import copy
    from services import config
    from test_api_relief import CFG
    forme = {**asdict(DEFAUT), "longueur_mm": 4.0, "corps_mm": 40.0}
    monkeypatch.setattr(config, "read_config", lambda *a, **k: {**copy.deepcopy(CFG), "aiguille": forme})
    c, _ = banc
    i = importer(c, dome(0.5))                                         # environ 50 000 triangles
    traits = [[[115, v], [185, v]] for v in range(115, 186, 5)]        # un peu plus de 1 m de dessin
    elements = [{"type": "cordon", "points": t, "vitesse_mm_s": 20} for t in traits]
    c.post(f"/api/piece/{i}/apercu", json={"pose": POSE, "chemins": []})       # relief construit une fois
    t0 = time.perf_counter()
    r = c.post(f"/api/piece/{i}/apercu", json=corps(i, elements, traits))
    assert r.status_code == 200, r.text[:300]
    assert time.perf_counter() - t0 < 2.0
