"""GET /api/etat : état global lu sur le serveur, toujours 200, jamais de commande qui bouge le robot."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from api import auth
from api import doseur as api_doseur
from api import robot as api_robot


@pytest.fixture
def client(monkeypatch):
    from fastapi.testclient import TestClient
    from main import app
    monkeypatch.setattr(auth, "PIN", None)
    api_robot._service = None
    api_doseur._doseur = None
    yield TestClient(app)
    if api_robot._service is not None:
        api_robot._service.close()
    api_robot._service = None
    if api_doseur._doseur is not None:
        api_doseur._doseur.fermer()
    api_doseur._doseur = None


def test_etat_rien_connecte(client):
    r = client.get("/api/etat")
    assert r.status_code == 200
    d = r.json()
    assert d["robot"]["connecte"] is False
    assert d["robot"]["position"] is None
    assert d["doseur"]["connecte"] is False
    assert d["cordon_en_cours"] is False


def test_etat_robot_et_doseur_simules(client):
    assert client.post("/robot/connecter", json={"sim": True}).status_code == 200
    assert client.post("/doseur/connecter", json={"sim": True}).status_code == 200
    d = client.get("/api/etat").json()
    assert d["robot"]["connecte"] is True
    assert d["robot"]["arme"] is True          # le robot simulé est armé d'office (services/robot.py)
    assert set(d["robot"]["position"]) == {"x_mm", "y_mm", "z_mm"}
    assert d["doseur"]["connecte"] is True
    assert d["doseur"]["defaut"] is False


def test_etat_robot_desarme_puis_arme(client):
    client.post("/robot/connecter", json={"sim": True})
    client.post("/robot/desarmer")
    assert client.get("/api/etat").json()["robot"]["arme"] is False
    client.post("/robot/armer")
    assert client.get("/api/etat").json()["robot"]["arme"] is True


def test_etat_ne_leve_pas_si_le_robot_repond_mal(client):
    client.post("/robot/connecter", json={"sim": True})

    def casse():
        raise RuntimeError("liaison perdue")
    api_robot._service.position = casse
    r = client.get("/api/etat")
    assert r.status_code == 200
    assert r.json()["robot"]["position"] is None


def test_etat_expose_pin_actif(client, monkeypatch):
    assert client.get("/api/etat").json()["pin_actif"] is False
    monkeypatch.setattr(auth, "PIN", "123456")
    c = client.__class__(client.app)
    c.post("/api/login", json={"pin": "123456"})
    assert c.get("/api/etat").json()["pin_actif"] is True


def test_version_api_annoncee():
    from api.etat import VERSION_API, etat
    assert etat()["version_api"] == VERSION_API == 2
