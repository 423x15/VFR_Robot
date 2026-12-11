"""Recettes (plan 5) : stockage, API, statut « testé en réel » automatique."""
import math
import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))

from services import recettes as R

REGLAGES = {"vitesse_mm_s": 50, "z_depot_mm": 56, "z_deplacement_mm": 40, "debit_v": 3, "duree_point_s": 0.3}
POINT = {"id": "e1", "type": "point", "x": 10, "y": 10}
CORDON = {"id": "e2", "type": "cordon", "forme": "ligne", "chemin": [[0, 0], [100, 0]], "params": {}}


def corps(nom="Démo", elements=None, **extra):
    return {"nom": nom, "materiau": "Silicone A", "reglages": dict(REGLAGES),
            "elements": [POINT, CORDON] if elements is None else elements, **extra}


@pytest.fixture
def dossier(tmp_path):
    return tmp_path


# ------------------------------------------------------------------ service

def test_creer_lire_roundtrip(dossier):
    r = R.creer(corps(), dossier)
    assert re.fullmatch(r"[a-z0-9-]+", r["id"])
    assert r["version"] == 1 and r["teste_reel"] is False
    assert R.lire(r["id"], dossier)["nom"] == "Démo"


def test_enregistrer_incremente_version_et_efface_teste(dossier):
    r = R.creer(corps(), dossier)
    assert R.marquer_teste(r["id"], 1, dossier) is True
    assert R.lister(dossier)[0]["statut"] == "teste_reel"
    r2 = R.enregistrer(r["id"], corps(nom="Démo 2"), dossier)
    assert r2["version"] == 2
    assert R.lister(dossier)[0]["statut"] == "simulation"


def test_marquer_teste_refuse_si_version_changee(dossier):
    r = R.creer(corps(), dossier)
    R.enregistrer(r["id"], corps(), dossier)
    assert R.marquer_teste(r["id"], 1, dossier) is False
    assert R.lister(dossier)[0]["statut"] == "simulation"


def test_marquer_teste_recette_absente(dossier):
    assert R.marquer_teste("inconnue", 1, dossier) is False


def test_lister_ignore_fichier_corrompu(dossier):
    R.creer(corps(), dossier)
    (dossier / "x.json").write_text("{", encoding="utf-8")
    assert len(R.lister(dossier)) == 1


def test_lister_trie_par_modifie_decroissant(dossier):
    a = R.creer(corps(nom="A"), dossier)
    b = R.creer(corps(nom="B"), dossier)
    R.enregistrer(a["id"], corps(nom="A"), dossier)
    assert [x["nom"] for x in R.lister(dossier)] == ["A", "B"]
    assert b["id"] != a["id"]


def test_categorie(dossier):
    R.creer(corps(nom="P", elements=[POINT]), dossier)
    R.creer(corps(nom="C"), dossier)
    cat = {x["nom"]: x["categorie"] for x in R.lister(dossier)}
    assert cat == {"P": "potting", "C": "cordons"}


def test_duree_calculee(dossier):
    R.creer(corps(), dossier)
    assert R.lister(dossier)[0]["duree_s"] == pytest.approx(0.3 + 100 / 50)


@pytest.mark.parametrize("mauvais", [
    corps(nom=""), corps(nom="x" * 81), corps(elements=[POINT] * 501), corps(elements="non"),
    corps(elements=[{"type": "inconnu"}]), corps(elements=[{"type": "point", "x": math.nan, "y": 0}]),
    {**corps(), "reglages": {**REGLAGES, "vitesse_mm_s": "vite"}}, {"nom": "x"},
])
def test_validation(dossier, mauvais):
    with pytest.raises(R.ErreurRecette):
        R.creer(mauvais, dossier)


@pytest.mark.parametrize("mauvais", ["../x", "a/b", "", "A" * 200, "a.b"])
def test_id_hostile(dossier, mauvais):
    with pytest.raises(R.RecetteIntrouvable):
        R.lire(mauvais, dossier)


def test_supprimer(dossier):
    r = R.creer(corps(), dossier)
    R.supprimer(r["id"], dossier)
    with pytest.raises(R.RecetteIntrouvable):
        R.lire(r["id"], dossier)


