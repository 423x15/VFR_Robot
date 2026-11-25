"""Nouveau front servi sous /app/ : accès par PIN, assets publics, anciennes pages inchangées."""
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
    return TestClient(app, follow_redirects=False)


def _connecter(client):
    r = client.post("/api/login", json={"pin": "123456"})
    assert r.status_code == 200


def test_app_sans_session_redirige_vers_login_du_nouveau_front(client):
    r = client.get("/app/")
    assert r.status_code == 303
    assert r.headers["location"] == "/app/public/login.html"


def test_assets_publics_accessibles_sans_session(client):
    assert client.get("/app/public/login.html").status_code == 200


def test_autres_ressources_du_front_exigent_la_session(client):
    r = client.get("/app/js/main.js")
    assert r.status_code in (303, 401)


def test_app_avec_session_sert_la_coquille(client):
    _connecter(client)
    r = client.get("/app/")
    assert r.status_code == 200
    assert "<title>" in r.text


def test_anciennes_pages_inchangees(client):
    assert client.get("/login.html").status_code == 200
    r = client.get("/index.html")
    assert r.status_code == 303
    assert r.headers["location"] == "/login.html"


def test_coquille_reference_les_modules(client):
    _connecter(client)
    html = client.get("/app/").text
    assert 'type="module"' in html
    assert "js/main.js" in html
    assert "public/css/tokens.css" in html


def test_login_v2_poste_vers_api_login(client):
    html = client.get("/app/public/login.html").text
    assert "login.js" in html and "tokens.css" in html
    js = client.get("/app/public/login.js").text
    assert "/api/login" in js and "/app/" in js


def test_les_modules_du_login_sont_tous_publics():
    """Un module importé par une page publique doit être public lui aussi, sinon la page de code d'accès casse (401)."""
    import re
    front = Path(__file__).parent.parent / "front"
    public = (front / "public").resolve()
    for js in (front / "public").glob("*.js"):
        for ref in re.findall(r"""from\s+["'](\.[^"']+)["']""", js.read_text(encoding="utf-8")):
            cible = (js.parent / ref).resolve()
            assert cible.is_relative_to(public), f"{js.name} importe {ref}, hors de public/ (inaccessible sans session)"
            assert cible.exists(), f"{js.name} importe {ref}, introuvable"
