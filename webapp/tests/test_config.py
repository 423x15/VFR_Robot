"""Tests du service config."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))


def test_read_config_renvoie_valeurs_par_defaut(tmp_path):
    from services.config import read_config
    cfg = read_config(tmp_path / "config.json")
    assert cfg["z_depot_mm"] == 5.0
    assert "materiau" in cfg
    assert cfg["materiau"]["tension_debit_V"] == 5.0


def test_write_read_config(tmp_path):
    from services.config import read_config, write_config
    path = tmp_path / "config.json"
    write_config({"z_depot_mm": 12.0}, path)
    assert read_config(path)["z_depot_mm"] == 12.0


def test_read_config_fusionne_les_cles_manquantes(tmp_path):
    from services.config import read_config, write_config
    path = tmp_path / "config.json"
    write_config({"z_depot_mm": 3.0}, path)
    cfg = read_config(path)
    assert cfg["z_depot_mm"] == 3.0
    assert cfg["vitesse_avance_mm_s"] == 50.0


def test_write_config_cree_json_valide(tmp_path):
    from services.config import write_config
    path = tmp_path / "config.json"
    write_config({"z_depot_mm": 7.5}, path)
    data = json.loads(path.read_text())
    assert data["z_depot_mm"] == 7.5


# ------------------------------------------------------------------ touches du clavier
def test_touches_par_defaut(tmp_path):
    from services.config import read_config
    touches = {t["touche"]: t for t in read_config(tmp_path / "config.json")["touches"]}
    assert touches["Space"]["action"] == "doseur_maintenu" and touches["Space"]["params"]["tension_v"] == 6.0
    assert touches["ArrowRight"]["action"] == "robot_continu"
    assert touches["ArrowRight"]["params"] == {"axe": "Y", "sens": 1}
    assert "Escape" not in touches                      # réservée : arrêt, non réassignable


def test_put_config_touches_persistent_et_escape_refuse(tmp_path, monkeypatch):
    import pytest
    from pydantic import ValidationError
    from api import config as api_config
    from services import config as services_config
    chemin = tmp_path / "config.json"
    monkeypatch.setattr(api_config, "read_config", lambda: services_config.read_config(chemin))
    monkeypatch.setattr(api_config, "write_config", lambda d: services_config.write_config(d, chemin))

    nouvelles = [{"touche": "KeyA", "action": "robot_continu", "params": {"axe": "X", "sens": -1}}]
    api_config.put_config(api_config.ConfigParams(touches=nouvelles))
    assert services_config.read_config(chemin)["touches"][0]["touche"] == "KeyA"

    with pytest.raises(ValidationError):
        api_config.ConfigParams(touches=[{"touche": "Escape", "action": "doseur_retrait", "params": {}}])


def _touche(touche, action, **params):
    return {"touche": touche, "action": action, "params": params}


def test_touches_refusent_doublon_tension_hors_plage_et_axe_r():
    import pytest
    from pydantic import ValidationError
    from api.config import ConfigParams
    with pytest.raises(ValidationError, match="already used"):
        ConfigParams(touches=[_touche("KeyA", "doseur_retrait"), _touche("KeyA", "niveau_suivant")])
    with pytest.raises(ValidationError, match="tension"):
        ConfigParams(touches=[_touche("KeyA", "doseur_maintenu", tension_v=11)])
    with pytest.raises(ValidationError, match="axis"):
        ConfigParams(touches=[_touche("KeyA", "robot_continu", axe="R", sens=1)])
    with pytest.raises(ValidationError, match="direction"):
        ConfigParams(touches=[_touche("KeyA", "robot_continu", axe="X", sens=2)])


def test_touches_acceptent_les_actions_valides():
    from api.config import ConfigParams
    p = ConfigParams(touches=[_touche("KeyA", "robot_continu", axe="Z", sens=-1),
                              _touche("KeyB", "robot_pas", axe="Y", sens=1),
                              _touche("KeyC", "doseur_maintenu", tension_v=3.0)])
    assert len(p.touches) == 3


def test_route_touches_par_defaut():
    from api.config import touches_defaut
    touches = {t["touche"] for t in touches_defaut()["touches"]}
    assert "Space" in touches and "Escape" not in touches


# ---------------------------------------------------------------- Z de déplacement et zone de travail (PUT /api/config)
import pytest


@pytest.fixture
def client_config(tmp_path, monkeypatch):
    """Client sur une config isolée : le vrai config.json n'est jamais touché."""
    from fastapi.testclient import TestClient
    import services.config as sc
    monkeypatch.setattr(sc, "_CHEMIN_DEFAUT", tmp_path / "config.json")
    from api import auth
    monkeypatch.setattr(auth, "PIN", None)
    sys.path.insert(0, str(Path(__file__).parent.parent.parent / "banc-dosage"))
    from main import app
    return TestClient(app)


def test_defaut_z_deplacement(tmp_path):
    from services.config import read_config
    assert read_config(tmp_path / "absent.json")["z_deplacement_mm"] == 0.0


def test_put_z_deplacement_valide(client_config):
    r = client_config.put("/api/config", json={"z_depot_mm": 56.6, "z_deplacement_mm": 46.6})
    assert r.status_code == 200
    cfg = client_config.get("/api/config").json()
    assert cfg["z_depot_mm"] == 56.6 and cfg["z_deplacement_mm"] == 46.6


