# MCP image et aperçu (livraison 1) — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Claude peut poser une image sur le plateau d'une recette, tracer dessus, et voir le résultat.

**Architecture:** La recette gagne un champ facultatif `image_fond` ; la copie de l'image est rangée dans `webapp/data/images/`. Un module de rendu (Pillow) dessine une vue du dessus graduée en mm, utilisée par les deux nouveaux outils MCP `importer_image` et `apercu_recette`.

**Tech Stack:** Python 3.10+, Pillow, FastMCP (`mcp>=1.12,<2`), pytest.

**Spec:** `docs/superpowers/specs/2026-12-11-mcp-image-texte-design.md` (section « 1. Image et aperçu »).

## Global Constraints

- Aucun import matériel ni réseau dans `serveur_mcp/` (`tests/test_mcp_imports.py` doit rester vert).
- Les recettes anciennes restent valides ; un enregistrement sans `image_fond` (Atelier) ne l'efface pas.
- Tout ce que l'utilisateur ou Claude lit (erreurs, messages, descriptions d'outils) est en anglais ; commentaires et tests en français.
- Seule dépendance ajoutée : `pillow>=11,<14` (déjà installée avec `fastembed`).
- Repère du plateau : `u` vers la droite, `v` vers l'opérateur (vers le bas de l'image rendue), en mm, origine au coin arrière gauche.
- Les tests se lancent depuis `webapp/` avec `../.venv/bin/python -m pytest -q` (750 verts au départ).
- Un commit par tâche, terminé par `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

- Photo de téléphone avec rotation EXIF : posée à l'endroit, pas couchée (tâche 3).
- Logo PNG noir sur fond transparent : fond blanc, pas un rectangle tout noir (tâche 3).
- Chemin faux, dossier, ou fichier texte renommé `.png` : erreur claire en anglais, recette inchangée (tâche 3).
- Image très haute : la taille par défaut tient dans la profondeur du plateau (tâche 3).
- Recette dont le fichier image n'est pas sur ce PC : l'aperçu marche quand même et le dit (tâche 4).

## Fichiers

| Fichier | Rôle |
|---|---|
| `webapp/services/recettes.py` (modifié) | Accepte et conserve `image_fond` |
| `webapp/serveur_mcp/rendu.py` (créé) | Vue du dessus graduée → PNG. Pur : ne lit aucun fichier |
| `webapp/serveur_mcp/images.py` (créé) | Les deux outils : lire et ranger l'image, appeler le rendu |
| `webapp/serveur_mcp/outils.py` (modifié) | `Contexte.dossier_images` |
| `webapp/serveur_mcp/serveur.py` (modifié) | Expose les outils, instructions |
| `webapp/tests/test_mcp_rendu.py`, `test_mcp_images.py` (créés) | Tests |

---

### Task 1: Le champ `image_fond` dans les recettes

**Files:**
- Modify: `webapp/services/recettes.py` (`_valider`, `mettre_a_jour`)
- Test: `webapp/tests/test_mcp_images.py`

**Interfaces:**
- Produces: `recette["image_fond"] = {"id": str (16 hexa), "u": float, "v": float, "largeur_mm": float}` ; `u`, `v` = centre. Absent des recettes sans image.

- [ ] **Step 1: Écrire les tests**

```python
"""Image de fond d'une recette et outils MCP importer_image / apercu_recette."""
import pytest

from services import recettes

BASE = {"nom": "House", "elements": [], "reglages": {"vitesse_mm_s": 10, "debit_v": 3, "duree_point_s": 0.5,
        "hauteur_mm": 1, "hauteur_deplacement_mm": 10}}
FOND = {"id": "0123456789abcdef", "u": 100, "v": 80, "largeur_mm": 60}


def test_image_fond_gardee(tmp_path):
    r = recettes.creer({**BASE, "image_fond": FOND}, tmp_path)
    assert recettes.lire(r["id"], tmp_path)["image_fond"] == FOND
    recettes.mettre_a_jour(r["id"], lambda c: c, tmp_path)
    recettes.enregistrer(r["id"], BASE, tmp_path)                  # l'Atelier n'envoie pas le champ
    assert recettes.lire(r["id"], tmp_path)["image_fond"] == FOND


def test_recette_sans_image_sans_champ(tmp_path):
    assert "image_fond" not in recettes.creer(BASE, tmp_path)


