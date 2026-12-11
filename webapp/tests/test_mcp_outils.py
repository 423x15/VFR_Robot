"""Outils du MCP (logique pure) : création par étapes, modification, vidéos, recherche, estimation."""
import json

import pytest

from serveur_mcp import index, outils
from serveur_mcp.erreurs import ErreurMCP
from services import config, recettes

MOTS = ["epoxy", "bead", "square", "circle", "potting", "tyre", "silicone"]


class FauxEmbedder:
    nom = "faux"

    def embarquer(self, textes):
        return [[float(t.lower().count(m)) for m in MOTS] for t in textes]


@pytest.fixture
def ctx(tmp_path):
    dossier = tmp_path / "recettes"
    cfg = config.read_config(tmp_path / "absent.json")
    return outils.Contexte(dossier=dossier, lire_config=lambda: cfg,
                           index=index.Index(dossier, tmp_path / "idx.json", FauxEmbedder()))


def test_creation_par_etapes(ctx):
    r = outils.creer_recette(ctx, "Square bead", materiau="epoxy", description="Epoxy bead around a square")
    assert r["version"] == 1
    a = outils.ajouter_element(ctx, r["id"], "rectangle", {"coin": [10, 10], "largeur_mm": 40, "profondeur_mm": 20},
                               profil={"type": "sinus", "min_v": 2, "max_v": 4, "periode_mm": 10})
    b = outils.ajouter_element(ctx, r["id"], "cercle", {"centre": [80, 20], "rayon_mm": 8})
    assert (a["element_id"], b["element_id"], b["nb_elements"], b["version"]) == ("e1", "e2", 2, 3)
    lue = outils.lire_recette(ctx, r["id"])
    assert lue["elements"][0]["profil"]["type"] == "sinus" and lue["elements"][1]["forme"] == "cercle"
    assert recettes.lire(r["id"], ctx.dossier)["nom"] == "Square bead"      # relue par le service existant


def test_valeurs_par_defaut_tirees_de_la_config(ctx):
    r = outils.creer_recette(ctx, "Defaults")
    reglages = outils.lire_recette(ctx, r["id"])["reglages"]
    assert reglages["debit_v"] == config.read_config(ctx.dossier / "x.json")["materiau"]["tension_debit_V"]
    assert reglages["duree_point_s"] == 0.5


def test_modifier_recette_champs_autorises_et_interdits(ctx):
    r = outils.creer_recette(ctx, "A")
    outils.modifier_recette(ctx, r["id"], {"nom": "B", "reglages": {"vitesse_mm_s": 5}, "produit": "epoxy"})
    lue = outils.lire_recette(ctx, r["id"])
    assert lue["nom"] == "B" and lue["produit"] == "epoxy"
    assert lue["reglages"]["vitesse_mm_s"] == 5 and lue["reglages"]["debit_v"] is not None      # fusion des réglages
    for interdit in ({"teste_reel": True}, {"elements": []}, {"videos": []}, {"version": 9}):
        with pytest.raises(ErreurMCP):
            outils.modifier_recette(ctx, r["id"], interdit)


def test_recette_introuvable(ctx):
    with pytest.raises(ErreurMCP, match="Recipe not found."):
        outils.ajouter_element(ctx, "inconnue", "point", {"x": 1, "y": 1})
    with pytest.raises(ErreurMCP, match="Recipe not found."):
        outils.lire_recette(ctx, "../../etc/passwd")


def test_modifier_element(ctx):
    r = outils.creer_recette(ctx, "M")
    outils.ajouter_element(ctx, r["id"], "cercle", {"centre": [50, 50], "rayon_mm": 10}, vitesse_mm_s=12)
    outils.modifier_element(ctx, r["id"], "e1", {"profil": {"type": "rampe", "debut_v": 1, "fin_v": 6}})
    e = outils.lire_recette(ctx, r["id"])["elements"][0]
    assert e["profil"]["type"] == "rampe" and e["vitesse_mm_s"] == 12
    outils.modifier_element(ctx, r["id"], "e1", {"params": {"centre": [50, 50], "rayon_mm": 20}})
    e = outils.lire_recette(ctx, r["id"])["elements"][0]
    assert e["id"] == "e1" and e["params"]["rayon"] == 20 and e["profil"]["type"] == "rampe" and e["vitesse_mm_s"] == 12
    assert max(p[1] for p in e["chemin"]) == pytest.approx(70)           # le chemin a été régénéré
    with pytest.raises(ErreurMCP):
        outils.modifier_element(ctx, r["id"], "e9", {"vitesse_mm_s": 5})
    with pytest.raises(ErreurMCP):
        outils.modifier_element(ctx, r["id"], "e1", {"vitesse_mm_s": 500})
    with pytest.raises(ErreurMCP):
        outils.modifier_element(ctx, r["id"], "e1", {"id": "x"})


