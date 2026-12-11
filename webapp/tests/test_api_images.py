"""GET /api/images/{id} (image de fond d'une recette) et retrait de l'image à l'enregistrement."""
from fastapi.testclient import TestClient

import main
from services import recettes

FOND = {"id": "0123456789abcdef", "u": 100, "v": 80, "largeur_mm": 60}
BASE = {"nom": "House", "elements": [], "reglages": {"vitesse_mm_s": 10, "debit_v": 3, "duree_point_s": 0.5,
        "hauteur_mm": 1, "hauteur_deplacement_mm": 10}}


def test_image_servie_et_inconnue_refusee(tmp_path, monkeypatch):
    monkeypatch.setattr(recettes, "DOSSIER", tmp_path / "recettes")
    (tmp_path / "images").mkdir()
    (tmp_path / "images" / f"{FOND['id']}.png").write_bytes(b"\x89PNG test")
    (tmp_path / "secret.png").write_bytes(b"non")
    client = TestClient(main.app)
    r = client.get(f"/api/images/{FOND['id']}")
    assert r.status_code == 200 and r.content == b"\x89PNG test" and r.headers["content-type"] == "image/png"
    for mauvais in ("ffffffffffffffff", "..%2Fsecret", "secret"):
        assert client.get(f"/api/images/{mauvais}").status_code == 404


def test_image_retiree_seulement_si_demande(tmp_path):
    r = recettes.creer({**BASE, "image_fond": FOND}, tmp_path)
    recettes.enregistrer(r["id"], BASE, tmp_path)                                   # champ absent : gardée
    assert "image_fond" in recettes.lire(r["id"], tmp_path)
    recettes.enregistrer(r["id"], {**BASE, "image_fond": None}, tmp_path)           # null explicite : retirée
    assert "image_fond" not in recettes.lire(r["id"], tmp_path)


def test_resume_donne_l_image_pour_les_cartes(tmp_path):
    recettes.creer({**BASE, "image_fond": FOND}, tmp_path)
    assert recettes.lister(tmp_path)[0]["image_fond"] == FOND
