"""Installateur du serveur MCP : enregistrement dans Claude sans rien éditer à la main, diagnostic lisible."""
import json
from pathlib import Path

import pytest

import installer_mcp as inst

RACINE = Path("/projet/VFR_Robot")


def test_bloc_serveur_pointe_vers_le_python_courant_et_le_dossier_webapp():
    bloc = inst.bloc_serveur(RACINE, python="/projet/.venv/bin/python")
    assert bloc == {"command": "/projet/.venv/bin/python", "args": ["-m", "serveur_mcp"],
                    "env": {"PYTHONPATH": str(RACINE / "webapp")}}


def test_fusion_cree_le_fichier_et_le_dossier(tmp_path):
    cible = tmp_path / "Claude" / "claude_desktop_config.json"
    inst.enregistrer(cible, {"command": "x"})
    assert json.loads(cible.read_text(encoding="utf-8")) == {"mcpServers": {"vfr-recettes": {"command": "x"}}}


def test_fusion_garde_le_reste_du_fichier_et_fait_une_copie(tmp_path):
    cible = tmp_path / "c.json"
    cible.write_text(json.dumps({"theme": "dark", "mcpServers": {"autre": {"command": "y"}}}), encoding="utf-8")
    inst.enregistrer(cible, {"command": "x"})
    donnees = json.loads(cible.read_text(encoding="utf-8"))
    assert donnees["theme"] == "dark"
    assert donnees["mcpServers"] == {"autre": {"command": "y"}, "vfr-recettes": {"command": "x"}}
    assert json.loads(cible.with_name("c.json.vfr-sauvegarde").read_text(encoding="utf-8"))["mcpServers"] == {"autre": {"command": "y"}}


def test_fusion_remplace_notre_entree_sans_doublon(tmp_path):
    cible = tmp_path / "c.json"
    inst.enregistrer(cible, {"command": "ancien"})
    inst.enregistrer(cible, {"command": "nouveau"})
    assert json.loads(cible.read_text(encoding="utf-8"))["mcpServers"] == {"vfr-recettes": {"command": "nouveau"}}


def test_fichier_vide_est_accepte(tmp_path):
    cible = tmp_path / "c.json"
    cible.write_text("", encoding="utf-8")
    inst.enregistrer(cible, {"command": "x"})
    assert "vfr-recettes" in json.loads(cible.read_text(encoding="utf-8"))["mcpServers"]


def test_fichier_illisible_n_est_jamais_ecrase(tmp_path):
    cible = tmp_path / "c.json"
    cible.write_text("{ pas du json", encoding="utf-8")
    with pytest.raises(inst.ErreurInstallation, match="not valid JSON"):
        inst.enregistrer(cible, {"command": "x"})
    assert cible.read_text(encoding="utf-8") == "{ pas du json"


def test_claude_code_ecrit_dans_le_fichier_utilisateur(tmp_path):
    cibles = inst.cibles(home=tmp_path, systeme="Windows", env={"APPDATA": str(tmp_path / "AppData" / "Roaming")})
    code = [c for c in cibles if c.nom == "Claude Code"]
    assert [c.chemin for c in code] == [tmp_path / ".claude.json"]
    assert code[0].bloc_type is True          # Claude Code veut en plus "type": "stdio"


def test_claude_desktop_windows_classique_et_version_du_store(tmp_path):
    roaming = tmp_path / "AppData" / "Roaming"
    local = tmp_path / "AppData" / "Local"
    store = local / "Packages" / "Claude_abc123" / "LocalCache" / "Roaming" / "Claude"
    store.mkdir(parents=True)
    cibles = inst.cibles(home=tmp_path, systeme="Windows", env={"APPDATA": str(roaming), "LOCALAPPDATA": str(local)})
    chemins = [c.chemin for c in cibles if c.nom == "Claude desktop app"]
    assert chemins == [roaming / "Claude" / "claude_desktop_config.json", store / "claude_desktop_config.json"]