def test_modifier_element_point(ctx):
    r = outils.creer_recette(ctx, "P")
    outils.ajouter_element(ctx, r["id"], "point", {"x": 5, "y": 5, "duree_s": 0.5, "debit_v": 4})
    outils.modifier_element(ctx, r["id"], "e1", {"params": {"x": 6, "y": 7, "duree_s": 1.0, "debit_v": 3}})
    e = outils.lire_recette(ctx, r["id"])["elements"][0]
    assert (e["x"], e["y"], e["duree_s"]) == (6, 7, 1.0)
    with pytest.raises(ErreurMCP):
        outils.modifier_element(ctx, r["id"], "e1", {"profil": {"type": "constant", "debit_v": 3}})


def test_video_privee_jamais_renvoyee(ctx):
    r = outils.creer_recette(ctx, "V", description="Epoxy bead around a square", application="bead", produit="epoxy")
    outils.ajouter_video(ctx, r["id"], "https://youtu.be/PRIVATE-123", "client", "on the real part")
    res = outils.chercher_recettes_proches(ctx, "epoxy bead on a square")
    assert "PRIVATE-123" not in json.dumps(res)
    assert res["resultats"][0]["videos_privees"] == 1 and res["resultats"][0]["videos_a_envoyer"] == []
    outils.ajouter_video(ctx, r["id"], "https://youtu.be/PUBLIC-456", "publique")
    res = outils.chercher_recettes_proches(ctx, "epoxy bead on a square")
    assert res["resultats"][0]["videos_a_envoyer"] == ["https://youtu.be/PUBLIC-456"]
    assert "PRIVATE-123" not in json.dumps(res)


def test_video_url_invalide(ctx):
    r = outils.creer_recette(ctx, "V")
    with pytest.raises(ErreurMCP):
        outils.ajouter_video(ctx, r["id"], "javascript:alert(1)", "publique")


def test_recherche_sans_resultat(ctx):
    outils.creer_recette(ctx, "S", description="Silicone potting on a tyre")
    res = outils.chercher_recettes_proches(ctx, "epoxy bead on a square")
    assert res["resultats"] == [] and res["message"] == "No similar recipe found."


def test_recherche_donne_statut_et_resume(ctx):
    r = outils.creer_recette(ctx, "S", description="Epoxy bead on a square", application="bead", produit="epoxy",
                             diametre_cordon_mm=2)
    x = outils.chercher_recettes_proches(ctx, "epoxy bead on a square")["resultats"][0]
    assert x["id"] == r["id"] and x["statut"] == "simulation" and x["diametre_cordon_mm"] == 2 and x["produit"] == "epoxy"


def test_estimer_tension(ctx):
    with pytest.raises(ErreurMCP, match="Set the maximum flow first"):
        outils.estimer_tension(ctx, 2, 10)
    cfg = ctx.lire_config()
    cfg["doseur"] = {"debit_max_ml_min": 0.35, "debit_min_ml_min": None}
    assert outils.estimer_tension(ctx, 0.5, 5)["tension_v"] == pytest.approx(1.683, abs=1e-3)


def test_verifier_recette_et_lister(ctx):
    r = outils.creer_recette(ctx, "Check")
    outils.ajouter_element(ctx, r["id"], "ligne", {"debut": [10, 10], "fin": [60, 10]})
    v = outils.verifier_recette(ctx, r["id"])
    assert v["ok"] is True and v["duree_s"] > 0
    lst = outils.lister_recettes(ctx)["recettes"]
    assert [x["id"] for x in lst] == [r["id"]] and lst[0]["nb_videos"] == 0


def test_decrire_format_recette():
    d = outils.decrire_format_recette()
    assert set(d["formes"]) == {"ligne", "rectangle", "cercle", "spirale", "sinusoide", "polyligne", "point"}
    assert "anonym" in json.dumps(d).lower()


def test_erreur_de_validation_en_erreur_mcp(ctx):
    with pytest.raises(ErreurMCP):
        outils.creer_recette(ctx, "   ")
    with pytest.raises(ErreurMCP):
        outils.creer_recette(ctx, "X", diametre_cordon_mm=99)


