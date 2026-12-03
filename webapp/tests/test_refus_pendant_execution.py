"""Pendant une exécution, rien ne doit remplacer une liaison ni piloter le doseur à côté du tracé."""
import pytest
from fastapi.testclient import TestClient

import main
from api import doseur as api_doseur
from api import robot as api_robot
from api import trajectoire
from services.manuel import ServiceManuel

ROUTES_REFUSEES = [
    ("/robot/connecter", {"sim": True}),
    ("/doseur/connecter", {"sim": True}),
    ("/doseur/doser", {"duree_s": 1}),
    ("/doseur/retraire", {"duree_s": 0.1}),
    ("/doseur/debit", {"tension_v": 5}),
    ("/doseur/cycle", {"duree_dosage_s": 0.2, "duree_retrait_s": 0.1}),
]


@pytest.fixture
def client():
    c = TestClient(main.app, raise_server_exceptions=False)
    assert c.post("/robot/connecter", json={"sim": True}).status_code == 200
    assert c.post("/doseur/connecter", json={"sim": True}).status_code == 200
    yield c
    trajectoire._fil_actif.clear()
    api_doseur._doseur.fermer()


@pytest.fixture
def execution_en_cours(client):
    # `_fil_actif` reste levé tant que le fil d'exécution vit, y compris quelques secondes après ARRÊT
    trajectoire._fil_actif.set()
    return client


@pytest.mark.parametrize("route, corps", ROUTES_REFUSEES)
def test_route_refusee_pendant_une_execution(execution_en_cours, route, corps):
    assert execution_en_cours.post(route, json=corps).status_code == 409


def test_les_liaisons_ne_sont_pas_remplacees(execution_en_cours):
    robot, doseur = api_robot._service, api_doseur._doseur
    execution_en_cours.post("/robot/connecter", json={"sim": True})
    execution_en_cours.post("/doseur/connecter", json={"sim": True})
    assert api_robot._service is robot
    assert api_doseur._doseur is doseur


@pytest.mark.parametrize("route", ["/api/stop", "/doseur/arret", "/robot/arret"])
def test_les_arrets_restent_toujours_permis(execution_en_cours, route):
    assert execution_en_cours.post(route).status_code == 200


def test_dosage_manuel_trop_long_refuse(client):
    assert client.post("/doseur/doser", json={"duree_s": 600}).status_code == 422


@pytest.mark.parametrize("commande", [lambda m: m.doseur_maintenu(5.0), lambda m: m.retrait()],
                         ids=["doseur_maintenu", "retrait"])
def test_doseur_manuel_refuse_pendant_une_execution(execution_en_cours, commande):
    """Le WebSocket manuel est une autre porte vers le doseur : même règle que les routes HTTP."""
    manuel = ServiceManuel(api_robot._service, api_doseur._doseur)
    with pytest.raises(RuntimeError, match="path is running"):
        commande(manuel)
    assert not api_doseur._doseur.relay.relais()[0]


def test_ancienne_route_de_trace_supprimee(client):
    """Elle lançait un tracé sans vérifier que le robot était prêt : seul /api/execution reste."""
    assert client.post("/api/trajectoire", json={"points": [[10, 10], [60, 10]]}).status_code in (404, 405)
