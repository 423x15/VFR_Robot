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
