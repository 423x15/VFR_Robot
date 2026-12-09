"""Pièces à imprimer créées par le MCP : formes assemblées, STL, pose dans la recette, cordons dessus."""
import sys
from pathlib import Path

import pytest

from serveur_mcp import index, outils, pieces
from serveur_mcp.erreurs import ErreurMCP
from services import config, piece, stl

pytest.importorskip("manifold3d")


class FauxEmbedder:
    nom = "faux"

    def embarquer(self, textes):
        return [[float(len(t))] for t in textes]


@pytest.fixture
def ctx(tmp_path):
    cfg = config.read_config(tmp_path / "absent.json")
    cfg["calibration"] = {**(cfg.get("calibration") or {}), "largeur_mm": 320.0, "profondeur_mm": 300.0}
    dossier = tmp_path / "recettes"
    return outils.Contexte(dossier=dossier, lire_config=lambda: cfg,
                           index=index.Index(dossier, tmp_path / "idx.json", FauxEmbedder()),
                           dossier_pieces=tmp_path / "pieces", dossier_impression=tmp_path / "impression")


def boite(u=0, v=0, largeur=80, profondeur=50, z=0, h=20, **extra):
    return {"type": "boite", "centre": [u, v], "largeur_mm": largeur, "profondeur_mm": profondeur,
            "z_bas_mm": z, "hauteur_mm": h, **extra}


def cylindre(u, v, rayon, z, h, **extra):
    return {"type": "cylindre", "centre": [u, v], "rayon_mm": rayon, "z_bas_mm": z, "hauteur_mm": h, **extra}


# Boîtier à gorge : gorge de 3 mm de large, 2 mm de profondeur, bord extérieur à 4 mm du bord.
BOITIER = [boite(), boite(largeur=72, profondeur=42, z=18, h=2, paroi_mm=3, operation="retirer")]


def analyse_de(ctx, id_piece):
    return piece.analyser(stl.lire_stl((ctx.dossier_pieces / f"{id_piece}.stl").read_bytes()))


def test_boitier_a_gorge(ctx):
    r = pieces.creer_piece(ctx, "Grooved box", BOITIER)
    assert r["dimensions_mm"] == pytest.approx([80, 50, 20], abs=0.01)
    assert piece.aretes_ouvertes(analyse_de(ctx, r["id_piece"])) == 0
    gorge = next(f for f in r["faces"] if f["nature"] == "ring" and f["hauteur_mm"] == pytest.approx(18))
    assert gorge["largeur_gorge_mm"] == pytest.approx(3, abs=0.05)
    assert gorge["centre"] == pytest.approx([0, 0], abs=0.01) and gorge["taille_mm"] == pytest.approx([72, 42], abs=0.01)


def test_fichier_a_imprimer(ctx):
    r = pieces.creer_piece(ctx, "Phone back / cameras", BOITIER)
    fichier = Path(r["fichier_a_imprimer"])
    assert fichier.parent == ctx.dossier_impression and fichier.name.startswith("phone-back-cameras-")
    assert fichier.read_bytes() == (ctx.dossier_pieces / f"{r['id_piece']}.stl").read_bytes()
    assert len(stl.lire_stl(fichier.read_bytes())) > 10


def test_cylindres_sur_une_plaque_gardent_leur_position(ctx):
    r = pieces.creer_piece(ctx, "Cameras", [boite(h=4), cylindre(-20, -10, 6, 4, 2), cylindre(-20, 10, 6, 4, 2)])
    dessus = sorted((f for f in r["faces"] if f["hauteur_mm"] == pytest.approx(6)), key=lambda f: f["centre"][1])
    assert [f["nature"] for f in dessus] == ["solid", "solid"]
    assert dessus[0]["centre"] == pytest.approx([-20, -10], abs=0.05)       # v négatif = vers l'arrière
    assert dessus[1]["centre"] == pytest.approx([-20, 10], abs=0.05)


def test_extrusion_quel_que_soit_le_sens_du_contour(ctx):
    for points in ([[0, 0], [30, 0], [30, 20], [0, 20]], [[0, 20], [30, 20], [30, 0], [0, 0]]):
        r = pieces.creer_piece(ctx, "Extrusion", [{"type": "extrusion", "points": points, "z_bas_mm": 0, "hauteur_mm": 5}])
        assert r["dimensions_mm"] == pytest.approx([30, 20, 5], abs=0.01)


def test_coins_arrondis(ctx):
    r = pieces.creer_piece(ctx, "Round", [boite(rayon_coin_mm=10, h=3)])
    assert r["dimensions_mm"] == pytest.approx([80, 50, 3], abs=0.01)
    assert r["faces"][0]["aire_mm2"] == pytest.approx(80 * 50 - (4 - 3.14159) * 100, rel=0.005)


def test_paroi_fine_avertie(ctx):
    r = pieces.creer_piece(ctx, "Thin", [boite(h=2), cylindre(0, 0, 10, 2, 3, paroi_mm=0.5)])
    assert any("0.8 mm" in a for a in r["avertissements"])


@pytest.mark.parametrize("formes, message", [
    ([], "at least one"),
    ([{"type": "sphere"}], "type"),
    ([boite(), boite(operation="retirer", h=30)], "Nothing left"),
    ([boite(), boite(u=200)], "separate pieces"),
    ([boite(z=5)], "z = 0"),
    ([boite(z=-1)], "z_bas_mm"),
    ([boite(largeur=400)], "table"),
    ([boite(operation="retirer")], "first shape"),
    ([boite(paroi_mm=30)], "paroi_mm"),
    ([boite(rayon_coin_mm=40)], "rayon_coin_mm"),
    ([{"type": "extrusion", "points": [[0, 0], [10, 10], [10, 0], [0, 10]], "z_bas_mm": 0, "hauteur_mm": 2}], "crosses itself"),
])
def test_pieces_refusees(ctx, formes, message):
    with pytest.raises(ErreurMCP, match=message):
        pieces.creer_piece(ctx, "Bad", formes)
    assert not ctx.dossier_pieces.exists() or not list(ctx.dossier_pieces.iterdir())


def test_sans_la_bibliotheque_3d(ctx, monkeypatch):
    monkeypatch.setitem(sys.modules, "manifold3d", None)
    with pytest.raises(ErreurMCP, match="requirements-mcp.txt"):
        pieces.creer_piece(ctx, "X", BOITIER)