def test_lire_recette_masque_les_urls_client(ctx):
    r = outils.creer_recette(ctx, "Priv")
    outils.ajouter_video(ctx, r["id"], "https://youtu.be/PRIVATE-789", "client", "customer part")
    outils.ajouter_video(ctx, r["id"], "https://youtu.be/PUBLIC-000", "publique")
    lue = outils.lire_recette(ctx, r["id"])
    assert "PRIVATE-789" not in json.dumps(lue)
    assert lue["videos"][0] == {"url": None, "visibilite": "client", "note": "customer part"}
    assert lue["videos"][1]["url"] == "https://youtu.be/PUBLIC-000"
    assert "PRIVATE-789" in (ctx.dossier / f"{r['id']}.json").read_text(encoding="utf-8")      # le fichier, lui, la garde
    assert outils.verifier_recette(ctx, r["id"])["ok"] is True                                    # la vérification lit le brut


def test_modifier_recette_ne_perd_pas_les_urls_client(ctx):
    r = outils.creer_recette(ctx, "Priv")
    outils.ajouter_video(ctx, r["id"], "https://youtu.be/PRIVATE-789", "client")
    outils.modifier_recette(ctx, r["id"], {"nom": "Renamed"})
    assert "PRIVATE-789" in (ctx.dossier / f"{r['id']}.json").read_text(encoding="utf-8")


def test_modifier_la_forme_garde_le_recouvrement(ctx):
    r = outils.creer_recette(ctx, "Seam")
    outils.ajouter_element(ctx, r["id"], "cercle", {"centre": [50, 50], "rayon_mm": 10})
    recettes.mettre_a_jour(r["id"], lambda c: {**c, "elements": [{**c["elements"][0], "recouvrement_mm": 12}]}, ctx.dossier)
    outils.modifier_element(ctx, r["id"], "e1", {"params": {"centre": [50, 50], "rayon_mm": 20}})
    assert outils.lire_recette(ctx, r["id"])["elements"][0]["recouvrement_mm"] == 12


def test_recouvrement_choisi_par_mcp(ctx):
    r = outils.creer_recette(ctx, "Seam length")
    outils.ajouter_element(ctx, r["id"], "cercle", {"centre": [50, 50], "rayon_mm": 20}, recouvrement_mm=25)
    lire = lambda: outils.lire_recette(ctx, r["id"])["elements"][0]
    assert lire()["recouvrement_mm"] == 25
    outils.modifier_element(ctx, r["id"], "e1", {"recouvrement_mm": 0})
    assert lire()["recouvrement_mm"] == 0
    outils.modifier_element(ctx, r["id"], "e1", {"recouvrement_mm": None})        # retour à l'automatique
    assert lire().get("recouvrement_mm") is None


def test_recouvrement_mcp_refuse_forme_ouverte_et_valeur_negative(ctx):
    r = outils.creer_recette(ctx, "Seam errors")
    with pytest.raises(ErreurMCP, match="closed shape"):
        outils.ajouter_element(ctx, r["id"], "ligne", {"debut": [0, 0], "fin": [10, 0]}, recouvrement_mm=5)
    outils.ajouter_element(ctx, r["id"], "cercle", {"centre": [50, 50], "rayon_mm": 20})
    with pytest.raises(ErreurMCP, match="0 or more"):
        outils.modifier_element(ctx, r["id"], "e1", {"recouvrement_mm": -1})
    assert len(outils.lire_recette(ctx, r["id"])["elements"]) == 1


# ------------------------------------------------------------------ le dossier (rangement de la page Recettes) reste privé

def _recette_rangee(ctx):
    r = outils.creer_recette(ctx, "Tyre bead", materiau="epoxy", description="Epoxy bead on a tyre", application="bead")
    recettes.modifier_meta(r["id"], {"dossier": "Secret client"}, ctx.dossier)
    return r["id"]


def test_lire_recette_sans_dossier(ctx):
    id_ = _recette_rangee(ctx)
    sortie = outils.lire_recette(ctx, id_)
    assert "dossier" not in sortie and "Secret client" not in json.dumps(sortie)


def test_lister_et_chercher_sans_dossier(ctx):
    _recette_rangee(ctx)
    for sortie in (outils.lister_recettes(ctx), outils.chercher_recettes_proches(ctx, "epoxy bead tyre")):
        assert "Secret client" not in json.dumps(sortie) and "dossier" not in json.dumps(sortie)


def test_modifier_recette_conserve_dossier(ctx):
    id_ = _recette_rangee(ctx)
    outils.modifier_recette(ctx, id_, {"description": "Epoxy bead, tyre, round"})
    assert recettes.lire(id_, ctx.dossier)["dossier"] == "Secret client"
