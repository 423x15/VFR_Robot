"""Index d'embeddings local : synchronisation paresseuse, cosinus, seuil, robustesse."""
import json
from pathlib import Path

import pytest

from serveur_mcp import index
from services import recettes

MOTS = ["epoxy", "bead", "square", "circle", "potting", "tyre", "silicone"]
REGLAGES = {"vitesse_mm_s": 10, "debit_v": 5, "duree_point_s": 0.5, "hauteur_mm": 5, "hauteur_deplacement_mm": 20}


class FauxEmbedder:
    """Vecteur = nombre d'occurrences de quelques mots-clés ; compte les textes embarqués."""
    nom = "faux"

    def __init__(self):
        self.appels = []

    def embarquer(self, textes):
        self.appels.extend(textes)
        return [[float(t.lower().count(m)) for m in MOTS] for t in textes]


def creer(dossier, nom="Test", **meta):
    corps = {"nom": nom, "materiau": "m", "reglages": dict(REGLAGES),
             "elements": [{"type": "cordon", "chemin": [[0, 0], [10, 0]]}], **meta}
    return recettes.creer(corps, dossier)["id"]


@pytest.fixture
def banc(tmp_path):
    dossier = tmp_path / "recettes"
    emb = FauxEmbedder()
    return dossier, emb, index.Index(dossier, tmp_path / "idx" / "vecteurs.json", emb)


def test_texte_a_embarquer_sans_nom_ni_video():
    r = {"nom": "Michelin tyre", "materiau": "secret", "description": "Bead on a part", "application": "bead",
         "produit": "epoxy", "tags": ["square"], "videos": [{"url": "https://youtu.be/zzz", "visibilite": "publique"}]}
    t = index.texte_a_embarquer(r)
    assert "Michelin" not in t and "secret" not in t and "youtu" not in t
    assert all(x in t for x in ("Bead on a part", "bead", "epoxy", "square"))


def test_cosinus():
    assert index.cosinus([1, 0], [1, 0]) == pytest.approx(1.0)
    assert index.cosinus([1, 0], [0, 1]) == pytest.approx(0.0)
    assert index.cosinus([0, 0], [1, 0]) == 0.0
    assert index.cosinus([1, 0], [1, 0, 0]) == 0.0


def test_recherche_classe_et_filtre_par_seuil(banc):
    dossier, _, idx = banc
    a = creer(dossier, "A", description="Epoxy bead around a square", application="bead", produit="epoxy")
    creer(dossier, "B", description="Silicone potting on a tyre", application="potting", produit="silicone")
    c = creer(dossier, "C", description="Epoxy bead on a circle", application="bead", produit="epoxy")
    res = idx.chercher("epoxy bead on a square")
    assert [r["id"] for r in res] == [a, c]               # B (aucun mot commun) est sous le seuil
    assert res[0]["score"] > res[1]["score"] >= index.SEUIL_DEFAUT
    assert idx.chercher("nothing shared here") == []


def test_n_limite_les_resultats(banc):
    dossier, _, idx = banc
    for nom in "ABC":
        creer(dossier, nom, description="Epoxy bead on a square")
    assert len(idx.chercher("epoxy bead square", n=2, seuil=0.0)) == 2


def test_synchronisation_paresseuse(banc):
    dossier, emb, idx = banc
    a = creer(dossier, "A", description="Epoxy bead on a square")
    b = creer(dossier, "B", description="Silicone potting on a tyre")
    idx.synchroniser()
    assert len(emb.appels) == 2
    idx.synchroniser()
    assert len(emb.appels) == 2                              # rien n'a changé : aucun recalcul
    recettes.mettre_a_jour(a, lambda c: {**c, "description": "Epoxy bead on a circle"}, dossier)
    idx.synchroniser()
    assert len(emb.appels) == 3                              # seule A est recalculée
    recettes.supprimer(b, dossier)
    idx.synchroniser()
    fichier = json.loads(idx.fichier.read_text(encoding="utf-8"))
    assert list(fichier["recettes"]) == [a]


