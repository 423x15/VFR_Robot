"""Pièces à imprimer créées par le MCP : formes assemblées, STL, pose dans la recette, cordons dessus."""
import json
import sys
from pathlib import Path

import pytest

from serveur_mcp import index, outils, pieces, verification
from serveur_mcp.erreurs import ErreurMCP
from services import config, piece, recettes, stl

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


# ------------------------------------------------------------------ pose et cordons

def recette_avec(ctx, formes, **pose):
    p = pieces.creer_piece(ctx, "Part", formes)
    r = outils.creer_recette(ctx, "Demo")
    return r["id"], p, pieces.placer_piece(ctx, r["id"], p["id_piece"], **pose)


def bornes(chemin):
    us, vs = [p[0] for p in chemin], [p[1] for p in chemin]
    return [min(us), max(us), min(vs), max(vs)]


def test_piece_posee_au_centre_avec_tout_ce_que_l_atelier_attend(ctx):
    id_, p, placee = recette_avec(ctx, BOITIER)
    champ = recettes.lire(id_, ctx.dossier)["piece"]
    assert champ["id"] == p["id_piece"] and champ["nom"] == p["nom"]
    assert champ["pose"] == {"u": 160.0, "v": 150.0, "angle_deg": 0.0} == placee["pose"]
    assert champ["z0"] is None and champ["marge"] == 5
    assert champ["hauteur_max"] == pytest.approx(20) and len(champ["empreinte"]) == 4 and len(champ["point_haut"]) == 2


def test_cordon_au_milieu_de_la_gorge_piece_tournee(ctx):
    id_, _, placee = recette_avec(ctx, BOITIER, u=100, v=100, angle_deg=90)
    gorge = next(f for f in placee["faces"] if f["nature"] == "ring" and f["hauteur_mm"] == pytest.approx(18))
    r = pieces.ajouter_cordon_sur_piece(ctx, id_, gorge["face"], "centerline",
                                        profil={"type": "constant", "debit_v": 4})
    assert r["largeur_gorge_mm"] == pytest.approx(3, abs=0.05)
    e = recettes.lire(id_, ctx.dossier)["elements"][0]
    assert e["id"] == r["element_id"] and e["forme"] == "libre" and e["profil"] == {"type": "constant", "debit_v": 4.0}
    assert bornes(e["chemin"]) == pytest.approx([80.5, 119.5, 65.5, 134.5], abs=0.1)      # 69 × 39 tourné de 90°
    assert verification.verifier(recettes.lire(id_, ctx.dossier), ctx.lire_config())["ok"]


def test_piece_decentree_le_cordon_tombe_sur_la_face(ctx):
    formes = [boite(u=30, v=20, largeur=40, profondeur=20, h=4), cylindre(45, 20, 4, 4, 2)]
    id_, _, placee = recette_avec(ctx, formes, u=100, v=100)
    dessus = next(f for f in placee["faces"] if f["hauteur_mm"] == pytest.approx(6))
    assert dessus["centre"] == pytest.approx([115, 100], abs=0.05)        # repère plateau après la pose
    pieces.ajouter_cordon_sur_piece(ctx, id_, dessus["face"], "outline", retrait_mm=1)
    e = recettes.lire(id_, ctx.dossier)["elements"][0]
    assert bornes(e["chemin"]) == pytest.approx([112, 118, 97, 103], abs=0.1)


def test_refus_de_pose_et_de_cordon(ctx):
    p = pieces.creer_piece(ctx, "Part", BOITIER)
    id_ = outils.creer_recette(ctx, "R")["id"]
    with pytest.raises(ErreurMCP, match="no part"):
        pieces.ajouter_cordon_sur_piece(ctx, id_, 0)
    with pytest.raises(ErreurMCP, match="Part not found"):
        pieces.placer_piece(ctx, id_, "0123456789abcdef")
    with pytest.raises(ErreurMCP, match="Part not found"):
        pieces.placer_piece(ctx, id_, "../../secret")
    with pytest.raises(ErreurMCP, match="outside the table"):
        pieces.placer_piece(ctx, id_, p["id_piece"], u=10, v=150)
    pieces.placer_piece(ctx, id_, p["id_piece"])
    with pytest.raises(ErreurMCP, match="unknown face"):
        pieces.ajouter_cordon_sur_piece(ctx, id_, 999)
    with pytest.raises(ErreurMCP, match="operation"):
        pieces.ajouter_cordon_sur_piece(ctx, id_, 0, "spiral")
    with pytest.raises(ErreurMCP, match="too large"):
        pieces.ajouter_cordon_sur_piece(ctx, id_, 0, "outline", retrait_mm=60)


def test_verifier_signale_un_element_hors_de_la_piece(ctx):
    id_, _, _ = recette_avec(ctx, BOITIER)
    outils.ajouter_element(ctx, id_, "point", {"x": 160, "y": 150})
    outils.ajouter_element(ctx, id_, "point", {"x": 20, "y": 20})
    a = outils.verifier_recette(ctx, id_)["avertissements"]
    assert not [x for x in a if x.startswith("element 1:") and "part" in x]
    assert [x for x in a if x.startswith("element 2:") and "outside the part" in x]


# ------------------------------------------------------------------ défauts trouvés à la relecture

