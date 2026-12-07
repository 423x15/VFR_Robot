"""Pièce posée sur une autre face : rotation de la face choisie vers le plateau."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))
sys.path.insert(0, str(Path(__file__).parent))

from pieces_test import plaque_l, plan_incline
from services import stl


def test_orienter_pose_la_face_choisie_sur_le_plateau():
    triangles = stl.lire_stl(plan_incline(30))        # pièce convexe : chaque face peut reposer sur le plateau
    for k in range(0, len(triangles), 3):
        n = stl.normale(triangles[k])
        tournes = stl.orienter(triangles, n)
        assert stl.normale(tournes[k]) == pytest.approx((0, 0, -1), abs=1e-6)
        assert min(p[2] for t in tournes for p in t) == pytest.approx(0, abs=1e-9)
        assert max(p[2] for p in tournes[k]) == pytest.approx(0, abs=1e-6)      # la face est SUR le plateau


def test_ecrire_puis_relire():
    triangles = stl.lire_stl(plaque_l())
    relus = stl.lire_stl(stl.ecrire_stl(triangles))
    assert len(relus) == len(triangles)
    assert relus[5][1] == pytest.approx(triangles[5][1], abs=1e-4)


def test_route_orienter(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from api import auth, piece as api_piece
    from main import app
    monkeypatch.setattr(auth, "PIN", None)
    monkeypatch.setattr(api_piece, "DOSSIER", tmp_path)
    c = TestClient(app)
    i = c.post("/api/piece?nom=l.stl", content=plaque_l()).json()
    r = c.post(f"/api/piece/{i['id']}/orienter", json={"triangle": 0, "nom": "l.stl"})
    assert r.status_code == 200, r.text
    assert r.json()["id"] != i["id"] and (tmp_path / f"{i['id']}.stl").exists()
    assert c.post(f"/api/piece/{i['id']}/orienter", json={"triangle": 99999}).status_code == 422


def test_face_creuse_acceptee_mais_signalee(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from api import auth, piece as api_piece
    from main import app
    monkeypatch.setattr(auth, "PIN", None)
    monkeypatch.setattr(api_piece, "DOSSIER", tmp_path)
    c = TestClient(app)
    i = c.post("/api/piece?nom=l.stl", content=plaque_l()).json()["id"]
    triangles = stl.lire_stl(plaque_l())
    creuse = next(k for k in range(len(triangles)) if max(p[2] for p in stl.orienter(triangles, stl.normale(triangles[k]))[k]) > 0.5)
    r = c.post(f"/api/piece/{i}/orienter", json={"triangle": creuse})
    assert r.status_code == 200 and r.json()["face_au_contact"] is False
    assert c.post(f"/api/piece/{i}/orienter", json={"triangle": 0}).json()["face_au_contact"] is True


def test_face_plane_regroupe_un_meplat():
    triangles = stl.lire_stl(plaque_l())
    n, face = stl.face_plane(triangles, 0)
    assert len(face) >= 2 and all(stl.normale(triangles[k]) == pytest.approx(n, abs=1e-6) for k in face)
