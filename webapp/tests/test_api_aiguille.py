"""API de l'aiguille : enregistrement, empreinte, et lancement sur pièce lié à l'aiguille du réglage de hauteur."""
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
from services import config
from services.aiguille import DEFAUT, empreinte
from test_api_relief import Robot, importer, lancer, projet
from test_execution_projet import CFG_CAL, FauxDoseur

FORME = asdict(DEFAUT)


@pytest.fixture
def banc(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient
    from main import app
    monkeypatch.setattr(auth, "PIN", None)
    monkeypatch.setattr(api_piece, "DOSSIER", tmp_path / "pieces")
    monkeypatch.setattr(config, "_CHEMIN_DEFAUT", tmp_path / "config.json")      # jamais la vraie config du banc
    config.write_config(copy.deepcopy(CFG_CAL))
    robot = Robot()
    for nom, valeur in (("_robot", robot), ("_doseur", FauxDoseur([])), ("_en_cours", False), ("_essai_reussi", None)):
        monkeypatch.setattr(api_trajectoire, nom, valeur, raising=False)
    api_trajectoire._fil_actif.clear()
    return TestClient(app), robot


def enregistrer(c, **k):
    return c.put("/api/config", json={"aiguille": {**FORME, **k}})


def test_lecture_avant_et_apres_enregistrement(banc):
    c, _ = banc
    assert c.get("/api/aiguille").json() == {"aiguille": FORME, "enregistree": False, "empreinte": empreinte(DEFAUT)}
    assert enregistrer(c, corps_mm=30).status_code == 200
    r = c.get("/api/aiguille").json()
    assert r["enregistree"] and r["aiguille"]["corps_mm"] == 30 and r["empreinte"] != empreinte(DEFAUT)


def test_enregistrer_une_autre_aiguille_efface_hauteur_et_essai(banc, monkeypatch):
    c, _ = banc
    assert enregistrer(c).status_code == 200
    assert c.put("/api/config", json={"z_plateau_aiguille": 60}).status_code == 200
    monkeypatch.setattr(api_trajectoire, "_essai_reussi", "ancien")
    assert enregistrer(c, longueur_mm=12).status_code == 200
    assert config.read_config()["z_plateau_aiguille"] is None and api_trajectoire._essai_reussi is None


def test_reenregistrer_la_meme_conserve_tout(banc, monkeypatch):
    c, _ = banc
    assert enregistrer(c, diametre_mm=1).status_code == 200
    assert c.put("/api/config", json={"z_plateau_aiguille": 60}).status_code == 200
    monkeypatch.setattr(api_trajectoire, "_essai_reussi", "ancien")
    assert enregistrer(c, diametre_mm=1.0).status_code == 200
    assert config.read_config()["z_plateau_aiguille"] == 60 and api_trajectoire._essai_reussi == "ancien"


@pytest.mark.parametrize("modif", [{"corps_mm": 500}, {"cone_haut_mm": 1}])
def test_cotes_hors_bornes_422_sans_ecriture(banc, modif):
    c, _ = banc
    r = enregistrer(c, **modif)
    assert r.status_code == 422 and "diameter" in r.text
    assert config.read_config()["aiguille"] is None


def avec_empreinte(p, valeur):
    return {**p, "piece": {**p["piece"], "aiguille": valeur}}


def test_lancement_refuse_sans_aiguille_enregistree(banc):
    c, robot = banc
    r = lancer(c, avec_empreinte(projet(importer(c)), empreinte(DEFAUT)), True)
    assert r.status_code == 422 and r.json()["detail"] == "Set your needle first (Bench › Needle)." and not robot.j


@pytest.mark.parametrize("valeur", [None, "autre"])
def test_lancement_refuse_si_empreinte_differente(banc, valeur):
    c, robot = banc
    assert enregistrer(c).status_code == 200
    r = lancer(c, avec_empreinte(projet(importer(c)), valeur), True)
    assert r.status_code == 422 and not robot.j
    assert r.json()["detail"] == "The needle changed since the part height was set: set the height again."


def test_lancement_sur_piece_avec_la_bonne_aiguille(banc):
    c, _ = banc
    assert enregistrer(c).status_code == 200
    assert lancer(c, avec_empreinte(projet(importer(c)), empreinte(DEFAUT)), True).status_code == 200


def test_lancement_sans_piece_inchange(banc):
    c, _ = banc
    p = projet("0" * 16)
    del p["piece"]
    p.update(z_deplacement_mm=10)
    p["elements"][0]["z_depot_mm"] = 40
    assert lancer(c, p, True).status_code == 200


def test_une_autre_aiguille_efface_le_zero_du_plateau_mais_garde_le_xy(banc):
    from services import plateau
    c, _ = banc
    assert enregistrer(c).status_code == 200
    calib = config.read_config()["calibration"]
    z = {k: 50.0 for k in ("arriere_gauche", "arriere_droit", "avant_gauche")}
    assert c.post("/api/calibration/zero", json={"z": z}).status_code == 200
    assert plateau.zero_mesure(config.read_config())
    assert enregistrer(c, diametre_mm=1.0).status_code == 200               # même aiguille : le zéro reste
    assert plateau.zero_mesure(config.read_config())
    assert enregistrer(c, longueur_mm=12).status_code == 200
    apres = config.read_config()["calibration"]
    assert not plateau.zero_mesure(config.read_config()) and apres["largeur_mm"] == calib["largeur_mm"]
