"""API du dessin sur pièce : relief, aperçu, exécution (Z calculés par le serveur), essai à blanc obligatoire."""
import copy
import sys
from dataclasses import asdict
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))
sys.path.insert(0, str(Path(__file__).parent))

from api import auth
from api import piece as api_piece
from api import trajectoire as api_trajectoire
from pieces_test import marche, plan_incline
from services import config, recettes
from services.aiguille import DEFAUT, empreinte
from test_execution_projet import CFG_CAL, FauxDoseur, FauxRobot

CFG = {**CFG_CAL, "aiguille": asdict(DEFAUT)}


class Robot(FauxRobot):
    simule = True
    arreter = False

    def __init__(self):
        super().__init__([])

    def verifier_pret_a_tracer(self): pass

    def executer_chemin(self, points, z_mm, v, callback, stop_event, au_depart=None, **kw):
        self.j.append(("chemin", list(points), list(z_mm) if isinstance(z_mm, list) else z_mm))
        if self.arreter:
            stop_event.set()


@pytest.fixture
def banc(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient
    from main import app
    monkeypatch.setattr(auth, "PIN", None)
    monkeypatch.setattr(api_piece, "DOSSIER", tmp_path / "pieces")
    monkeypatch.setattr(config, "read_config", lambda *a, **k: copy.deepcopy(CFG))
    robot = Robot()
    for nom, valeur in (("_robot", robot), ("_doseur", FauxDoseur([])), ("_en_cours", False), ("_essai_reussi", None)):
        monkeypatch.setattr(api_trajectoire, nom, valeur, raising=False)
    api_trajectoire._fil_actif.clear()
    return TestClient(app), robot


def importer(c, octets=None):
    r = c.post("/api/piece?nom=coin.stl", content=octets or plan_incline(30))
    assert r.status_code == 200, r.text
    return r.json()["id"]


def projet(identifiant, z0=30.0, **pose):
    return {"elements": [{"type": "cordon", "points": [[130, 150], [170, 150]], "tensions": [3, 3], "vitesse_mm_s": 50, "z_depot_mm": 1}],
            "z_deplacement_mm": 99,
            "piece": {"id": identifiant, "nom": "coin.stl", "pose": {"u": 150, "v": 150, "angle_deg": 0, **pose}, "z0": z0, "marge": 5, "aiguille": empreinte(DEFAUT)}}


def lancer(c, corps, sans_dosage):
    return c.post("/api/execution", json={**corps, "sans_dosage": sans_dosage})


def test_relief_et_apercu(banc):
    c, _ = banc
    i = importer(c)
    g = c.get(f"/api/piece/{i}/relief?pas=1").json()
    assert (g["nx"], g["ny"]) == (60, 40) and g["hauteur_max"] == pytest.approx(34.64, abs=0.01)
    assert len(g["empreinte_locale"]) == 4 and len(g["point_haut_local"]) == 2
    a = c.post(f"/api/piece/{i}/apercu", json={"pose": {"u": 150, "v": 150, "angle_deg": 0}, "chemins": [[[130, 150], [170, 150]], [[100, 150], [130, 150]]]}).json()
    assert a["chemins"][0]["points"][-1][2] > a["chemins"][0]["points"][0][2] and not a["chemins"][0]["refus"]
    assert a["chemins"][1]["refus"] == []                                     # bord bas du coin : hauteur nulle, aucune marche


def test_le_serveur_calcule_les_hauteurs(banc):
    c, robot = banc
    assert lancer(c, projet(importer(c)), True).status_code == 200
    (_, points, z), = [x for x in robot.j if isinstance(x, tuple)]
    assert z[0] > z[-1] and len(z) == len(points) > 50                      # ni le Z 1 ni le déplacement 99 du client
    assert any(isinstance(x, str) and x.startswith("deplacer_a") and ",25," in x for x in robot.j)   # z0 30 - marge 5


def test_dosage_seulement_apres_un_essai_reussi_du_meme_projet(banc):
    c, robot = banc
    p = projet(importer(c))
    r = lancer(c, p, False)
    assert r.status_code == 409 and "dry run" in r.json()["detail"] and not robot.j
    assert lancer(c, p, True).status_code == 200
    assert lancer(c, p, False).status_code == 200
    for autre in (projet(p["piece"]["id"], u=151), projet(p["piece"]["id"], z0=31.0),
                  {**p, "elements": [{**p["elements"][0], "points": [[130, 150], [169, 150]]}]}):
        assert lancer(c, autre, False).status_code == 409


def test_essai_arrete_ne_vaut_pas(banc):
    c, robot = banc
    p = projet(importer(c))
    robot.arreter = True
    assert lancer(c, p, True).status_code == 200
    robot.arreter = False
    assert lancer(c, p, False).status_code == 409


@pytest.mark.parametrize("corps, code, texte", [
    (lambda i: projet(i, z0=None), 422, "part height"),
    (lambda i: projet("0123456789abcdef"), 404, "import the file again"),
    (lambda i: projet(i, z0=3.0), 422, "too tall"),
])
def test_refus_rien_ne_bouge(banc, corps, code, texte):
    c, robot = banc
    r = lancer(c, corps(importer(c)), True)
    assert r.status_code == code and texte in r.json()["detail"] and not robot.j


def test_pente_refusee_avec_numero_d_element(banc):
    c, robot = banc
    p = projet(importer(c, marche()))
    r = lancer(c, p, True)
    assert r.status_code == 422 and r.json()["detail"].startswith("element 1: too steep here") and not robot.j


def test_calculs_refuses_pendant_une_execution(banc, monkeypatch):
    c, _ = banc
    i = importer(c)
    monkeypatch.setattr(api_trajectoire, "_en_cours", True)
    assert c.get(f"/api/piece/{i}/relief").status_code == 409
    assert c.post(f"/api/piece/{i}/apercu", json={"pose": {"u": 1, "v": 1, "angle_deg": 0}, "chemins": []}).status_code == 409


def test_config_reglage_d_aiguille():
    from pydantic import ValidationError
    from api.config import ConfigParams
    assert ConfigParams(z_plateau_aiguille=64.5).z_plateau_aiguille == 64.5
    with pytest.raises(ValidationError):
        ConfigParams(z_plateau_aiguille=500)


def test_recette_garde_la_piece(tmp_path):
    corps = {"nom": "n", "materiau": "", "elements": [], "reglages": {"vitesse_mm_s": 50, "z_depot_mm": 56, "z_deplacement_mm": 40, "debit_v": 3, "duree_point_s": 0.3},
             "piece": {"id": "0123456789abcdef", "nom": "coin.stl", "pose": {"u": 1, "v": 2, "angle_deg": 3}, "z0": None, "marge": 5,
                       "hauteur_max": 12, "empreinte": [[0, 0], [1, 0], [1, 1]], "point_haut": [0, 0]}}
    r = recettes.creer(corps, tmp_path)
    assert recettes.lire(r["id"], tmp_path)["piece"] == corps["piece"]
    sans = {k: v for k, v in corps.items() if k != "piece"}
    assert recettes.enregistrer(r["id"], sans, tmp_path)["piece"] is None
    for mauvaise in ({"id": "../x"}, {**corps["piece"], "pose": {"u": "a"}}, {**corps["piece"], "marge": 0}):
        with pytest.raises(recettes.ErreurRecette):
            recettes.creer({**corps, "piece": mauvaise}, tmp_path)


def test_maillage_relu(banc):
    c, _ = banc
    i = importer(c)
    m = c.get(f"/api/piece/{i}").json()
    assert m["id"] == i and m["sommets"] and m["triangles"]
    assert c.get("/api/piece/0123456789abcdef").status_code == 404


@pytest.mark.parametrize("enlever", [0, 1])
def test_maillage_ouvert_refuse_la_pointe_ne_plonge_pas(banc, enlever):
    c, robot = banc
    octets = plan_incline(30)                                   # les deux premiers triangles sont le dessus incliné
    n = int.from_bytes(octets[80:84], "little")
    ouvert = octets[:80] + (n - 1).to_bytes(4, "little") + octets[84:84 + 50 * enlever] + octets[84 + 50 * (enlever + 1):]
    i = importer(c, ouvert)
    r = c.get(f"/api/piece/{i}/relief")
    assert r.status_code == 422 and "not closed" in r.json()["detail"]
    p = projet(i)
    p["elements"] = [{"type": "point", "x": 150, "y": 150, "duree_s": 0.1, "debit_v": 3, "z_depot_mm": 1}]
    r = lancer(c, p, True)
    assert r.status_code == 422 and "not closed" in r.json()["detail"] and not robot.j


@pytest.mark.parametrize("cle, valeur", [
    ("calibration", {**CFG_CAL["calibration"], "origine": [5.0, 0.0]}), ("inverser_y", True), ("trace_continu_m7", False)])
def test_essai_perime_si_le_banc_change(banc, monkeypatch, cle, valeur):
    c, _ = banc
    p = projet(importer(c))
    assert lancer(c, p, True).status_code == 200
    monkeypatch.setattr(config, "read_config", lambda *a, **k: {**copy.deepcopy(CFG), cle: valeur})
    assert lancer(c, p, False).status_code == 409


def test_essai_oublie_a_chaque_connexion(banc, monkeypatch):
    c, robot = banc
    p = projet(importer(c))
    assert lancer(c, p, True).status_code == 200
    api_trajectoire.init_services(robot=robot)                  # même objet : seule la connexion change
    assert lancer(c, p, False).status_code == 409
