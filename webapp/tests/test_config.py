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
    with pytest.raises(ValidationError, match="déjà utilisée"):
        ConfigParams(touches=[_touche("KeyA", "doseur_retrait"), _touche("KeyA", "niveau_suivant")])
    with pytest.raises(ValidationError, match="tension"):
        ConfigParams(touches=[_touche("KeyA", "doseur_maintenu", tension_v=11)])
    with pytest.raises(ValidationError, match="axe"):
        ConfigParams(touches=[_touche("KeyA", "robot_continu", axe="R", sens=1)])
    with pytest.raises(ValidationError, match="sens"):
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
