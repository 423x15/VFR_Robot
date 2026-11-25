"""Code PIN d'accès à la webapp : session par cookie, anti force brute, WebSocket protégée."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from api import auth


@pytest.fixture
def client(monkeypatch):
    from fastapi.testclient import TestClient
    from main import app
    monkeypatch.setattr(auth, "PIN", "123456")
    monkeypatch.setattr(auth, "SESSIONS", set())
    monkeypatch.setattr(auth, "ECHECS", {})
    return TestClient(app)


def test_choisir_pin():
    assert auth.choisir_pin("aucun") is None
    assert auth.choisir_pin("4821") == "4821"
    p = auth.choisir_pin(None)
    assert p.isdigit() and len(p) == 6
    assert auth.choisir_pin("") != auth.choisir_pin("")         # vide = généré, aléatoire
    for mauvais in ("12", "abcd", "1234567890123"):
        with pytest.raises(ValueError):
            auth.choisir_pin(mauvais)


def test_sans_session_pages_redirigees_et_api_401(client):
    r = client.get("/manuel.html", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/login.html"
    assert client.get("/", follow_redirects=False).status_code == 303
    assert client.get("/api/config").status_code == 401
    assert client.post("/robot/armer").status_code == 401
    assert client.get("/login.html").status_code == 200
    assert client.get("/style.css").status_code == 200


def test_mauvais_pin_401_bon_pin_ouvre_la_session(client):
    assert client.post("/api/login", json={"pin": "000000"}).status_code == 401
    assert client.get("/api/config").status_code == 401
    r = client.post("/api/login", json={"pin": "123456"})
    assert r.status_code == 200
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie
    assert client.get("/api/config").status_code == 200
    assert client.get("/manuel.html").status_code == 200


def test_cookie_falsifie_refuse(client):
    client.cookies.set(auth.COOKIE, "pas-un-vrai-jeton")
    assert client.get("/api/config").status_code == 401


def test_cinq_echecs_bloquent_meme_le_bon_pin(client):
    for _ in range(5):
        assert client.post("/api/login", json={"pin": "999999"}).status_code == 401
    assert client.post("/api/login", json={"pin": "123456"}).status_code == 429


def test_deconnexion_invalide_la_session(client):
    client.post("/api/login", json={"pin": "123456"})
    assert client.get("/api/config").status_code == 200
    client.post("/api/logout")
    assert client.get("/api/config").status_code == 401


def test_websocket_exige_la_session(client):
    from starlette.websockets import WebSocketDisconnect
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws/manuel"):
            pass
    client.post("/api/login", json={"pin": "123456"})
    with client.websocket_connect("/ws/manuel") as ws:
        assert ws.receive_json()["type"] == "erreur"            # ouverte ; ici : robot non connecté


def test_origine_etrangere_toujours_refusee_meme_avec_session(client):
    client.post("/api/login", json={"pin": "123456"})
    assert client.post("/robot/armer", headers={"origin": "http://evil.example"}).status_code == 403