def test_reposer_la_meme_piece_emporte_les_elements_poses_dessus(ctx):
    id_, p, placee = recette_avec(ctx, BOITIER, u=100, v=100)
    gorge = next(f for f in placee["faces"] if f["nature"] == "ring" and f["hauteur_mm"] == pytest.approx(18))
    pieces.ajouter_cordon_sur_piece(ctx, id_, gorge["face"], "centerline")
    outils.ajouter_element(ctx, id_, "cercle", {"centre": [120, 100], "rayon_mm": 4})
    outils.ajouter_element(ctx, id_, "point", {"x": 20, "y": 20})                        # à côté de la pièce
    pieces.placer_piece(ctx, id_, p["id_piece"], u=200, v=150, angle_deg=90)
    cordon, cercle, point = recettes.lire(id_, ctx.dossier)["elements"]
    assert bornes(cordon["chemin"]) == pytest.approx([180.5, 219.5, 115.5, 184.5], abs=0.1)
    assert cercle["params"]["centre"] == pytest.approx([200, 170])                       # +u local → vers l'avant
    assert (point["x"], point["y"]) == (20, 20)


def test_changer_de_piece_refuse_si_des_elements_sont_dessus(ctx):
    id_, _, _ = recette_avec(ctx, BOITIER)
    autre = pieces.creer_piece(ctx, "Other", [boite(h=3)])
    pieces.placer_piece(ctx, id_, autre["id_piece"])                                     # rien dessus : permis
    outils.ajouter_element(ctx, id_, "point", {"x": 160, "y": 150})
    encore = pieces.creer_piece(ctx, "Third", [boite(h=4)])
    with pytest.raises(ErreurMCP, match="new recipe"):
        pieces.placer_piece(ctx, id_, encore["id_piece"])


@pytest.mark.parametrize("demande, garde", [(450, 90), (-450, -90), (30, 30)])
def test_angle_ramene_dans_les_bornes_de_l_app(ctx, demande, garde):
    id_, _, placee = recette_avec(ctx, BOITIER, angle_deg=demande)
    assert placee["pose"]["angle_deg"] == pytest.approx(garde)


def test_piece_au_maillage_ouvert_refusee_a_la_pose(ctx):
    ctx.dossier_pieces.mkdir(parents=True)
    ouverte = [((0, 0, 0), (10, 0, 0), (0, 10, 0))]
    (ctx.dossier_pieces / "0123456789abcdef.stl").write_bytes(stl.ecrire_stl(ouverte))
    id_ = outils.creer_recette(ctx, "R")["id"]
    with pytest.raises(ErreurMCP, match="not closed"):
        pieces.placer_piece(ctx, id_, "0123456789abcdef")


def test_rayon_de_coin_nul_accepte_et_forme_vide_refusee(ctx):
    assert pieces.creer_piece(ctx, "N", [boite(rayon_coin_mm=None)])["id_piece"]
    plate = {"type": "extrusion", "points": [[0, 0], [10, 0], [20, 0]], "z_bas_mm": 0, "hauteur_mm": 2}
    with pytest.raises(ErreurMCP, match="Shape 2: this shape has no area"):
        pieces.creer_piece(ctx, "E", [boite(), plate])


# ------------------------------------------------------------------ étapes de construction (rejouées par la vue Live)

def test_une_etape_par_forme(ctx):
    r = pieces.creer_piece(ctx, "Steps", [boite(h=4), cylindre(0, 0, 6, 4, 2), cylindre(0, 0, 3, 4, 2, operation="retirer")])
    etapes = json.loads((ctx.dossier_pieces / f"{r['id_piece']}.etapes.json").read_text(encoding="utf-8"))["etapes"]
    assert [e["retire"] for e in etapes] == [False, False, True]
    hauteurs = [max(s[2] for s in e["sommets"]) for e in etapes]
    assert hauteurs == pytest.approx([4, 6, 6])
    assert all(max(i for t in e["triangles"] for i in t) < len(e["sommets"]) for e in etapes)


def test_beaucoup_de_formes_les_etapes_restent_legeres(ctx):
    formes_ = [boite(largeur=200, h=2)] + [cylindre(-90 + 3 * k, 0, 1, 2, 1) for k in range(60)]
    r = pieces.creer_piece(ctx, "Many", formes_)
    etapes = json.loads((ctx.dossier_pieces / f"{r['id_piece']}.etapes.json").read_text(encoding="utf-8"))["etapes"]
    assert 2 <= len(etapes) <= pieces.ETAPES_MAX
    assert max(s[2] for s in etapes[-1]["sommets"]) == pytest.approx(3)       # la dernière est la pièce finie


def test_l_app_sert_les_etapes(ctx, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from api import piece as api_piece
    r = pieces.creer_piece(ctx, "Steps", BOITIER)
    monkeypatch.setattr(api_piece, "DOSSIER", ctx.dossier_pieces)
    app = FastAPI()
    app.include_router(api_piece.router, prefix="/api")
    client = TestClient(app)
    assert len(client.get(f"/api/piece/{r['id_piece']}/etapes").json()["etapes"]) == 2
    assert client.get("/api/piece/0123456789abcdef/etapes").json() == {"etapes": []}      # pièce importée : pas d'étapes
    assert client.get("/api/piece/nimporte/etapes").status_code == 422
