"""Métadonnées des recettes (description, produit, vidéos…) et mise à jour atomique."""
import pytest

from services import recettes
from services.recettes import ErreurRecette

REGLAGES = {"vitesse_mm_s": 10, "debit_v": 5, "duree_point_s": 0.5, "hauteur_mm": 5, "hauteur_deplacement_mm": 20}
ELEMENT = {"type": "cordon", "chemin": [[0, 0], [10, 0]]}


def corps(**extra):
    return {"nom": "Test", "materiau": "epoxy", "reglages": dict(REGLAGES), "elements": [dict(ELEMENT)], **extra}


def test_champs_meta_conserves(tmp_path):
    r = recettes.creer(corps(description="Bead around a square", application="bead", produit="epoxy",
                             diametre_cordon_mm=2, tags=["square"],
                             videos=[{"url": "https://youtu.be/x", "visibilite": "publique"}]), tmp_path)
    lu = recettes.lire(r["id"], tmp_path)
    assert lu["description"] == "Bead around a square"
    assert lu["videos"][0]["url"] == "https://youtu.be/x"
    assert lu["diametre_cordon_mm"] == 2


@pytest.mark.parametrize("video", [
    {"url": "javascript:alert(1)", "visibilite": "publique"},
    {"url": "file:///etc/passwd", "visibilite": "publique"},
    {"url": "", "visibilite": "publique"},
    {"url": "https://x.io/" + "a" * 500, "visibilite": "publique"},
    {"url": "https://x.io/v", "visibilite": "prive"},
])
def test_video_invalide_refusee(tmp_path, video):
    with pytest.raises(ErreurRecette):
        recettes.creer(corps(videos=[video]), tmp_path)


@pytest.mark.parametrize("extra", [
    {"diametre_cordon_mm": 0}, {"diametre_cordon_mm": 25}, {"description": "x" * 501},
    {"tags": [f"t{i}" for i in range(11)]},
])
def test_meta_invalides_refuses(tmp_path, extra):
    with pytest.raises(ErreurRecette):
        recettes.creer(corps(**extra), tmp_path)


def test_enregistrer_sans_meta_conserve_les_anciens(tmp_path):
    r = recettes.creer(corps(description="Keep me", produit="epoxy"), tmp_path)
    nouvelle = recettes.enregistrer(r["id"], corps(nom="Renamed"), tmp_path)
    assert nouvelle["description"] == "Keep me" and nouvelle["produit"] == "epoxy"


def test_resume_ancienne_recette_sans_meta(tmp_path):
    r = recettes.creer(corps(), tmp_path)
    res = recettes.resume(recettes.lire(r["id"], tmp_path))
    assert res["tags"] == [] and res["videos"] == [] and res["description"] == ""


def test_mettre_a_jour_ajoute_un_element_et_incremente_la_version(tmp_path):
    r = recettes.creer(corps(), tmp_path)
    recettes.marquer_teste(r["id"], 1, tmp_path)

    def ajout(c):
        c["elements"].append({"type": "point", "x": 5, "y": 5})
        return c
    m = recettes.mettre_a_jour(r["id"], ajout, tmp_path)
    assert m["version"] == 2 and len(m["elements"]) == 2 and m["teste_reel"] is False


def test_mettre_a_jour_corps_invalide_laisse_le_fichier_intact(tmp_path):
    r = recettes.creer(corps(), tmp_path)
    avant = (tmp_path / f"{r['id']}.json").read_text(encoding="utf-8")
    with pytest.raises(ErreurRecette):
        recettes.mettre_a_jour(r["id"], lambda c: {**c, "elements": [{"type": "inconnu"}]}, tmp_path)
    assert (tmp_path / f"{r['id']}.json").read_text(encoding="utf-8") == avant


# ------------------------------------------------------------------ modifier_meta (dossier + vidéos, sans nouvelle version)

VIDEO = {"url": "https://youtu.be/x", "visibilite": "client", "note": ""}


