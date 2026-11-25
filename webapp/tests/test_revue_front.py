"""Corrections de la revue finale du nouveau front (chaque test a d'abord échoué)."""
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from api import auth
from api import doseur as api_doseur
from api import robot as api_robot


@pytest.fixture
def client(tmp_path, monkeypatch):
    """Client sur une config isolée, sans PIN, robot/doseur non connectés."""
    from fastapi.testclient import TestClient
    import services.config as sc
    from main import app
    monkeypatch.setattr(sc, "_CHEMIN_DEFAUT", tmp_path / "config.json")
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


def _ecrire_config(tmp_path, **cles):
    from services.config import write_config
    write_config(cles, tmp_path / "config.json")


# ---- 4. la validation de config ne doit pas bloquer les anciennes pages
def test_put_vitesse_avec_z_depot_zero_en_config(client, tmp_path):
    _ecrire_config(tmp_path, z_depot_mm=0.0)
    assert client.put("/api/config", json={"inverser_y": True}).status_code == 200


def test_put_vitesse_avec_limites_deja_incoherentes(client, tmp_path):
    _ecrire_config(tmp_path, limites={"x_min": 10, "x_max": 5, "y_min": 0, "y_max": 400})
    assert client.put("/api/config", json={"vitesse_avance_mm_s": 20}).status_code == 200


def test_put_avec_z_deplacement_null_en_config_pas_de_500(client, tmp_path):
    _ecrire_config(tmp_path, z_deplacement_mm=None)
    assert client.put("/api/config", json={"vitesse_avance_mm_s": 20}).status_code == 200


def test_enregistrer_z_depot_zero_sans_deplacement_configure(client):
    """Ancienne calibration : Z lu juste après R0 = 0 ; le déplacement par défaut (0) ne doit pas bloquer."""
    assert client.put("/api/config", json={"z_depot_mm": 0.0}).status_code == 200


def test_abaisser_z_depot_sous_le_deplacement_configure_refuse(client):
    assert client.put("/api/config", json={"z_depot_mm": 56.6, "z_deplacement_mm": 46.6}).status_code == 200
    r = client.put("/api/config", json={"z_depot_mm": 30.0})
    assert r.status_code == 422 and "plus petit" in r.text


# ---- 7. contournement du PIN par « .. »
def test_est_public_refuse_les_segments_point_point():
    assert auth.est_public("/app/public/login.html") is True
    for chemin in ("/app/public/../js/main.js", "/app/public/./x.js", "/app/public//login.html"):
        assert auth.est_public(chemin) is False, chemin


def test_chemin_encode_avec_pin_actif_ne_donne_pas_le_code_du_front(client, monkeypatch):
    monkeypatch.setattr(auth, "PIN", "123456")
    monkeypatch.setattr(auth, "SESSIONS", set())
    r = client.get("/app/public/%2e%2e/js/main.js", follow_redirects=False)
    assert r.status_code != 200


# ---- 5 et 2. /api/etat ne lit pas le bus RS485 et ne bloque jamais
def test_etat_ne_lit_pas_le_module_ao(client):
    client.post("/doseur/connecter", json={"sim": True})
    appels = []
    api_doseur._doseur.ao.lire = lambda *a, **k: appels.append(a) or 0.0
    client.get("/api/etat")
    assert appels == []


def test_etat_debit_v_est_la_derniere_consigne_ecrite(client):
    client.post("/doseur/connecter", json={"sim": True})
    client.post("/doseur/debit", json={"tension_v": 3.0})
    assert client.get("/api/etat").json()["doseur"]["debit_v"] == 3.0


def test_etat_ne_bloque_pas_si_le_robot_ne_repond_pas(client):
    client.post("/robot/connecter", json={"sim": True})

    def lent():
        time.sleep(1.0)
        return {"x_mm": 1.0, "y_mm": 2.0, "z_mm": 3.0}
    api_robot._service.position = lent
    t0 = time.monotonic()
    r1 = client.get("/api/etat")
    r2 = client.get("/api/etat")
    assert time.monotonic() - t0 < 0.8
    assert r1.status_code == r2.status_code == 200


# ---- 6. la simulation doit se voir
def test_etat_signale_la_simulation(client):
    client.post("/robot/connecter", json={"sim": True})
    client.post("/doseur/connecter", json={"sim": True})
    d = client.get("/api/etat").json()
    assert d["robot"]["simule"] is True
    assert d["doseur"]["simule"] is True


# ---- 1. ARRÊT toujours visible : la barre se compacte, le bouton ne rétrécit jamais
def test_arret_ne_retrecit_pas_et_la_barre_se_compacte():
    import re
    css = (Path(__file__).parent.parent / "front" / "public" / "css" / "shell.css").read_text(encoding="utf-8")
    assert re.search(r"\.arret[^{}]*\{[^}]*flex-shrink:\s*0", css), "le bouton ARRÊT doit avoir flex-shrink: 0"
    assert "grid-template-columns: minmax(0, 1fr)" in css, "la colonne du body doit être limitée à la fenêtre (sinon la barre déborde)"
    assert "@media (max-width" in css, "la barre du haut doit se compacter sur les écrans étroits"