def test_claude_desktop_windows_claude_data_seulement_si_la_config_existe(tmp_path):
    local = tmp_path / "AppData" / "Local"
    avec = local / "Claude-Data" / "claude_pzs8sxrjxfjjc"
    sans = local / "Claude-Data" / "autre_dossier"
    avec.mkdir(parents=True); sans.mkdir(parents=True)
    (avec / "claude_desktop_config.json").write_text("{}", encoding="utf-8")
    cibles = inst.cibles(home=tmp_path, systeme="Windows", env={"APPDATA": str(tmp_path / "R"), "LOCALAPPDATA": str(local)})
    chemins = [c.chemin for c in cibles if c.nom == "Claude desktop app"]
    assert avec / "claude_desktop_config.json" in chemins
    assert sans / "claude_desktop_config.json" not in chemins


def test_claude_desktop_mac(tmp_path):
    cibles = inst.cibles(home=tmp_path, systeme="Darwin", env={})
    chemins = [c.chemin for c in cibles if c.nom == "Claude desktop app"]
    assert chemins == [tmp_path / "Library" / "Application Support" / "Claude" / "claude_desktop_config.json"]


def test_installer_ecrit_les_deux_cibles_et_rapporte(tmp_path):
    cibles = inst.cibles(home=tmp_path, systeme="Darwin", env={})
    rapport = inst.installer(cibles, {"command": "x"})
    assert [r.ok for r in rapport] == [True, True]
    assert (tmp_path / ".claude.json").exists()
    code = json.loads((tmp_path / ".claude.json").read_text(encoding="utf-8"))
    assert code["mcpServers"]["vfr-recettes"] == {"type": "stdio", "command": "x"}
    desk = json.loads((tmp_path / "Library/Application Support/Claude/claude_desktop_config.json").read_text(encoding="utf-8"))
    assert desk["mcpServers"]["vfr-recettes"] == {"command": "x"}


def test_installer_une_cible_en_echec_n_arrete_pas_les_autres(tmp_path):
    (tmp_path / ".claude.json").write_text("{ casse", encoding="utf-8")
    rapport = inst.installer(inst.cibles(home=tmp_path, systeme="Darwin", env={}), {"command": "x"})
    assert [r.ok for r in rapport] == [False, True]
    assert "not valid JSON" in rapport[0].detail


def test_dependances_manquantes_sont_nommees():
    manquantes = inst.dependances_manquantes(modules=("json", "module_qui_n_existe_pas_vfr"))
    assert manquantes == ["module_qui_n_existe_pas_vfr"]


def test_version_python_trop_ancienne_dit_quoi_faire():
    assert inst.verifier_python((3, 9, 1)) is not None
    assert "3.10" in inst.verifier_python((3, 9, 1))
    assert inst.verifier_python((3, 12, 0)) is None


def test_verifier_demarre_vraiment_le_serveur():
    """Poignée de main MCP réelle avec le serveur du dépôt : c'est le test que l'utilisateur fait en ouvrant Claude."""
    pytest.importorskip("mcp")
    racine = Path(__file__).resolve().parents[2]
    n = inst.verifier(inst.bloc_serveur(racine), delai_s=60)
    assert n >= 20


def test_verifier_echec_donne_la_sortie_d_erreur_du_serveur(tmp_path):
    bloc = {"command": inst.sys.executable, "args": ["-c", "import sys; print('boom: module absent', file=sys.stderr); sys.exit(1)"], "env": {}}
    with pytest.raises(inst.ErreurInstallation, match="boom: module absent"):
        inst.verifier(bloc, delai_s=20)


def test_avertissement_dossier_protege_sur_mac(tmp_path):
    for dossier in ("Desktop", "Documents", "Downloads"):
        msg = inst.avertissement_dossier(tmp_path / dossier / "VFR_Robot", systeme="Darwin", home=tmp_path)
        assert msg and dossier in msg and "Operation not permitted" in msg
    assert inst.avertissement_dossier(tmp_path / "Projects" / "VFR_Robot", systeme="Darwin", home=tmp_path) is None
    assert inst.avertissement_dossier(tmp_path / "Desktop" / "VFR_Robot", systeme="Windows", home=tmp_path) is None


def test_commande_pour_autres_clients_mcp():
    texte = inst.commande_autres_clients({"command": "/p/python", "args": ["-m", "serveur_mcp"], "env": {"PYTHONPATH": "/p/webapp"}})
    assert "/p/python" in texte and "-m serveur_mcp" in texte and "PYTHONPATH=/p/webapp" in texte