def test_modifier_meta_ne_change_ni_version_ni_statut_ni_date(tmp_path):
    r = recettes.creer(corps(), tmp_path)
    assert recettes.marquer_teste(r["id"], 1, tmp_path)
    chemin = tmp_path / f"{r['id']}.json"
    avant = chemin.stat().st_mtime_ns
    m = recettes.modifier_meta(r["id"], {"dossier": "Phones", "videos": [VIDEO]}, tmp_path)
    lu = recettes.lire(r["id"], tmp_path)
    assert m["version"] == 1 and lu["version"] == 1
    assert lu["teste_reel"] is True and lu["teste_version"] == 1
    assert recettes.resume(lu)["statut"] == "teste_reel"
    assert lu["dossier"] == "Phones" and lu["videos"] == [VIDEO]
    assert chemin.stat().st_mtime_ns == avant


def test_modifier_meta_dossier_normalise(tmp_path):
    r = recettes.creer(corps(), tmp_path)
    assert recettes.modifier_meta(r["id"], {"dossier": "  Phones "}, tmp_path)["dossier"] == "Phones"
    for vide in ("", None, "   "):
        recettes.modifier_meta(r["id"], {"dossier": "Phones"}, tmp_path)
        recettes.modifier_meta(r["id"], {"dossier": vide}, tmp_path)
        assert "dossier" not in recettes.lire(r["id"], tmp_path)


@pytest.mark.parametrize("meta", [
    {}, {"dossier": "x" * 41}, {"dossier": "a\nb"}, {"dossier": 3},
    {"videos": [{"url": "file:///x", "visibilite": "client"}]},
    {"videos": [dict(VIDEO) for _ in range(11)]},
])
def test_modifier_meta_refuse(tmp_path, meta):
    r = recettes.creer(corps(), tmp_path)
    chemin = tmp_path / f"{r['id']}.json"
    avant = chemin.read_text(encoding="utf-8")
    with pytest.raises(ErreurRecette):
        recettes.modifier_meta(r["id"], meta, tmp_path)
    assert chemin.read_text(encoding="utf-8") == avant


def test_modifier_meta_un_champ_absent_nest_pas_touche(tmp_path):
    r = recettes.creer(corps(videos=[{"url": "https://a.io/v", "visibilite": "publique"}]), tmp_path)
    recettes.modifier_meta(r["id"], {"dossier": "Phones"}, tmp_path)
    assert recettes.lire(r["id"], tmp_path)["videos"][0]["url"] == "https://a.io/v"
    recettes.modifier_meta(r["id"], {"videos": []}, tmp_path)
    lu = recettes.lire(r["id"], tmp_path)
    assert lu["dossier"] == "Phones" and lu["videos"] == []


def test_modifier_meta_recette_inconnue(tmp_path):
    with pytest.raises(recettes.RecetteIntrouvable):
        recettes.modifier_meta("nope", {"dossier": "x"}, tmp_path)


def test_marquer_teste_apres_modifier_meta_reussit(tmp_path):
    r = recettes.creer(corps(), tmp_path)
    recettes.modifier_meta(r["id"], {"dossier": "Phones"}, tmp_path)
    assert recettes.marquer_teste(r["id"], 1, tmp_path) is True


def test_put_conserve_dossier(tmp_path):
    r = recettes.creer(corps(), tmp_path)
    recettes.modifier_meta(r["id"], {"dossier": "Phones"}, tmp_path)
    assert recettes.enregistrer(r["id"], corps(nom="V2"), tmp_path)["dossier"] == "Phones"


def test_resume_et_lister_donnent_le_dossier(tmp_path):
    a = recettes.creer(corps(nom="A"), tmp_path)
    b = recettes.creer(corps(nom="B"), tmp_path)
    recettes.modifier_meta(b["id"], {"dossier": "Phones"}, tmp_path)
    par_id = {x["id"]: x for x in recettes.lister(tmp_path)}
    assert par_id[a["id"]]["dossier"] == "" and par_id[b["id"]]["dossier"] == "Phones"