@pytest.mark.parametrize("mauvais", [{**FOND, "id": "../x"}, {**FOND, "u": float("nan")}, {**FOND, "largeur_mm": 0}, "x"])
def test_image_fond_malformee_refusee(tmp_path, mauvais):
    with pytest.raises(recettes.ErreurRecette, match="Malformed background image"):
        recettes.creer({**BASE, "image_fond": mauvais}, tmp_path)
```

- [ ] **Step 2: Lancer** `../.venv/bin/python -m pytest -q tests/test_mcp_images.py` — attendu : échec (champ perdu).
- [ ] **Step 3: Implémenter** `_valider_image_fond(i) -> dict` (ne garde que les 4 clés ; `id` en `[0-9a-f]{16}` ; `u`, `v` passent `_coord` ; `1 <= largeur_mm <= 2 * COORD_MAX` ; message « Malformed background image in the recipe. »). `_valider` ne renvoie la clé que si `corps.get("image_fond")` n'est pas `None` ; ajouter `"image_fond"` aux clés relues par `mettre_a_jour`.
- [ ] **Step 4: Relancer** les tests, puis toute la suite — attendu : vert.
- [ ] **Step 5: Commit** `feat(recettes): image de fond facultative`

---

### Task 2: Le rendu gradué

**Files:**
- Create: `webapp/serveur_mcp/rendu.py`
- Modify: `webapp/requirements-mcp.txt` (+ `pillow>=11,<14`), `.github/workflows/*.yml` (même paquet sur la ligne `pip install`, la CI n'installe pas `fastembed`)
- Test: `webapp/tests/test_mcp_rendu.py`

**Interfaces:**
- Produces:
  - `COTE_PX = 1200` (plus grand côté de la zone dessinée), `MARGE_PX = 40` (bande des graduations, à gauche et en haut ; 10 px à droite et en bas)
  - `vers_pixel(cadre: tuple[float, float, float, float], u: float, v: float) -> tuple[float, float]` avec `cadre = (u0, v0, u1, v1)` en mm : `(MARGE_PX + (u - u0) * k, MARGE_PX + (v - v0) * k)`, `k = COTE_PX / max(u1 - u0, v1 - v0)`
  - `pas_grille(etendue_mm: float) -> int` : le plus petit de `1, 2, 5, 10, 20, 50, 100, 200, 500, 1000` donnant au plus 15 intervalles
  - `dessiner(cadre, fond: tuple[PIL.Image.Image, dict] | None = None, estompe: bool = False, elements: list[dict] = (), plateau: tuple[float, float] | None = None, piece: dict | None = None, rouges: set[str] = frozenset()) -> bytes` (PNG). `fond` = (image RGB, `image_fond`).

Ordre de dessin : fond blanc, image (mélangée à 50 % de blanc si `estompe`), grille avec valeurs en mm dans les marges, bord du plateau en noir, contour de la pièce en gris, cordons (3 px) et points (disque) en bleu `(0, 90, 255)` ou rouge `(220, 0, 0)` si leur id est dans `rouges`, puis l'id à côté du premier point (`e2 filled` si `remplissage`).

Contour de la pièce : chaque coin `(x, y)` de `piece["empreinte"]` va en `u = pose.u + x·cos a − y·sin a`, `v = pose.v + x·sin a + y·cos a` (`a = pose.angle_deg`), l'inverse de `verification.sur_la_piece`.

- [ ] **Step 1: Écrire les tests**

```python
"""Rendu gradué vu de dessus."""
import io

from PIL import Image

from serveur_mcp import rendu

CADRE = (0, 0, 200, 100)
BLEU, ROUGE = (0, 90, 255), (220, 0, 0)


def ouvrir(png):
    return Image.open(io.BytesIO(png)).convert("RGB")


def pixel(img, u, v):
    x, y = rendu.vers_pixel(CADRE, u, v)
    return img.getpixel((round(x), round(y)))


def test_repere_et_taille():
    assert rendu.vers_pixel(CADRE, 0, 0) == (40, 40)
    assert rendu.vers_pixel(CADRE, 200, 100) == (1240, 640)
    assert ouvrir(rendu.dessiner(CADRE)).size == (1250, 650)


def test_pas_de_grille():
    assert [rendu.pas_grille(e) for e in (12, 100, 300, 2000)] == [1, 10, 20, 200]


def test_image_posee_au_bon_endroit_et_estompee():
    noir = Image.new("RGB", (20, 10), "black")
    pose = {"u": 55, "v": 45, "largeur_mm": 40}                     # couvre u 35..75, v 35..55
    img = ouvrir(rendu.dessiner(CADRE, fond=(noir, pose)))
    assert pixel(img, 55, 45) == (0, 0, 0) and pixel(img, 85, 45) == (255, 255, 255)
    pale = pixel(ouvrir(rendu.dessiner(CADRE, fond=(noir, pose), estompe=True)), 55, 45)
    assert 110 < pale[0] < 145


def test_cordon_bleu_et_hors_plateau_rouge():
    elements = [{"id": "e1", "type": "cordon", "chemin": [[15, 55], [95, 55]]},
                {"id": "e2", "type": "point", "x": 155, "y": 75}]
    img = ouvrir(rendu.dessiner(CADRE, elements=elements, rouges={"e2"}))
    assert pixel(img, 55, 55) == BLEU
    assert pixel(img, 155, 75) == ROUGE
```

- [ ] **Step 2: Lancer** `../.venv/bin/python -m pytest -q tests/test_mcp_rendu.py` — attendu : `ModuleNotFoundError: serveur_mcp.rendu`.
- [ ] **Step 3: Implémenter** `rendu.py` avec `PIL.ImageDraw` et la police par défaut de Pillow (`ImageFont.load_default(size=14)`). La grille reste fine et gris clair pour ne pas masquer l'image ; ses lignes tombent sur des multiples du pas.
- [ ] **Step 4: Relancer** — attendu : vert.
- [ ] **Step 5: Commit** `feat(mcp): rendu d'un plateau gradué en mm`

---

### Task 3: `importer_image`

**Files:**
- Create: `webapp/serveur_mcp/images.py`
- Modify: `webapp/serveur_mcp/outils.py` (`Contexte.dossier_images: Path | None = None`, défaut `dossier.parent / "images"`)
- Test: `webapp/tests/test_mcp_images.py`

**Interfaces:**
- Consumes: `rendu.dessiner`, champ `image_fond` (tâche 1).
- Produces: `images.importer_image(ctx, id_: str, fichier: str, u: float | None = None, v: float | None = None, largeur_mm: float | None = None) -> tuple[dict, bytes]`
  - dict : `{"id", "version", "image_fond", "hauteur_mm", "avertissements": list[str], "message": str}`
  - bytes : `rendu.dessiner` sur le rectangle de l'image élargi de 5 mm de chaque côté, non estompé, sans les éléments.

Valeurs : fichier ≤ 20 Mo et ≤ 40 millions de pixels ; formats PNG, JPEG, WEBP ; `~` développé. Image traitée : rotation EXIF appliquée, transparence composée sur blanc, réduite à 1600 px de côté au plus, rangée en PNG sous `<16 premiers hexa du sha256>.png`. Défauts : largeur 100 mm, puis réduite pour tenir dans le plateau (largeur et profondeur) ; centre = centre du plateau, ou coin de l'image en (0, 0) si le plateau n'est pas calibré. `largeur_mm` donnée : entre 5 et 2000, jamais corrigée ; si l'image dépasse du plateau, avertissement « The image goes outside the table. ».

Message : « Image placed. Read coordinates on the grid (mm), then trace its edges with ajouter_element (polyligne) and check with apercu_recette. »

Erreurs (`ErreurMCP`) : « Image file not found: … », « Not a readable PNG, JPEG or WebP image. », « The image is too large (20 MB and 40 megapixels at most). »

- [ ] **Step 1: Ajouter les tests** à `test_mcp_images.py`

```python
from PIL import Image

from serveur_mcp import images, index, outils
from serveur_mcp.erreurs import ErreurMCP
from services import config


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
    return outils.creer_recette(ctx, "House")["id"]


def fichier(tmp_path, img, nom="a.png", **kw):
    chemin = tmp_path / nom
    img.save(chemin, **kw)
    return str(chemin)


def rangee(ctx, sortie):
    return Image.open(ctx.dossier_images / f"{sortie['image_fond']['id']}.png").convert("RGB")


def test_import_centre_100_mm(ctx, id_, tmp_path):
    r, png = images.importer_image(ctx, id_, fichier(tmp_path, Image.new("RGB", (200, 100), "black")))
    assert (r["image_fond"]["u"], r["image_fond"]["v"], r["image_fond"]["largeur_mm"]) == (150, 100, 100)
    assert r["hauteur_mm"] == 50 and r["avertissements"] == []
    assert outils.lire_recette(ctx, id_)["image_fond"] == r["image_fond"]
    assert png.startswith(b"\x89PNG")


def test_image_tres_haute_tient_dans_le_plateau(ctx, id_, tmp_path):
    r, _ = images.importer_image(ctx, id_, fichier(tmp_path, Image.new("RGB", (100, 1000))))
    assert r["hauteur_mm"] == pytest.approx(200) and r["image_fond"]["largeur_mm"] == pytest.approx(20)


def test_largeur_demandee_gardee_avec_avertissement(ctx, id_, tmp_path):
    r, _ = images.importer_image(ctx, id_, fichier(tmp_path, Image.new("RGB", (200, 100))), largeur_mm=400)
    assert r["image_fond"]["largeur_mm"] == 400 and r["avertissements"] == ["The image goes outside the table."]


def test_transparence_sur_blanc(ctx, id_, tmp_path):
    logo = Image.new("RGBA", (10, 10), (0, 0, 0, 0))
    r, _ = images.importer_image(ctx, id_, fichier(tmp_path, logo))
    assert rangee(ctx, r).getpixel((5, 5)) == (255, 255, 255)


def test_rotation_exif_appliquee(ctx, id_, tmp_path):
    exif = Image.Exif()
    exif[0x0112] = 6                                                # tournée d'un quart de tour
    r, _ = images.importer_image(ctx, id_, fichier(tmp_path, Image.new("RGB", (40, 20)), "p.jpg", exif=exif))
    assert rangee(ctx, r).size == (20, 40)


def test_grande_image_reduite(ctx, id_, tmp_path):
    r, _ = images.importer_image(ctx, id_, fichier(tmp_path, Image.new("RGB", (4000, 2000))))
    assert rangee(ctx, r).size == (1600, 800)


@pytest.mark.parametrize("cas,message", [("absent", "Image file not found"), ("dossier", "Image file not found"),
                                         ("texte", "Not a readable")])
def test_fichier_refuse_sans_toucher_la_recette(ctx, id_, tmp_path, cas, message):
    (tmp_path / "faux.png").write_text("pas une image")
    chemin = {"absent": tmp_path / "rien.png", "dossier": tmp_path, "texte": tmp_path / "faux.png"}[cas]
    with pytest.raises(ErreurMCP, match=message):
        images.importer_image(ctx, id_, str(chemin))
    assert outils.lire_recette(ctx, id_)["version"] == 1
```

- [ ] **Step 2: Lancer** — attendu : `ImportError` sur `images`.
- [ ] **Step 3: Implémenter** `images.importer_image` (`recettes.mettre_a_jour` pour écrire ; `ErreurRecette` traduite en `ErreurMCP`).
- [ ] **Step 4: Relancer** les tests et `tests/test_mcp_imports.py` — attendu : vert.
- [ ] **Step 5: Commit** `feat(mcp): importer une image sur le plateau`

---

### Task 4: `apercu_recette`

**Files:**
- Modify: `webapp/serveur_mcp/images.py`
- Test: `webapp/tests/test_mcp_images.py`

**Interfaces:**
- Consumes: `rendu.dessiner`, `ctx.dossier_images`.
- Produces: `images.apercu_recette(ctx, id_: str) -> tuple[dict, bytes]`
  - dict : `{"cadre_mm": [u0, v0, u1, v1], "plateau_mm": [l, p] | None, "hors_plateau": list[str], "remplies": list[str], "notes": list[str]}`

Cadre : le plateau, agrandi pour contenir tous les éléments et l'image. Sans calibration : boîte englobante des éléments et de l'image avec 5 mm de marge (`(0, 0, 100, 100)` si la recette est vide). `hors_plateau` : ids dont au moins un point sort du plateau (vide sans calibration). Image estompée.

Notes possibles : « The table is not calibrated: the frame fits the drawing. » · « The background image file is not on this computer. » · « Fill lines are not drawn. » (si `remplies`).

- [ ] **Step 1: Ajouter les tests**

```python
def test_apercu_liste_hors_plateau_et_remplies(ctx, id_):
    outils.ajouter_element(ctx, id_, "cercle", {"centre": [50, 50], "rayon_mm": 10})
    outils.ajouter_element(ctx, id_, "ligne", {"debut": [250, 100], "fin": [340, 100]})
    outils.remplir_forme(ctx, id_, "e1")
    r, png = images.apercu_recette(ctx, id_)
    assert r["hors_plateau"] == ["e2"] and r["remplies"] == ["e1"]
    assert r["cadre_mm"] == [0, 0, 340, 200] and r["plateau_mm"] == [300, 200]
    assert "Fill lines are not drawn." in r["notes"] and png.startswith(b"\x89PNG")


def test_apercu_avec_image_disparue(ctx, id_, tmp_path):
    s, _ = images.importer_image(ctx, id_, fichier(tmp_path, Image.new("RGB", (20, 10))))
    (ctx.dossier_images / f"{s['image_fond']['id']}.png").unlink()
    r, png = images.apercu_recette(ctx, id_)
    assert "The background image file is not on this computer." in r["notes"] and png.startswith(b"\x89PNG")


def test_apercu_sans_calibration(ctx, id_):
    ctx.lire_config()["calibration"] = None
    assert images.apercu_recette(ctx, id_)[0]["cadre_mm"] == [0, 0, 100, 100]
    outils.ajouter_element(ctx, id_, "ligne", {"debut": [10, 20], "fin": [50, 20]})
    r, _ = images.apercu_recette(ctx, id_)
    assert r["cadre_mm"] == [5, 15, 55, 25] and r["plateau_mm"] is None and r["hors_plateau"] == []
```

- [ ] **Step 2: Lancer** — attendu : `AttributeError: apercu_recette`.
- [ ] **Step 3: Implémenter** `images.apercu_recette` (une recette introuvable donne « Recipe not found. »).
- [ ] **Step 4: Relancer** — attendu : vert.
- [ ] **Step 5: Commit** `feat(mcp): aperçu d'une recette en image`

---

### Task 5: Exposer les outils et documenter

**Files:**
- Modify: `webapp/serveur_mcp/serveur.py` (outils, `INSTRUCTIONS`, `contexte_par_defaut`), `docs/14-serveur-mcp.md`
- Test: `webapp/tests/test_mcp_serveur.py`

**Interfaces:**
- Consumes: `images.importer_image`, `images.apercu_recette`.
- Produces: outils MCP du même nom, déclarés avec `@mcp.tool(structured_output=False)`, renvoyant `[dict, mcp.server.fastmcp.Image(data=png, format="png")]`.

Descriptions et instructions (anglais) à couvrir : `fichier` est un chemin local, Claude télécharge lui-même l'image dans un dossier temporaire ; enchaînement chercher → télécharger → `importer_image` → tracer les bords en polylignes en lisant la grille → `apercu_recette` → corriger → `verifier_recette` ; préférer des tracés peu nombreux et continus à une multitude de petits segments.

- [ ] **Step 1: Test** — ajouter `"importer_image", "apercu_recette"` à `ATTENDUS`, et :

```python
def test_image_renvoyee_a_claude(srv, tmp_path):
    pytest.importorskip("PIL")
    from PIL import Image
    chemin = tmp_path / "house.png"
    Image.new("RGB", (40, 30), "white").save(chemin)
    r = appeler(srv, "creer_recette", {"nom": "House"})
    for nom, args in (("importer_image", {"id_": r["id"], "fichier": str(chemin)}), ("apercu_recette", {"id_": r["id"]})):
        contenu = asyncio.run(srv.call_tool(nom, args))
        assert [c.type for c in contenu] == ["text", "image"] and contenu[1].mimeType == "image/png"
```

- [ ] **Step 2: Lancer** `tests/test_mcp_serveur.py` — attendu : échec (outils absents).
- [ ] **Step 3: Implémenter** les deux enveloppes ; `contexte_par_defaut` passe `dossier_images=dossier.parent / "images"`. Dans `docs/14-serveur-mcp.md` : les deux outils, l'exemple « mets l'image d'une maison… », la limite Claude Desktop (enregistrer l'image soi-même), et la ligne « Il lit et écrit seulement les fichiers de… » complétée (images, lecture du fichier indiqué).
- [ ] **Step 4: Relancer** toute la suite `../.venv/bin/python -m pytest -q` — attendu : vert.
- [ ] **Step 5: Commit** `feat(mcp): outils importer_image et apercu_recette`

---

## Après les tâches

Essai par Alexis (nouvelle session Claude Code, « mets l'image d'une maison et fais un cordon sur les bords », puis ouverture de la recette dans l'Atelier), relecture du diff par un sous-agent, une passe de corrections, PR, fusion sur le oui d'Alexis.