def test_ecriture_atomique(dossier):
    R.creer(corps(), dossier)
    assert not list(dossier.glob("*.tmp"))


# ------------------------------------------------------------------ API

@pytest.fixture
def client(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    import main
    monkeypatch.setattr(R, "DOSSIER", tmp_path)
    return TestClient(main.app)


def test_api_cycle_complet(client):
    r = client.post("/api/recettes", json=corps())
    assert r.status_code == 201
    id_ = r.json()["id"]
    assert [x["id"] for x in client.get("/api/recettes").json()] == [id_]
    assert client.get(f"/api/recettes/{id_}").json()["nom"] == "Démo"
    assert client.put(f"/api/recettes/{id_}", json=corps(nom="V2")).json()["version"] == 2
    ex = client.get(f"/api/recettes/{id_}/export")
    assert f'{id_}.json' in ex.headers["content-disposition"] and ex.json()["nom"] == "V2"
    assert client.delete(f"/api/recettes/{id_}").json() == {"ok": True}
    assert client.get(f"/api/recettes/{id_}").status_code == 404


def test_api_422_nom_vide(client):
    assert client.post("/api/recettes", json=corps(nom="")).status_code == 422


def test_api_404_id_hostile(client):
    assert client.get("/api/recettes/..%2Fx").status_code == 404
    assert client.get("/api/recettes/a.b").status_code == 404
    assert client.delete("/api/recettes/a.b").status_code == 404


def test_api_ecriture_refusee_autre_origine(client):
    r = client.post("/api/recettes", json=corps(), headers={"Origin": "http://evil.example"})
    assert r.status_code == 403


# ------------------------------------------------------------------ statut « testé en réel » automatique

from tests.test_execution_projet import route, corps as corps_exec, FauxRobot, FauxRobotArme  # noqa: E402,F401


@pytest.fixture
def rec(route, tmp_path, monkeypatch):
    monkeypatch.setattr(R, "DOSSIER", tmp_path)
    return R.creer(corps(), tmp_path), route


def _statut(id_):
    return next(x["statut"] for x in R.lister() if x["id"] == id_)


def test_marque_teste_apres_lancer_reel_reussi(rec):
    r, (client, mod, j, evts) = rec
    assert client.post("/api/execution", json=corps_exec(recette_id=r["id"], recette_version=r["version"])).status_code == 200
    assert evts[-1]["type"] == "fin" and _statut(r["id"]) == "teste_reel"


def test_pas_de_marquage_si_robot_simule(rec):
    r, (client, mod, j, evts) = rec
    mod._robot.simule = True
    client.post("/api/execution", json=corps_exec(recette_id=r["id"], recette_version=r["version"]))
    assert _statut(r["id"]) == "simulation"


def test_pas_de_marquage_essai_a_blanc(rec):
    r, (client, mod, j, evts) = rec
    client.post("/api/execution", json=corps_exec(recette_id=r["id"], recette_version=1, sans_dosage=True))
    assert evts[-1]["type"] == "fin" and _statut(r["id"]) == "simulation"


def test_pas_de_marquage_apres_arret(rec):
    r, (client, mod, j, evts) = rec
    mod._robot = FauxRobotArme(j, arreter_pendant=True)
    client.post("/api/execution", json=corps_exec(recette_id=r["id"], recette_version=r["version"]))
    assert _statut(r["id"]) == "simulation"


def test_pas_de_marquage_si_erreur(rec):
    r, (client, mod, j, evts) = rec
    mod._robot = FauxRobotArme(j, arreter_pendant=RuntimeError("liaison perdue"))
    client.post("/api/execution", json=corps_exec(recette_id=r["id"], recette_version=r["version"]))
    assert evts[-1]["type"] == "erreur" and _statut(r["id"]) == "simulation"


def test_pas_de_marquage_si_recette_enregistree_pendant(rec):
    r, (client, mod, j, evts) = rec

    class RobotQuiEnregistre(FauxRobotArme):
        def executer_chemin(self, *a, **kw):
            R.enregistrer(r["id"], corps(nom="Retouchée"))
            return super().executer_chemin(*a, **kw)

    mod._robot = RobotQuiEnregistre(j)
    client.post("/api/execution", json=corps_exec(recette_id=r["id"], recette_version=r["version"]))
    assert evts[-1]["type"] == "fin" and _statut(r["id"]) == "simulation"


@pytest.mark.parametrize("faux_id", ["inconnue", "../x"])
def test_recette_id_inconnu_ne_bloque_pas(rec, faux_id):
    r, (client, mod, j, evts) = rec
    assert client.post("/api/execution", json=corps_exec(recette_id=faux_id)).status_code == 200
    assert evts[-1]["type"] == "fin"


# ------------------------------------------------------------------ revue : corrections

def test_lister_robuste_aux_fichiers_abimes(dossier):
    R.creer(corps(nom="Bonne"), dossier)
    (dossier / "a.json").write_text('{"elements": [1]}', encoding="utf-8")
    (dossier / "b.json").write_text('{"elements": [], "modifie": 5, "id": "b"}', encoding="utf-8")
    (dossier / "c.json").write_text('{"elements": [{"type": "point"}], "reglages": null}', encoding="utf-8")
    (dossier / "d.json").write_text('{"elements": [], "modifie": "z"}', encoding="utf-8")
    noms = [x["nom"] for x in R.lister(dossier)]
    assert "Bonne" in noms                                      # pas d'exception, la bonne recette reste listée


def test_id_vient_du_nom_de_fichier(dossier):
    (dossier / "sans-id.json").write_text('{"elements": [], "nom": "X", "reglages": {}}', encoding="utf-8")
    assert [x["id"] for x in R.lister(dossier)] == ["sans-id"]


@pytest.mark.parametrize("element", [
    {"type": "cordon"}, {"type": "cordon", "chemin": [[0, 0]]}, {"type": "cordon", "chemin": [[0, "a"], [1, 1]]},
    {"type": "cordon", "chemin": "ab"}, {"type": "point", "y": 1}, {"type": "point", "x": 1e9, "y": 0},
    {"type": "cordon", "chemin": [[0, 0], [0, -1e9]]},
])
def test_validation_forme_des_elements(dossier, element):
    with pytest.raises(R.ErreurRecette):
        R.creer(corps(elements=[element]), dossier)


def test_ecritures_simultanees_ne_perdent_rien(dossier):
    import threading
    r = R.creer(corps(), dossier)
    erreurs = []

    def enregistrer():
        try:
            R.enregistrer(r["id"], corps(), dossier)
        except Exception as e:           # noqa: BLE001
            erreurs.append(e)

    fils = [threading.Thread(target=enregistrer) for _ in range(20)]
    [f.start() for f in fils]; [f.join() for f in fils]
    assert not erreurs and R.lire(r["id"], dossier)["version"] == 21
    assert not list(dossier.glob("*.tmp"))


def test_pas_de_marquage_si_version_du_client_perimee(rec):
    r, (client, mod, j, evts) = rec
    client.post("/api/execution", json=corps_exec(recette_id=r["id"], recette_version=r["version"] - 1))
    assert evts[-1]["type"] == "fin" and _statut(r["id"]) == "simulation"


def test_pas_de_marquage_sans_version_du_client(rec):
    r, (client, mod, j, evts) = rec
    client.post("/api/execution", json=corps_exec(recette_id=r["id"]))
    assert _statut(r["id"]) == "simulation"


def test_pas_de_marquage_si_doseur_simule(rec):
    r, (client, mod, j, evts) = rec
    mod._doseur.simule = True
    client.post("/api/execution", json=corps_exec(recette_id=r["id"], recette_version=r["version"]))
    assert _statut(r["id"]) == "simulation"


# ------------------------------------------------------------------ latence du dosage (pre_dosage_s)

def test_pre_dosage_s_conserve_et_facultatif(dossier):
    c = corps()
    c["reglages"]["pre_dosage_s"] = 0.05
    r = R.creer(c, dossier)
    assert R.lire(r["id"], dossier)["reglages"]["pre_dosage_s"] == 0.05
    ancienne = R.creer(corps("Ancienne"), dossier)           # recette sans le champ : toujours acceptée
    assert "pre_dosage_s" not in R.lire(ancienne["id"], dossier)["reglages"]


@pytest.mark.parametrize("valeur", [-0.1, 2.5, "x", float("nan")])
def test_pre_dosage_s_hors_bornes_refuse(dossier, valeur):
    c = corps()
    c["reglages"]["pre_dosage_s"] = valeur
    with pytest.raises(R.ErreurRecette):
        R.creer(c, dossier)


def test_courbe_roundtrip_avec_params_imbriques(dossier):
    courbe = {"id": "e3", "type": "cordon", "forme": "courbe", "chemin": [[0.0, 0.0], [10.0, 5.0], [20.0, 0.0]],
              "params": {"ferme": True, "points_cles": [
                  {"u": 0.0, "v": 0.0, "type": "lisse", "rayon_mm": 0},
                  {"u": 10.0, "v": 5.0, "type": "coin", "rayon_mm": 3.5},
                  {"u": 20.0, "v": 0.0, "type": "lisse", "rayon_mm": 0}]}}
    r = R.creer(corps(elements=[courbe]), dossier)
    lu = R.lire(r["id"], dossier)
    assert lu["elements"][0]["params"] == courbe["params"]


def test_cordon_peint_roundtrip_avec_profil_peinture(dossier):
    cordon = {"id": "e1", "type": "cordon", "forme": "courbe", "chemin": [[0.0, 0.0], [100.0, 0.0]],
              "params": {"ferme": False, "points_cles": [{"u": 0.0, "v": 0.0, "type": "lisse", "rayon_mm": 0},
                                                         {"u": 100.0, "v": 0.0, "type": "lisse", "rayon_mm": 0}]},
              "profil": {"type": "peinture", "base_v": 5, "echantillons": [5.0] * 50 + [2.5] * 51}}
    r = R.creer(corps(elements=[cordon]), dossier)
    assert R.lire(r["id"], dossier)["elements"][0]["profil"] == cordon["profil"]


def test_reglages_en_hauteurs_et_epaisseur(dossier):
    reglages = {"vitesse_mm_s": 50, "hauteur_mm": 5, "hauteur_deplacement_mm": 20, "epaisseur_mm": 12,
                "debit_v": 3, "duree_point_s": 0.3}
    r = R.creer({**corps(), "reglages": reglages}, dossier)
    assert R.lire(r["id"], dossier)["reglages"] == reglages
    with pytest.raises(R.ErreurRecette, match="hauteur_mm"):
        R.creer({**corps(), "reglages": {k: v for k, v in reglages.items() if k != "hauteur_deplacement_mm"}}, dossier)
    with pytest.raises(R.ErreurRecette, match="epaisseur_mm"):
        R.creer({**corps(), "reglages": {**reglages, "epaisseur_mm": 500}}, dossier)


def test_resume_donne_la_piece_posee_pour_la_vignette():
    piece = {"id": "0123456789abcdef", "pose": {"u": 100, "v": 100, "angle_deg": 0}}
    assert R.resume({"elements": [], "piece": piece})["piece"] == piece
    assert R.resume({"elements": []})["piece"] is None


def test_recouvrement_de_jonction_enregistre_et_valide(dossier):
    for valeur in (None, 0, 31.5):
        r = R.creer(corps(elements=[{**CORDON, "recouvrement_mm": valeur}]), dossier)
        assert R.lire(r["id"], dossier)["elements"][0]["recouvrement_mm"] == valeur
    for valeur in (-1, "30", True):
        with pytest.raises(R.ErreurRecette, match="seam overlap"):
            R.creer(corps(elements=[{**CORDON, "recouvrement_mm": valeur}]), dossier)


def test_api_patch_meta(client):
    id_ = client.post("/api/recettes", json=corps()).json()["id"]
    r = client.patch(f"/api/recettes/{id_}/meta", json={"dossier": "Phones",
                     "videos": [{"url": "https://youtu.be/x", "visibilite": "client"}]})
    assert r.status_code == 200 and r.json()["version"] == 1 and r.json()["dossier"] == "Phones"
    liste = client.get("/api/recettes").json()
    assert liste[0]["dossier"] == "Phones" and liste[0]["videos"][0]["url"] == "https://youtu.be/x"
    assert client.patch("/api/recettes/inconnue/meta", json={"dossier": "x"}).status_code == 404
    assert client.patch(f"/api/recettes/{id_}/meta", json={}).status_code == 422
    assert client.patch(f"/api/recettes/{id_}/meta", json=[1]).status_code == 422
