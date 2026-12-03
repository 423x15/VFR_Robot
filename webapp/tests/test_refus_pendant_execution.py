"""Pendant une exécution, rien ne doit remplacer une liaison ni piloter le doseur à côté du tracé."""
import threading

import pytest
from fastapi.testclient import TestClient

import main
from api import doseur as api_doseur
from api import manuel as api_manuel
from api import robot as api_robot
from api import trajectoire
from services import config as services_config
from services import trajectoire as services_trajectoire
from services.calibration import calculer_calibration
from services.manuel import ServiceManuel

ROUTES_REFUSEES = [
    ("/robot/connecter", {"sim": True}),
    ("/doseur/connecter", {"sim": True}),
    ("/doseur/doser", {"duree_s": 1}),
    ("/doseur/retraire", {"duree_s": 0.1}),
    ("/doseur/debit", {"tension_v": 5}),
    ("/doseur/cycle", {"duree_dosage_s": 0.2, "duree_retrait_s": 0.1}),
]


PROJET = {"z_deplacement_mm": 0.0, "elements": [
    {"type": "cordon", "points": [[10, 10], [30, 10]], "tensions": [5, 5], "vitesse_mm_s": 20, "z_depot_mm": 5}]}


@pytest.fixture
def banc_calibre(monkeypatch):
    """Configuration de test : jamais le vrai config.json du banc."""
    cfg = {**services_config._DEFAUTS, "calibration": calculer_calibration(
        {"arriere_gauche": (10, 20), "arriere_droit": (210, 20), "avant_gauche": (10, 220)})}
    monkeypatch.setattr(services_config, "read_config", lambda *a: dict(cfg))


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


# ------------------------------------------------------------------ vérifier puis agir : un seul verrou

def _en_fil(fn):
    resultat = []
    fil = threading.Thread(target=lambda: resultat.append(fn()), daemon=True)
    fil.start()
    return fil, resultat


def test_un_lancement_attend_la_fin_d_une_reconnexion(client, banc_calibre):
    ancien = api_doseur._doseur
    entre, continuer = threading.Event(), threading.Event()
    fermer = ancien.fermer

    def fermer_lentement():
        entre.set()                      # la route a déjà vérifié qu'aucun tracé ne tourne
        continuer.wait(5.0)
        fermer()

    ancien.fermer = fermer_lentement
    reconnexion, _ = _en_fil(lambda: client.post("/doseur/connecter", json={"sim": True}))
    assert entre.wait(2.0)
    lancement, reponse = _en_fil(lambda: client.post("/api/execution", json=PROJET))
    lancement.join(0.7)
    attendait = lancement.is_alive()
    continuer.set()
    reconnexion.join(5.0)
    lancement.join(10.0)
    assert attendait, "le tracé a démarré pendant qu'on remplaçait le doseur"
    assert reponse[0].status_code == 200
    assert trajectoire._doseur is api_doseur._doseur is not ancien


@pytest.mark.parametrize("porte", ["http", "websocket"])
def test_un_dosage_manuel_attend_la_fin_d_un_lancement(client, porte):
    def doser():
        if porte == "http":
            return client.post("/doseur/doser", json={"duree_s": 0.5})
        return api_manuel._executer(ServiceManuel(api_robot._service, api_doseur._doseur),
                                    {"type": "doseur", "tension_v": 5.0})

    with trajectoire.verrou_lancement():
        fil, _ = _en_fil(doser)
        fil.join(0.5)
        attendait = fil.is_alive()
    fil.join(5.0)
    assert attendait


def test_pas_de_lancement_pendant_un_dosage_manuel(client, banc_calibre):
    assert client.post("/doseur/doser", json={"duree_s": 5}).status_code == 200
    r = client.post("/api/execution", json=PROJET)
    assert r.status_code == 409 and "dispens" in r.json()["detail"].lower()


def test_pas_de_reconnexion_robot_pendant_une_action(client):
    fini = threading.Event()
    ancien = api_robot._service
    ancien._lancer_fond("init", None, lambda: fini.wait(5.0))
    try:
        assert client.post("/robot/connecter", json={"sim": True}).status_code == 409
        assert api_robot._service is ancien
    finally:
        fini.set()


def test_un_stop_pendant_la_preparation_annule_le_lancement(client, banc_calibre, monkeypatch):
    """STOP arrive pendant les vérifications (longues sur une pièce 3D) : rien ne doit démarrer ensuite."""
    verifier = services_trajectoire.valider_projet

    def stop_pendant_la_verification(*args):
        assert client.post("/api/stop").status_code == 200
        return verifier(*args)

    monkeypatch.setattr(services_trajectoire, "valider_projet", stop_pendant_la_verification)
    r = client.post("/api/execution", json=PROJET)
    assert r.status_code == 409 and "STOP" in r.json()["detail"]
    assert not trajectoire.execution_active()
