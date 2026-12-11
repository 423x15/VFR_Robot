"""Enveloppe FastMCP : outils exposés, aucun outil de matériel, erreurs lisibles."""
import asyncio
import json

import pytest

pytest.importorskip("mcp")

from serveur_mcp import index, outils, serveur                       # noqa: E402
from services import config                                          # noqa: E402

ATTENDUS = {"lister_recettes", "lire_recette", "creer_recette", "modifier_recette", "ajouter_element", "modifier_element",
            "ajouter_video", "verifier_recette", "estimer_tension", "chercher_recettes_proches", "decrire_format_recette",
            "creer_piece", "placer_piece", "ajouter_cordon_sur_piece", "remplir_forme", "retirer_element",
            "importer_image", "apercu_recette", "redresser_image", "ajouter_texte", "transformer_dessin", "repeter"}
INTERDITS = ("run", "start", "arm", "connect", "move", "stop", "execute", "robot", "doseur", "delete", "supprimer")


class FauxEmbedder:
    nom = "faux"

    def embarquer(self, textes):
        return [[float(len(t))] for t in textes]


@pytest.fixture
def srv(tmp_path):
    cfg = config.read_config(tmp_path / "absent.json")
    ctx = outils.Contexte(dossier=tmp_path / "r", lire_config=lambda: cfg,
                          index=index.Index(tmp_path / "r", tmp_path / "i.json", FauxEmbedder()))
    return serveur.construire_serveur(ctx)


def appeler(srv, nom, args):
    return json.loads(asyncio.run(srv.call_tool(nom, args))[0].text)


def test_outils_exposes(srv):
    noms = {t.name for t in asyncio.run(srv.list_tools())}
    assert noms == ATTENDUS
    assert not [n for n in noms if any(m in n for m in INTERDITS)]


def test_appel_d_outil_comme_la_fonction_pure(srv):
    r = appeler(srv, "creer_recette", {"nom": "Via MCP"})
    assert r["version"] == 1
    assert appeler(srv, "lire_recette", {"id_": r["id"]})["nom"] == "Via MCP"
    e = appeler(srv, "ajouter_element", {"id_": r["id"], "forme": "cercle", "params": {"centre": [50, 50], "rayon_mm": 10}})
    assert e["element_id"] == "e1"


def test_de_la_piece_au_cordon_par_le_mcp(srv):
    pytest.importorskip("manifold3d")
    p = appeler(srv, "creer_piece", {"nom": "Lens ring", "formes": [
        {"type": "cylindre", "centre": [0, 0], "rayon_mm": 20, "z_bas_mm": 0, "hauteur_mm": 5}]})
    r = appeler(srv, "creer_recette", {"nom": "Lens ring"})
    posee = appeler(srv, "placer_piece", {"id_": r["id"], "id_piece": p["id_piece"], "u": 100, "v": 100})
    c = appeler(srv, "ajouter_cordon_sur_piece",
                {"id_": r["id"], "face": posee["faces"][0]["face"], "retrait_mm": 2})
    assert c["element_id"] == "e1" and c["longueur_mm"] == pytest.approx(113, abs=1)
    assert appeler(srv, "decrire_format_recette", {})["pieces"]["formes"]


def test_image_renvoyee_a_claude(srv, tmp_path):
    pytest.importorskip("PIL")
    from PIL import Image
    chemin = tmp_path / "house.png"
    Image.new("RGB", (40, 30), "white").save(chemin)
    r = appeler(srv, "creer_recette", {"nom": "House"})
    for nom, args in (("importer_image", {"id_": r["id"], "fichier": str(chemin)}), ("apercu_recette", {"id_": r["id"]})):
        contenu = asyncio.run(srv.call_tool(nom, args))
        assert [c.type for c in contenu] == ["text", "image"] and contenu[1].mimeType == "image/png"
    image = json.loads(contenu[0].text)
    assert image["cadre_mm"]
    zoom = asyncio.run(srv.call_tool("apercu_recette", {"id_": r["id"], "zone": [10, 10, 30, 30]}))
    assert json.loads(zoom[0].text)["cadre_mm"] == [10, 10, 30, 30]
    fond = appeler(srv, "lire_recette", {"id_": r["id"]})["image_fond"]
    u, v, d = fond["u"], fond["v"], fond["largeur_mm"] / 4
    plat = asyncio.run(srv.call_tool("redresser_image", {"id_": r["id"], "largeur_mm": 80, "hauteur_mm": 60,
                       "coins": [[u - d, v - d], [u + d, v - d], [u + d, v + d], [u - d, v + d]]}))
    assert [c.type for c in plat] == ["text", "image"]


def test_texte_par_le_mcp(srv):
    r = appeler(srv, "creer_recette", {"nom": "Sign"})
    t = appeler(srv, "ajouter_texte", {"id_": r["id"], "message": "Hi!", "hauteur_mm": 20})
    assert t["nb_elements"] == 6 and t["message"] == "HI!"
    assert appeler(srv, "lire_recette", {"id_": r["id"]})["elements"][0]["params"]["texte"]["lettre"] == "H"
    assert "texte" in appeler(srv, "decrire_format_recette", {})


def test_deplacer_et_agrandir_par_le_mcp(srv):
    r = appeler(srv, "creer_recette", {"nom": "Move"})
    appeler(srv, "ajouter_element", {"id_": r["id"], "forme": "cercle", "params": {"centre": [50, 50], "rayon_mm": 10}})
    t = appeler(srv, "transformer_dessin", {"id_": r["id"], "decalage_u": 20, "echelle": 2})
    assert t["ids"] == ["e1"] and t["cadre_mm"] == [50, 30, 90, 70]
    assert appeler(srv, "lire_recette", {"id_": r["id"]})["elements"][0]["params"]["rayon"] == 20
    assert "transformation" in appeler(srv, "decrire_format_recette", {})


def test_repeter_par_le_mcp(srv):
    r = appeler(srv, "creer_recette", {"nom": "Grid"})
    appeler(srv, "ajouter_element", {"id_": r["id"], "forme": "cercle", "params": {"centre": [30, 30], "rayon_mm": 5}})
    t = appeler(srv, "repeter", {"id_": r["id"], "elements": ["e1"], "colonnes": 3, "lignes": 2, "pas_u_mm": 40, "pas_v_mm": 50})
    assert t["nb_copies"] == 5 and t["nb_elements"] == 6
    assert "repetition" in appeler(srv, "decrire_format_recette", {})


def test_erreur_d_outil_lisible(srv):
    from mcp.server.fastmcp.exceptions import ToolError
    with pytest.raises(ToolError, match="Recipe not found."):
        asyncio.run(srv.call_tool("lire_recette", {"id_": "inconnue"}))


def test_contexte_par_defaut_ne_charge_pas_le_modele():
    ctx = serveur.contexte_par_defaut()
    assert ctx.index.embedder.nom == index.MODELE_DEFAUT
