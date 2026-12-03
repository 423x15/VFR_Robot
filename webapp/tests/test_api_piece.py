"""Routes d'import d'une pièce STL et contrôles de hauteur de l'API."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))
sys.path.insert(0, str(Path(__file__).parent))

from pieces_test import boitier_gorge
from api import auth
from api import piece as api_piece
from api import trajectoire as api_trajectoire
from services import stl


@pytest.fixture
def client(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient
    from main import app
    monkeypatch.setattr(auth, "PIN", "123456")
    monkeypatch.setattr(auth, "SESSIONS", set())
    monkeypatch.setattr(auth, "ECHECS", {})
    monkeypatch.setattr(api_piece, "DOSSIER", tmp_path / "pieces")
    monkeypatch.setattr(api_trajectoire, "_en_cours", False)
    c = TestClient(app)
    assert c.post("/api/login", json={"pin": "123456"}).status_code == 200
    return c


def _importer(client, donnees=None):
    return client.post("/api/piece?nom=box.stl", content=donnees if donnees is not None else boitier_gorge())


def test_import_puis_trajectoire(client):
    r = _importer(client)
    assert r.status_code == 200
    p = r.json()
    assert p["nom"] == "box.stl" and p["dimensions"] == [80.0, 50.0, 20.0] and p["sommets"] and p["triangles"]
    assert (api_piece.DOSSIER / f"{p['id']}.stl").exists()
    fond = next(f for f in p["faces"] if f["z"] == 18.0)
    t = client.post(f"/api/piece/{p['id']}/trajectoire", json={"face": fond["id"], "operation": "centerline"})
    assert t.status_code == 200 and t.json()["longueur_mm"] == pytest.approx(208.27, abs=0.2)
    ile = next(f for f in p["faces"] if f["nature"] == "solid")
    c = client.post(f"/api/piece/{p['id']}/trajectoire", json={"face": ile["id"], "operation": "outline", "retrait_mm": 2})
    assert c.status_code == 200


def test_refus(client, monkeypatch):
    assert _importer(client, b"pas un stl").status_code == 422
    assert not list(api_piece.DOSSIER.glob("*.stl"))                       # un fichier refusé n'est pas gardé
    assert client.post("/api/piece/0123456789abcdef/trajectoire", json={"face": 0, "operation": "outline"}).status_code == 404
    assert client.post("/api/piece/..%2F..%2Fx/trajectoire", json={"face": 0, "operation": "outline"}).status_code in (404, 422)
    assert client.post("/api/piece/ZZZ/trajectoire", json={"face": 0, "operation": "outline"}).status_code == 422
    monkeypatch.setattr(stl, "TAILLE_MAX", 100)
    assert _importer(client).status_code == 413


def test_refus_pendant_une_execution(client, monkeypatch):
    monkeypatch.setattr(api_trajectoire, "_en_cours", True)               # le calcul ne doit pas gêner un tracé
    assert _importer(client).status_code == 409


def test_session_et_origine_exigees(client):
    from fastapi.testclient import TestClient
    from main import app
    assert TestClient(app).post("/api/piece?nom=a.stl", content=b"x").status_code == 401
    assert client.post("/api/piece?nom=a.stl", content=b"x", headers={"origin": "http://ailleurs"}).status_code == 403


class _Robot:
    appels = []

    def verifier_pret_a_tracer(self): pass
    def aller_au_dessus(self, *a): self.appels.append(a)


def test_aller_a_refuse_un_deplacement_qui_ne_franchit_pas(client, monkeypatch):
    from services import config
    from test_execution_projet import CFG_CAL
    monkeypatch.setattr(config, "read_config", lambda *a, **k: CFG_CAL)
    monkeypatch.setattr(api_trajectoire, "_robot", _Robot())
    _Robot.appels.clear()
    r = client.post("/api/aller-a", json={"u": 10, "v": 10, "z_deplacement_mm": 40, "hauteur_piece_mm": 20})
    assert r.status_code == 422 and "does not clear" in r.json()["detail"] and not _Robot.appels
    assert client.post("/api/aller-a", json={"u": 10, "v": 10, "z_deplacement_mm": 30, "hauteur_piece_mm": 20}).status_code == 200
    assert len(_Robot.appels) == 1


@pytest.mark.parametrize("champs", [{"hauteur_piece_mm": 20}, {"profondeur_face_mm": 2},
                                    {"hauteur_piece_mm": 2, "profondeur_face_mm": 3},
                                    {"hauteur_piece_mm": 0, "profondeur_face_mm": 0}])
def test_champs_de_piece_incoherents_refuses(champs):
    from pydantic import ValidationError
    with pytest.raises(ValidationError):
        api_trajectoire.ElementCordon(type="cordon", points=[(0, 0), (1, 1)], tensions=[1, 1], vitesse_mm_s=10,
                                      z_depot_mm=30, **champs)
