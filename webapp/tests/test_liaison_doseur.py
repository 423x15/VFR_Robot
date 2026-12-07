"""Liaison USB-série du doseur perdue (câble débranché, adaptateur réinitialisé : « WriteFile failed, accès refusé »).
Le service doit le dire clairement, le mémoriser, et ne plus afficher « connecté » à tort."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from api import auth
from api import doseur as api_doseur
from services.doseur import LiaisonDoseurPerdue, ServiceDoseur


def _coupe(_self, *a, **k):
    raise PermissionError(13, "Accès refusé.", None, 5)


def test_ecriture_en_echec_levee_en_message_clair_et_memorisee(monkeypatch):
    d = ServiceDoseur(sim=True)
    assert d.liaison_perdue is None
    monkeypatch.setattr(type(d.relay), "flash_on", _coupe)
    with pytest.raises(LiaisonDoseurPerdue) as e:
        d.doser(0.5)
    assert "Dispenser link lost" in str(e.value) and "Reconnect" in str(e.value)
    assert d.liaison_perdue is not None and d.etat_liaison()["perdue"] is True


def test_liaison_revenue_efface_la_perte(monkeypatch):
    d = ServiceDoseur(sim=True)
    with monkeypatch.context() as m:
        m.setattr(type(d.relay), "flash_on", _coupe)
        with pytest.raises(LiaisonDoseurPerdue):
            d.doser(0.5)
    d.doser(0.5)                                   # le bus répond de nouveau
    assert d.liaison_perdue is None


def test_surveillance_di2_detecte_la_perte_meme_au_repos(monkeypatch):
    d = ServiceDoseur(sim=True)
    d.demarrer_surveillance(thread=False)
    monkeypatch.setattr(type(d.relay), "entrees", _coupe)
    d.surveillance.pas()
    assert d.liaison_perdue is not None


def test_api_etat_signale_la_liaison_perdue(monkeypatch):
    from fastapi.testclient import TestClient
    from main import app
    monkeypatch.setattr(auth, "PIN", None)
    client = TestClient(app)
    api_doseur._doseur = None
    try:
        assert client.post("/doseur/connecter", json={"sim": True}).status_code == 200
        d = api_doseur._doseur
        monkeypatch.setattr(type(d.relay), "flash_on", _coupe)
        with pytest.raises(LiaisonDoseurPerdue):
            d.doser(0.5)
        etat = client.get("/api/etat").json()["doseur"]
        assert etat["connecte"] is False and "Dispenser link lost" in etat["liaison_perdue"]
    finally:
        if api_doseur._doseur is not None:
            api_doseur._doseur.fermer()
        api_doseur._doseur = None
