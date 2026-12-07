"""API en mode hauteurs : Lancer, essai à blanc sur pièce, aller-à et aperçu sans pièce, à partir du zéro du plateau."""
import copy
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))
sys.path.insert(0, str(Path(__file__).parent))

from api import auth
from api import piece as api_piece
from api import trajectoire as api_trajectoire
from services import config
from test_api_relief import CFG, Robot, importer
from test_execution_projet import FauxDoseur

ZERO = {**CFG, "calibration": {**CFG["calibration"], "plan_z": {"z0": 60.0, "gu": 0.0, "gv": 0.0}}}


@pytest.fixture
def banc(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient
    from main import app
    etat = {"cfg": copy.deepcopy(ZERO)}
    monkeypatch.setattr(auth, "PIN", None)
    monkeypatch.setattr(api_piece, "DOSSIER", tmp_path / "pieces")
    monkeypatch.setattr(config, "read_config", lambda *a, **k: copy.deepcopy(etat["cfg"]))
    robot = Robot()
    for nom, valeur in (("_robot", robot), ("_doseur", FauxDoseur([])), ("_en_cours", False), ("_essai_reussi", None)):
        monkeypatch.setattr(api_trajectoire, nom, valeur, raising=False)
    api_trajectoire._fil_actif.clear()
    return TestClient(app), robot, etat


def corps(**kw):
    return {"elements": [{"type": "cordon", "points": [[130, 150], [170, 150]], "tensions": [3, 3], "vitesse_mm_s": 50, "hauteur_mm": 5}],
            "hauteur_deplacement_mm": 20, **kw}


def chemins(robot):
    return [j for j in robot.j if j[0] == "chemin"]


def test_lancer_a_plat_avec_epaisseur(banc):
    c, robot, _ = banc
    r = c.post("/api/execution", json=corps(epaisseur_mm=10))
    assert r.status_code == 200, r.text
    assert chemins(robot)[0][2] == pytest.approx(60 - 10 - 5)


def test_sans_zero_rien_ne_part(banc):
    c, robot, etat = banc
    etat["cfg"] = copy.deepcopy(CFG)
    r = c.post("/api/execution", json=corps())
    assert r.status_code == 422 and "table zero" in r.text and not robot.j


def test_element_sans_hauteur_refuse(banc):
    c, _, _ = banc
    b = corps()
    del b["elements"][0]["hauteur_mm"]
    assert c.post("/api/execution", json=b).status_code == 422


def test_sur_piece_sans_reglage_de_hauteur_essai_a_blanc_exige(banc):
    c, robot, _ = banc
    i = importer(c)
    b = corps(piece={"id": i, "nom": "coin.stl", "pose": {"u": 150, "v": 150, "angle_deg": 0}})
    assert c.post("/api/execution", json={**b, "sans_dosage": False}).status_code == 409    # essai à blanc d'abord
    assert c.post("/api/execution", json={**b, "sans_dosage": True}).status_code == 200
    zs = chemins(robot)[0][2]
    assert max(zs) <= 60 - 5 + 1e-6 and min(zs) < 60 - 5 - 20                             # la pointe monte avec la pièce


def test_aller_a_en_hauteur(banc):
    c, robot, _ = banc
    vus = []
    robot.aller_au_dessus = lambda x, y, z, v: vus.append(z)
    robot.position = lambda: {"x_mm": 10.0, "y_mm": 10.0, "z_mm": 30.0}
    r = c.post("/api/aller-a", json={"u": 50, "v": 50, "hauteur_mm": 3, "epaisseur_mm": 2})
    assert r.status_code == 409 and "travel height first" in r.text and not vus      # jamais de trajet en biais à la hauteur de dépôt
    robot.position = lambda: {"x_mm": 50.3, "y_mm": 50.0, "z_mm": 30.0}
    r = c.post("/api/aller-a", json={"u": 50, "v": 50, "hauteur_mm": 3, "epaisseur_mm": 2})
    assert r.status_code == 200, r.text
    assert vus == [pytest.approx(55.0)]
    assert c.post("/api/aller-a", json={"u": 50, "v": 50, "z_deplacement_mm": 61}).status_code == 422   # sous le plateau


def test_apercu_sans_piece(banc):
    c, _, _ = banc
    r = c.post("/api/apercu", json={"epaisseur_mm": 4, "hauteur_deplacement_mm": 20,
                                    "elements": [{"type": "cordon", "points": [[10, 10], [60, 10]], "vitesse_mm_s": 20, "hauteur_mm": 5},
                                                 {"type": "point", "x": 80, "y": 10, "duree_s": 1, "hauteur_mm": 2}]})
    assert r.status_code == 200, r.text
    t = r.json()["trajet"]
    assert [x["type"] for x in t] == ["descend", "dose", "lift", "travel", "descend", "dwell", "lift"]
    assert t[1]["points"][0][2] == pytest.approx(9.0)                   # pointe à 4 + 5 mm au-dessus du plateau
    assert t[0]["points"][0][2] == pytest.approx(24.0)                  # déplacement à 4 + 20 mm
    assert t[5]["points"][0][2] == pytest.approx(6.0)


def test_aller_a_au_dessus_de_la_piece(banc):
    c, robot, _ = banc
    i = importer(c)
    vus = []
    robot.aller_au_dessus = lambda x, y, z, v: vus.append(z)
    piece = {"id": i, "nom": "coin.stl", "pose": {"u": 150, "v": 150, "angle_deg": 0}}
    robot.position = lambda: {"x_mm": 100.0, "y_mm": 150.0, "z_mm": 30.0}
    assert c.post("/api/aller-a", json={"u": 100, "v": 150, "hauteur_mm": 5, "piece": piece}).status_code == 200
    robot.position = lambda: {"x_mm": 170.0, "y_mm": 150.0, "z_mm": 30.0}
    assert c.post("/api/aller-a", json={"u": 170, "v": 150, "hauteur_mm": 5, "piece": piece}).status_code == 200
    assert vus[0] == pytest.approx(55.0, abs=0.01) and vus[1] < 55.0 - 20            # la pointe monte avec la pente


def test_hauteur_de_la_pointe(banc):
    c, robot, _ = banc
    robot.position = lambda: {"x_mm": 50.0, "y_mm": 40.0, "z_mm": 52.0}
    r = c.post("/api/hauteur-pointe", json={"epaisseur_mm": 3}).json()
    assert r == {"u": pytest.approx(50.0), "v": pytest.approx(40.0), "hauteur_mm": 5.0}
    robot.position = lambda: {"x_mm": 50.0, "y_mm": 40.0, "z_mm": 52.0, "perime": True}
    assert c.post("/api/hauteur-pointe", json={}).status_code == 409


def test_aller_a_a_la_hauteur_de_deplacement(banc):
    c, robot, _ = banc
    vus = []
    robot.aller_au_dessus = lambda x, y, z, v: vus.append(z)
    assert c.post("/api/aller-a", json={"u": 50, "v": 50, "hauteur_deplacement_mm": 20, "epaisseur_mm": 5}).status_code == 200
    assert vus == [pytest.approx(35.0)]


def test_le_z_absolu_du_client_est_ignore_en_mode_hauteurs(banc):
    c, robot, _ = banc
    b = corps(epaisseur_mm=10)
    b["elements"][0]["z_mm"] = [59.9, 59.9]
    assert c.post("/api/execution", json=b).status_code == 200
    assert chemins(robot)[0][2] == pytest.approx(45.0)


def test_apercu_hauteurs_de_mauvaise_longueur_422(banc):
    c, _, _ = banc
    r = c.post("/api/apercu", json={"elements": [{"type": "cordon", "points": [[10, 10], [60, 10]], "vitesse_mm_s": 20, "hauteurs_mm": [5]}]})
    assert r.status_code == 422


def test_aller_a_refuse_une_descente_ou_le_corps_toucherait_la_piece(banc):
    """« Check with robot » sur une pièce : même contrôle de collision qu'au Lancer, rien ne bouge si refus."""
    c, robot, etat = banc
    i = importer(c)                                                     # coin incliné à 30°, point haut côté u = 180
    etat["cfg"]["aiguille"] = {**etat["cfg"]["aiguille"], "longueur_mm": 1.0, "corps_mm": 40.0}
    vus = []
    robot.aller_au_dessus = lambda x, y, z, v: vus.append(z)
    robot.position = lambda: {"x_mm": 125.0, "y_mm": 150.0, "z_mm": 30.0}
    piece = {"id": i, "nom": "coin.stl", "pose": {"u": 150, "v": 150, "angle_deg": 0}}
    r = c.post("/api/aller-a", json={"u": 125, "v": 150, "hauteur_mm": 1, "piece": piece})
    assert r.status_code == 422 and "would hit the part" in r.json()["detail"] and not vus