def test_put_z_deplacement_superieur_au_depot_refuse(client_config):
    r = client_config.put("/api/config", json={"z_depot_mm": 56.6, "z_deplacement_mm": 66.6})
    assert r.status_code == 422
    assert "smaller" in r.text
    assert client_config.get("/api/config").json()["z_deplacement_mm"] == 0.0    # rien d'écrit


def test_put_limites_min_ge_max_refuse(client_config):
    r = client_config.put("/api/config", json={"limites": {"x_min": 100, "x_max": 50}})
    assert r.status_code == 422


def test_put_limites_partielles_validees_apres_fusion(client_config):
    r = client_config.put("/api/config", json={"limites": {"x_min": 500}})     # x_max vaut 400 par défaut
    assert r.status_code == 422


def test_nouvelles_actions_de_touches_acceptees():
    from api.config import ConfigParams
    for i, a in enumerate(["dosage_start", "dosage_stop", "debit_plus", "debit_moins"]):
        ConfigParams(touches=[_touche(f"Key{chr(65 + i)}", a)])


def test_action_de_touche_inconnue_refusee():
    import pytest
    from pydantic import ValidationError
    from api.config import ConfigParams
    with pytest.raises(ValidationError):
        ConfigParams(touches=[_touche("KeyA", "n_importe_quoi")])


def test_defauts_contiennent_s_t_plus_moins(tmp_path):
    from services.config import read_config
    t = {x["touche"]: x["action"] for x in read_config(tmp_path / "config.json")["touches"]}
    assert t["KeyS"] == "dosage_start" and t["KeyT"] == "dosage_stop"
    assert t["Equal"] == "debit_plus" and t["Minus"] == "debit_moins"
    assert t["Space"] == "doseur_maintenu"


def test_put_vitesse_de_deplacement_valide_et_bornee(client_config):
    assert client_config.put("/api/config", json={"vitesse_approche_mm_s": 40.0}).status_code == 200
    assert client_config.get("/api/config").json()["vitesse_approche_mm_s"] == 40.0
    for mauvaise in (0, -5, 101, 5000):
        r = client_config.put("/api/config", json={"vitesse_approche_mm_s": mauvaise})
        assert r.status_code == 422, mauvaise
    assert client_config.get("/api/config").json()["vitesse_approche_mm_s"] == 40.0      # rien d'écrit en cas de refus


def test_hauteurs_par_defaut_et_coherence(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from api import auth
    from main import app
    from services import config
    monkeypatch.setattr(auth, "PIN", None)
    monkeypatch.setattr(config, "_CHEMIN_DEFAUT", tmp_path / "config.json")
    c = TestClient(app)
    lu = c.get("/api/config").json()
    assert (lu["hauteur_depot_mm"], lu["hauteur_deplacement_mm"]) == (5.0, 20.0)
    assert c.put("/api/config", json={"hauteur_depot_mm": 3}).status_code == 200
    assert c.put("/api/config", json={"hauteur_deplacement_mm": 2}).status_code == 422
    assert c.put("/api/config", json={"hauteur_depot_mm": 0}).status_code == 422


def test_config_doseur_debit_par_defaut(tmp_path):
    from services.config import read_config
    assert read_config(tmp_path / "absent.json")["doseur"] == {"debit_max_ml_min": None, "debit_min_ml_min": None}


def test_config_doseur_fusion_partielle(tmp_path):
    from services.config import read_config
    (tmp_path / "c.json").write_text(json.dumps({"doseur": {"debit_max_ml_min": 0.35}}), encoding="utf-8")
    d = read_config(tmp_path / "c.json")["doseur"]
    assert d["debit_max_ml_min"] == 0.35 and d["debit_min_ml_min"] is None


def test_put_config_conserve_le_reglage_doseur(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient
    from api import auth
    from main import app
    from services import config
    monkeypatch.setattr(auth, "PIN", None)
    monkeypatch.setattr(config, "_CHEMIN_DEFAUT", tmp_path / "config.json")
    config.write_config({"doseur": {"debit_max_ml_min": 0.35, "debit_min_ml_min": 0.0044}})
    assert TestClient(app).put("/api/config", json={"z_depot_mm": 6}).status_code == 200
    assert config.read_config()["doseur"]["debit_max_ml_min"] == 0.35


def test_rampe_de_jonction_par_defaut_et_enregistrement(client_config):
    assert client_config.get("/api/config").json()["jonction"] == {"longueur_mm": 30, "courbure": 0}
    r = client_config.put("/api/config", json={"jonction": {"courbure": 2}})
    assert r.status_code == 200 and r.json()["jonction"] == {"longueur_mm": 30, "courbure": 2}
    r = client_config.put("/api/config", json={"jonction": {"longueur_mm": 50}})
    assert r.json()["jonction"] == {"longueur_mm": 50, "courbure": 2}
    for mauvais in ({"courbure": 5}, {"courbure": 1.5}, {"longueur_mm": 2}, {"longueur_mm": 500}):
        assert client_config.put("/api/config", json={"jonction": mauvais}).status_code == 422
