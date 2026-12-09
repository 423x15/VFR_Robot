"""Dernière recette modifiée : ce que suit la vue Live."""
import os

import pytest

from fastapi import FastAPI
from fastapi.testclient import TestClient

from api import recettes as api_recettes
from services import recettes

CORPS = {"nom": "Square", "materiau": "", "elements": [],
         "reglages": {"vitesse_mm_s": 10, "debit_v": 4, "duree_point_s": 0.5, "hauteur_mm": 1, "hauteur_deplacement_mm": 10}}


def _dater(dossier, id_, t):
    os.utime(dossier / f"{id_}.json", (t, t))


def test_aucune_recette(tmp_path):
    assert recettes.derniere(tmp_path) is None
    assert recettes.derniere(tmp_path / "absent") is None


def test_renvoie_la_plus_recemment_ecrite(tmp_path):
    a = recettes.creer({**CORPS, "nom": "A"}, tmp_path)
    b = recettes.creer({**CORPS, "nom": "B"}, tmp_path)
    _dater(tmp_path, a["id"], 2000)
    _dater(tmp_path, b["id"], 1000)
    assert recettes.derniere(tmp_path)["id"] == a["id"]


def test_un_fichier_abime_est_ignore(tmp_path):
    a = recettes.creer(CORPS, tmp_path)
    _dater(tmp_path, a["id"], 1000)
    (tmp_path / "casse.json").write_text("{", encoding="utf-8")
    assert recettes.derniere(tmp_path)["id"] == a["id"]


def test_route(tmp_path, monkeypatch):
    monkeypatch.setattr(recettes, "DOSSIER", tmp_path)
    app = FastAPI()
    app.include_router(api_recettes.router, prefix="/api")
    client = TestClient(app)
    reponse = client.get("/api/recettes/derniere")
    assert reponse.status_code == 200 and reponse.json() is None
    a = recettes.creer(CORPS)
    assert client.get("/api/recettes/derniere").json()["id"] == a["id"]


def test_le_sondage_est_absent_du_journal_d_acces():
    import logging

    import main

    def ligne(chemin):
        return logging.LogRecord("uvicorn.access", logging.INFO, "", 0, f'"GET {chemin} HTTP/1.1" 200', None, None)

    filtre = main._SansSondage()
    assert not filtre.filter(ligne("/api/recettes/derniere"))
    assert not filtre.filter(ligne("/api/etat"))
    assert filtre.filter(ligne("/api/recettes"))


@pytest.mark.parametrize("abime", ['{"elements": [], "version": 1e999}', '{"elements": [], "x": NaN}',
                                   '{"elements": [], "nom": "\\ud800"}', '{"elements": ' + "[" * 100000])
def test_un_fichier_recent_impossible_a_envoyer_est_saute(tmp_path, abime):
    a = recettes.creer(CORPS, tmp_path)
    _dater(tmp_path, a["id"], 1000)
    (tmp_path / "casse.json").write_text(abime, encoding="utf-8")
    assert recettes.derniere(tmp_path)["id"] == a["id"]


def test_marquer_teste_ne_change_pas_la_derniere_recette(tmp_path):
    a = recettes.creer({**CORPS, "nom": "A"}, tmp_path)
    b = recettes.creer({**CORPS, "nom": "B"}, tmp_path)
    _dater(tmp_path, a["id"], 1000)
    _dater(tmp_path, b["id"], 2000)
    assert recettes.marquer_teste(a["id"], 1, tmp_path)
    assert recettes.derniere(tmp_path)["id"] == b["id"]


def test_infos_d_installation_pour_le_texte_a_copier():
    app = FastAPI()
    app.include_router(api_recettes.router, prefix="/api")
    infos = TestClient(app).get("/api/recettes/installation-claude").json()
    assert os.path.isfile(os.path.join(infos["dossier"], "webapp", "serveur_mcp", "__main__.py"))
    assert infos["windows"] is (os.name == "nt")
