"""Texte du MCP : mise en page identique à celle de l'Atelier (fichier de référence produit par le JavaScript)."""
import json
from pathlib import Path

import pytest

from serveur_mcp import texte

REFERENCE = Path(__file__).parent / "fixtures" / "texte-parite.json"


def proches(a, b, tol=1e-6):
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(a - b) <= tol
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(proches(x, y, tol) for x, y in zip(a, b))
    return a == b


def test_memes_tracés_que_l_atelier():
    cas = json.loads(REFERENCE.read_text(encoding="utf-8"))
    assert len(cas) >= 3
    for c in cas:
        r = texte.traits_texte(c["message"], tuple(c["origine"]), c["hauteur_mm"])
        attendu = c["resultat"]
        assert set(r) == set(attendu)
        for cle in attendu:
            assert proches(r[cle], attendu[cle]), (c["message"], cle)


def test_normalisation_comme_l_atelier():
    assert texte.normaliser_message("Été à Paris") == ("ETE A PARIS", [])
    assert texte.normaliser_message("a#b€") == ("AB", ["#", "€"])
    assert texte.normaliser_message("ab\r\ncd") == ("AB\nCD", [])


# ---- outil ajouter_texte ---------------------------------------------------------------------------------------------

from serveur_mcp import index, outils                                  # noqa: E402
from serveur_mcp.erreurs import ErreurMCP                              # noqa: E402
from services import config                                            # noqa: E402


class FauxEmbedder:
    nom = "faux"

    def embarquer(self, textes):
        return [[0.0] for _ in textes]


@pytest.fixture
def ctx(tmp_path):
    cfg = config.read_config(tmp_path / "absent.json")
    cfg["calibration"] = {"largeur_mm": 300, "profondeur_mm": 200}
    dossier = tmp_path / "recettes"
    return outils.Contexte(dossier=dossier, lire_config=lambda: cfg,
                           index=index.Index(dossier, tmp_path / "i.json", FauxEmbedder()))


@pytest.fixture
def id_(ctx):
    return outils.creer_recette(ctx, "Sign")["id"]


def test_hi_donne_cordons_et_point_comme_l_atelier(ctx, id_):
    r = texte.ajouter_texte(ctx, id_, "hi!", hauteur_mm=20, u=150, v=100)
    els = outils.lire_recette(ctx, id_)["elements"]
    cordons = [e for e in els if e["type"] == "cordon"]
    assert (len(cordons), len(els) - len(cordons), r["nb_elements"]) == (5, 1, 6)
    assert [e["id"] for e in els] == [f"e{i}" for i in range(1, 7)] and r["element_ids"] == [e["id"] for e in els]
    assert cordons[0]["forme"] == "libre" and cordons[0]["params"]["texte"] == {"message": "HI!", "lettre": "H"}
    assert r["message"] == "HI!" and r["inconnus"] == [] and r["version"] == 2
    assert r["centre"] == [150, 100] and r["hauteur_mm"] == pytest.approx(20)
    us = [p[0] for e in cordons for p in e["chemin"]]
    assert (min(us) + max(us)) / 2 == pytest.approx(150, abs=r["largeur_mm"] / 2 * 0.1 + 1)   # centré (à la forme des lettres près)


def test_centre_par_defaut_et_profil(ctx, id_):
    r = texte.ajouter_texte(ctx, id_, "O", profil={"type": "constant", "debit_v": 4})
    assert r["centre"] == [150, 100]
    assert outils.lire_recette(ctx, id_)["elements"][0]["profil"] == {"type": "constant", "debit_v": 4.0}


def test_caracteres_sans_dessin_signales(ctx, id_):
    r = texte.ajouter_texte(ctx, id_, "a#b", hauteur_mm=10)
    assert r["message"] == "AB" and r["inconnus"] == ["#"]


def test_sans_calibration_pas_de_controle_de_debordement(ctx, id_):
    ctx.lire_config()["calibration"] = None
    r = texte.ajouter_texte(ctx, id_, "WIDE TEXT HERE", hauteur_mm=200)
    assert r["nb_elements"] > 5


@pytest.mark.parametrize("message,hauteur,match", [
    ("", 30, "nothing to draw"),
    ("   \n ", 30, "nothing to draw"),
    ("#€", 30, "nothing to draw"),
    ("A" * 81, 30, "80 characters"),
    ("HI", 4, "hauteur_mm"),
    ("HI", 201, "hauteur_mm"),
    ("HELLO WORLD", 100, "does not fit the table"),
])
def test_refus_sans_toucher_la_recette(ctx, id_, message, hauteur, match):
    with pytest.raises(ErreurMCP, match=match):
        texte.ajouter_texte(ctx, id_, message, hauteur_mm=hauteur)
    assert outils.lire_recette(ctx, id_)["version"] == 1


def test_trop_d_elements_et_recette_inconnue(ctx, id_):
    with pytest.raises(ErreurMCP, match="Recipe not found."):
        texte.ajouter_texte(ctx, "inconnue", "HI")
    with pytest.raises(ErreurMCP, match="500"):
        for _ in range(60):
            texte.ajouter_texte(ctx, id_, "MMMMMMMMMM", hauteur_mm=5)


def test_police_mal_editee_donne_un_message_clair(monkeypatch, tmp_path):
    for contenu in ('export const POLICE = {"A": [1, []],};\n', 'export const POLICE = {};\nconsole.log(1);\n', "rien"):
        faux = tmp_path / "police.js"
        faux.write_text(contenu, encoding="utf-8")
        monkeypatch.setattr(texte, "_FICHIER", faux)
        texte.police.cache_clear()
        with pytest.raises(RuntimeError, match="police.js"):
            texte.police()
    texte.police.cache_clear()


def test_retours_a_la_ligne_en_bout_de_message_ignores(ctx, id_):
    a = texte.ajouter_texte(ctx, id_, "A\n\n", hauteur_mm=10, u=50, v=50)
    assert a["hauteur_mm"] == pytest.approx(10) and a["message"] == "A"


def test_texte_hors_limites_sans_plateau_refuse_clairement(ctx, id_):
    ctx.lire_config()["calibration"] = None
    with pytest.raises(ErreurMCP, match="reach"):
        texte.ajouter_texte(ctx, id_, "HI", hauteur_mm=200, u=-5000, v=-5000)
    assert outils.lire_recette(ctx, id_)["version"] == 1