def test_description_modifiee_est_retrouvee(banc):
    dossier, _, idx = banc
    a = creer(dossier, "A", description="Silicone potting on a tyre")
    assert idx.chercher("epoxy bead on a circle") == []
    recettes.mettre_a_jour(a, lambda c: {**c, "description": "Epoxy bead on a circle"}, dossier)
    assert [r["id"] for r in idx.chercher("epoxy bead on a circle")] == [a]


def test_fichier_de_recette_illisible_ignore(banc):
    dossier, _, idx = banc
    a = creer(dossier, "A", description="Epoxy bead on a square")
    (dossier / "casse.json").write_text("{pas du json", encoding="utf-8")
    (dossier / "tableau.json").write_text("[1, 2]", encoding="utf-8")
    assert [r["id"] for r in idx.chercher("epoxy bead on a square")] == [a]


def test_recette_sans_description_exclue_et_dossier_vide(banc):
    dossier, emb, idx = banc
    assert idx.chercher("epoxy bead") == []                  # dossier absent
    creer(dossier, "Sans", produit="epoxy")
    creer(dossier, "Vide", description="   ")
    assert idx.chercher("epoxy bead") == [] and emb.appels == []      # rien d'embarqué, pas même la demande
    assert idx.chercher("   ") == []


def test_index_corrompu_ou_autre_modele_reconstruit(banc):
    dossier, emb, idx = banc
    a = creer(dossier, "A", description="Epoxy bead on a square")
    idx.fichier.parent.mkdir(parents=True)
    idx.fichier.write_text("{{", encoding="utf-8")
    assert [r["id"] for r in idx.chercher("epoxy bead square")] == [a]
    idx.fichier.write_text(json.dumps({"modele": "autre", "recettes": {a: {"empreinte": "x", "vecteur": [1.0]}}}), encoding="utf-8")
    assert [r["id"] for r in idx.chercher("epoxy bead square")] == [a]
    assert json.loads(idx.fichier.read_text(encoding="utf-8"))["modele"] == "faux"


def test_embedder_fastembed_signale_l_absence_du_paquet(monkeypatch):
    import builtins
    reel = builtins.__import__

    def faux(nom, *a, **k):
        if nom == "fastembed":
            raise ImportError(nom)
        return reel(nom, *a, **k)
    monkeypatch.setattr(builtins, "__import__", faux)
    from serveur_mcp.erreurs import ErreurMCP
    with pytest.raises(ErreurMCP, match="requirements-mcp"):
        index.embedder_fastembed()


def test_vrai_modele():
    pytest.importorskip("fastembed")
    try:
        emb = index.embedder_fastembed()
        v = emb.embarquer(["potting on a tire", "tyre potting", "bead around a square"])
    except Exception as e:                                   # noqa: BLE001 — modèle non téléchargé / hors ligne
        pytest.skip(f"embedding model unavailable: {e}")
    assert index.cosinus(v[0], v[1]) > index.cosinus(v[1], v[2])


def test_embedder_paresseux_ne_charge_le_modele_qu_a_la_premiere_utilisation():
    crees = []

    def fabrique():
        crees.append(1)
        return FauxEmbedder()
    e = index.EmbedderParesseux("faux", fabrique)
    assert e.nom == "faux" and crees == []
    assert e.embarquer(["epoxy"]) == [[1.0, 0, 0, 0, 0, 0, 0]]
    e.embarquer(["bead"])
    assert crees == [1]


def test_embedder_fastembed_garde_le_modele_dans_data_et_pas_dans_le_dossier_temporaire(monkeypatch):
    import sys
    import types

    appels = {}

    class FauxTextEmbedding:
        def __init__(self, **kw):
            appels.update(kw)

    monkeypatch.setitem(sys.modules, "fastembed", types.SimpleNamespace(TextEmbedding=FauxTextEmbedding))
    index.embedder_fastembed()
    assert Path(appels["cache_dir"]).parts[-2:] == ("data", "modeles")
