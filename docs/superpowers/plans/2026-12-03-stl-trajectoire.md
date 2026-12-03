# Pièce STL → vue 3D → trajectoire : plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** importer un STL dans le Workshop, voir la pièce en 3D, choisir une face horizontale et obtenir un cordon de dosage plaçable, simulable et lançable.

**Architecture:** la géométrie est en Python pur (`services/stl.py`, `services/piece.py`), exposée par deux routes. Le front affiche le maillage avec Three.js copié dans le dépôt et crée un cordon ordinaire de forme `piece`, dont le chemin dérive d'un chemin local et d'une pose. Le serveur ajoute deux contrôles de hauteur avant tout mouvement.

**Tech Stack:** Python 3.10+, FastAPI, pytest ; modules ES sans build, `node --test` (Node ≥ 22) ; Three.js 0.187.0 + OrbitControls.

**Spec:** [`../specs/2026-12-03-stl-trajectoire-design.md`](../specs/2026-12-03-stl-trajectoire-design.md)

## Global Constraints

- Aucune dépendance Python ni npm nouvelle. Seul ajout : Three.js **copié** dans `webapp/front/js/vendor/three/`, sans CDN.
- Tout texte visible par l'utilisateur en **anglais** ; commentaires, docstrings, docs, commits en français.
- **Z+ fait descendre** la pointe. Franchissement : `z_deplacement ≤ z_plateau − hauteur_piece − 5` ; pointe pas trop basse : `z_depot ≤ z_plateau − (hauteur_piece − profondeur_face) + 2` ; `z_plateau = cfg["z_depot_mm"]`.
- STL en millimètres ; refus > 10 Mo ou > 200 000 triangles. Tolérance de trajectoire : 0,1 mm. Face non gérée = refus avec message, jamais d'approximation.
- `webapp/data/` est ignoré par git : aucun fichier de pièce n'est commité.
- Tout en simulation ; aucune case de `BANC-A-TESTER.md` n'est cochée par l'assistant.
- Une branche `feature/stl-trajectoire`, une seule PR à la fin, branche supprimée après fusion. Tests verts avant chaque commit : `cd webapp && python3 -m pytest -q` et `node --test "front/tests/*.test.mjs"` (base : 322 et 384).

## Écart avec la conception (à valider avec ce plan)

La conception montre une bascule « 3D | Table » avant la création. Le plan la simplifie : **Create bead** pose le cordon au centre du plateau, et on le place sur le plateau normal (glisser, champs `Angle`, `U`, `V`). Même résultat, un écran de moins.

## Review Focus

1. **Pièce en miroir** : le STL a Y vers l'arrière, le plateau `v` vers l'avant. Une pièce asymétrique doit apparaître non retournée (test en tâche 2).
2. **Lissage à l'exécution** : `executer_cordon` rééchantillonne et lisse ; le chemin envoyé au robot doit rester dans la gorge, à ≤ 0,3 mm (coins arrondis) et ≤ 0,5 mm (coins vifs) du chemin calculé (tâche 3).
3. **Z hérité par erreur** : Z de dépôt = Z plateau sur une face à 18 mm doit être refusé par le serveur, même si le front l'oublie (tâche 3).
4. **Autres éléments et « Check with robot »** : un déplacement vers un élément dessiné à la main passe aussi au-dessus de la pièce ; l'assistant envoie la hauteur de la plus haute pièce du projet (tâches 3 et 5).
5. **Rechargement** : après rechargement de page ou recette rouverte, pose, hauteur de pièce et Z enseigné sont conservés, et un Z absent reste absent (tâche 5).

## Fichiers

| Fichier | Rôle |
|---|---|
| `webapp/services/stl.py` (créé) | Lecture STL |
| `webapp/services/piece.py` (créé) | Faces, boucles, décalage, trajectoires |
| `webapp/api/piece.py` (créé) | Routes `/api/piece` |
| `webapp/tests/pieces_test.py` (créé) | Génération des pièces de test |
| `webapp/services/trajectoire.py`, `webapp/api/trajectoire.py` | Contrôles de hauteur |
| `webapp/front/js/pages/atelier/piece.js` (créé) | Logique pure : pose, cordon `piece`, Z manquant |
| `webapp/front/js/pages/atelier/piece-panneau.js` (créé) | Import, liste des faces, « Create bead » |
| `webapp/front/js/pages/atelier/vue-piece.js` (créé) | Vue Three.js |
| `modele.js`, `projet.js`, `panneau.js`, `canvas.js`, `execution.js`, `barre.js`, `assistant-z.js`, `atelier.js`, `index.html`, `atelier.css` | Intégration |

---

### Task 1: Lecture STL et pièces de test

**Files:** Create `webapp/services/stl.py`, `webapp/tests/pieces_test.py`, `webapp/tests/test_stl.py`

**Interfaces — Produces:**
- `stl.lire_stl(donnees: bytes) -> list[tuple[Sommet, Sommet, Sommet]]`, `Sommet = tuple[float, float, float]`
- `stl.ErreurPiece(Exception)` (message en anglais) ; `stl.TAILLE_MAX = 10 * 1024 * 1024` ; `stl.TRIANGLES_MAX = 200_000`
- `pieces_test.boitier_gorge(rayon_ext=6.0, rayon_int=3.0, segments=24) -> bytes` (STL binaire) : boîte x 0..80, y 0..50, z 0..20 ; gorge profonde de 2, large de 3, bord extérieur à 4 du bord. `rayon_ext=0, rayon_int=0` = coins vifs.
- `pieces_test.plaque_l() -> bytes` : prisme en L, z 0..5, sommets de la face du dessus `(0,0) (40,0) (40,10) (10,10) (10,30) (0,30)`.
- `pieces_test.en_ascii(binaire: bytes) -> bytes`

- [ ] Créer la branche `feature/stl-trajectoire` et commiter la conception et ce plan (`docs: conception et plan STL vers trajectoire`).
- [ ] Écrire les tests, les voir échouer (`python3 -m pytest tests/test_stl.py -q`) :

```python
def test_binaire_et_ascii_donnent_les_memes_triangles():
    b = boitier_gorge()
    assert len(lire_stl(b)) == len(lire_stl(en_ascii(b))) > 100

def test_boite_englobante():
    pts = [p for t in lire_stl(boitier_gorge()) for p in t]
    assert [(min(c), max(c)) for c in zip(*pts)] == [(0, 80), (0, 50), (0, 20)]

@pytest.mark.parametrize("donnees", [b"", b"bonjour", b"solid x\nendsolid x\n", bytes(84), boitier_gorge()[:-7]])
def test_fichiers_illisibles_refuses(donnees):
    with pytest.raises(ErreurPiece): lire_stl(donnees)

def test_limites(monkeypatch):
    monkeypatch.setattr(stl, "TRIANGLES_MAX", 10)
    with pytest.raises(ErreurPiece, match="too many triangles"): lire_stl(boitier_gorge())
```
Ajouter de même : taille > `TAILLE_MAX` (`match="too large"`), coordonnée NaN refusée, STL binaire dont l'en-tête commence par `solid` lu comme binaire.

- [ ] Implémenter. Format binaire reconnu par `len == 84 + 50 * n`, sinon ASCII. Les normales du fichier sont ignorées (recalculées à partir de l'ordre des sommets).
- [ ] Tests verts ; commit `feat(piece): lecture STL et pièces de test`.

### Task 2: Faces et trajectoires

**Files:** Create `webapp/services/piece.py`, `webapp/tests/test_piece.py`

**Interfaces — Consumes:** `lire_stl`, `ErreurPiece`, `pieces_test`.
**Produces:**
- `analyser(triangles) -> dict` : `{"dimensions": [dx,dy,dz], "sommets": [[x,y,z]], "triangles": [[i,j,k]], "faces": [Face]}` (sommets en repère STL, fusionnés à 1e-4)
- `Face = {"id": int, "z": float, "profondeur_mm": float, "aire_mm2": float, "nature": "ring"|"solid"|"other", "largeur_mm": float|None, "triangles": [int], "boucles": [[[x,y]]]}` ; faces horizontales vers le haut uniquement, triées par aire décroissante ; boucle extérieure en premier
- `ligne_mediane(piece: dict, face_id: int) -> dict` et `contour(piece: dict, face_id: int, retrait_mm: float) -> dict`, renvoyant `{"chemin_local": [[u,v]], "empreinte": [[u,v]], "longueur_mm": float, "largeur_mm": float|None, "hauteur_piece_mm": float, "profondeur_face_mm": float}`
- **Repère local** : origine au centre de la boîte englobante vue de dessus, `u = x − cx`, `v = −(y − cy)`. `chemin_local` est fermé (premier point répété). `empreinte` = rectangle englobant.
- `decaler(boucle: list, d: float) -> list` : décalage vers l'intérieur.

- [ ] Écrire les tests, les voir échouer :

```python
def faces(b): return analyser(lire_stl(b))

def test_faces_du_boitier():
    f = faces(boitier_gorge())["faces"]
    assert sorted((x["z"], x["nature"]) for x in f) == [(18.0, "ring"), (20.0, "ring"), (20.0, "solid")]
    fond = next(x for x in f if x["z"] == 18.0)
    assert fond["largeur_mm"] == pytest.approx(3.0, abs=0.05) and fond["profondeur_mm"] == pytest.approx(2.0)

@pytest.mark.parametrize("rayons,longueur", [((6, 3), 208.27), ((0, 0), 216.0)])
def test_ligne_mediane(rayons, longueur):
    p = faces(boitier_gorge(*rayons)); fond = next(x for x in p["faces"] if x["z"] == 18.0)
    t = ligne_mediane(p, fond["id"])
    assert t["longueur_mm"] == pytest.approx(longueur, abs=0.2)
    assert t["chemin_local"][0] == t["chemin_local"][-1]
    assert max(distance_a_la_mediane_theorique(q, *rayons) for q in t["chemin_local"]) <= 0.1
    assert (t["hauteur_piece_mm"], t["profondeur_face_mm"]) == (20.0, 2.0)

def test_pas_de_miroir():
    p = faces(plaque_l()); t = contour(p, p["faces"][0]["id"], 2.0)
    # la branche haute du L (y STL = 30, x ≤ 10) doit être côté « arrière » (v négatif) et à gauche (u négatif)
    arriere = [q for q in t["chemin_local"] if q[1] < -5]
    assert arriere and all(q[0] < 0 for q in arriere)
```
`distance_a_la_mediane_theorique` (dans le test) : distance au rectangle arrondi 69 × 39 centré, rayon `(r_ext + r_int)/2`.
Refus (`ErreurPiece`) : `ligne_mediane` sur une face `solid` (`match="ring"`) ; sur la face du dessus du boîtier si sa largeur n'est pas constante (`match="constant width"`) ; `contour` avec retrait 30 (`match="too large"`) ; retrait négatif ; `face_id` inconnu. `contour(île, 0)` rend le bord (longueur = périmètre ± 0,1).

- [ ] Implémenter. Faces : triangles voisins par arête, normale à moins de 0,5° de +Z, écart de z ≤ 0,01. Boucles : arêtes utilisées une seule fois ; sommet pincé → `nature "other"`. `ring` = exactement 2 boucles. Largeur = médiane des distances des sommets intérieurs à la boucle extérieure. Décalage : points alignés retirés, chaque arête translatée, sommets = intersection des arêtes voisines. Ligne médiane = `decaler(exterieure, largeur/2)`.
- [ ] Vérification du résultat, obligatoire : aucun point (sommets et milieux d'arêtes) à moins de `d − 0,1` d'un bord ; aucune auto-intersection ; aire du même signe ; pour la ligne médiane, milieux d'arêtes à `d ± 0,1` des **deux** boucles. Sinon `ErreurPiece`.
- [ ] Tests verts ; commit `feat(piece): faces horizontales, ligne médiane et contour en retrait`.

### Task 3: Routes et contrôles de hauteur

**Files:** Create `webapp/api/piece.py`, `webapp/tests/test_api_piece.py`, `webapp/tests/test_hauteur_piece.py` ; Modify `webapp/main.py`, `webapp/services/trajectoire.py`, `webapp/api/trajectoire.py`, `docs/06-webapp-api.md`

**Interfaces — Produces:**
- `POST /api/piece?nom=<fichier>` (corps brut) → `{"id", "nom", **analyser(...)}` ; fichier écrit dans `api.piece.DOSSIER / f"{id}.stl"` (`webapp/data/pieces`), `id = secrets.token_hex(8)`
- `POST /api/piece/{id}/trajectoire` corps `{"face": int, "operation": "centerline"|"outline", "retrait_mm": float = 0}` → résultat de la tâche 2
- Codes : 422 `ErreurPiece` ou id mal formé (`[0-9a-f]{16}`), 404 pièce absente, 413 corps > `TAILLE_MAX` (coupé pendant la lecture)
- `services.trajectoire.verifier_hauteur_piece(z_deplacement: float, z_depots: list[float], hauteur_mm: float, profondeur_mm: float, cfg: dict) -> str | None`
- `ElementCordon` : `hauteur_piece_mm: float | None` (> 0, ≤ 100) et `profondeur_face_mm: float | None` (≥ 0, ≤ hauteur) ; les deux ou aucun (validateur pydantic)
- `AllerABody.hauteur_piece_mm: float | None`

- [ ] Écrire les tests, les voir échouer. Cas chiffrés avec `cfg["z_depot_mm"] = 56`, pièce 20, profondeur 2 :

```python
@pytest.mark.parametrize("z_dep,z_depots,refus", [
    (31, [38], None), (31.5, [38], "does not clear the part"), (20, [40], None),
    (20, [40.1], "into the part"), (20, [56], "into the part"), (20, [38, 41], "into the part")])
def test_verifier_hauteur(z_dep, z_depots, refus): ...
```
Aussi : `valider_projet` applique la règle à un élément avec `hauteur_piece_mm` (en tenant compte de `z_mm`) et laisse les autres inchangés ; limite négative (pièce 60, plateau 56) → message `too tall` ; `aller-a` refuse (422) un Z de déplacement qui ne franchit pas, sans appeler `aller_au_dessus` ; routes : import puis trajectoire sur la pièce test (`DOSSIER` redirigé vers `tmp_path`), 401 sans session, 403 origine étrangère.
Lissage (Review Focus 2), pour les deux variantes de rayons : `lisser(reechantillonner(chemin, 1.0))` reste à ≤ 0,3 mm (arrondi) / ≤ 0,5 mm (vif) de la polyligne d'origine. S'il échoue, ajouter à `ElementCordon` un `lissage: bool = True` envoyé à `False` pour les pièces, plutôt que de relâcher la tolérance.
Bout en bout : `executer_projet` simulé (faux robot de `test_execution_projet.py`) sur le cordon de la pièce test aboutit à `on_fin`.

- [ ] Implémenter ; les messages disent quel Z régler, p. ex. `the travel Z (31.5 mm) does not clear the part: set it to 31 mm or less (Z+ lowers the tip)`.
- [ ] Documenter les routes et champs dans `docs/06-webapp-api.md`.
- [ ] Tests verts ; commit `feat(piece): routes d'import et contrôles de hauteur`.

### Task 4: Cordon `piece` (logique pure du front)

**Files:** Create `webapp/front/js/pages/atelier/piece.js`, `webapp/front/tests/atelier-piece.test.mjs` ; Modify `modele.js`, `projet.js`, `execution.js`

**Interfaces — Consumes:** réponse de `/trajectoire` (tâche 2).
**Produces:**
- `cheminPiece(params) -> [[u,v]]` : `u = pose.u + x·cosθ − y·sinθ`, `v = pose.v + x·sinθ + y·cosθ`, θ = `pose.angle_deg`
- `brouillonPiece(trajectoire, nom, plateau)` → brouillon `{type: "cordon", forme: "piece", chemin, params: {nom, chemin_local, empreinte, pose: {u, v, angle_deg: 0}, hauteur_piece_mm, profondeur_face_mm}}`, posé au centre du plateau
- `zPieceManquant(element) -> boolean` (`forme === "piece"` et `z_depot_mm === null`)
- `hauteurPieceMax(elements) -> number | null`
- `projet.reglerPose(id, {u, v, angle_deg}, plateau)` ; `projet.deplacer` translate aussi `params.pose`
- `etatBoutons({..., zPieceManquant = false})` → raison `Set the dispense Z of the part bead (Check with robot)`
- `construireRequete` ajoute `hauteur_piece_mm` et `profondeur_face_mm` aux seuls cordons `piece`

- [ ] Écrire les tests, les voir échouer : angle 90 envoie `[10, 0]` sur `pose + [0, 10]` ; `recalculerChemin` d'un `piece` suit la pose ; `deplacer` de 5 mm déplace chemin **et** `pose.u` ; `reglerPose` s'annule en une étape ; angle non fini ignoré ; `nomElement` = `Part bead` ; `zPieceManquant` vrai à la création, faux après `modifierElement(id, {z_depot_mm: 38})` ; `etatBoutons` désactive `lancer` **et** `essai` ; requête : champs présents pour `piece`, absents pour une ligne.
- [ ] Implémenter ; tests verts ; commit `feat(atelier): cordon issu d'une pièce, pose réglable`.

### Task 5: Sécurité Z et réglages dans l'Atelier

**Files:** Modify `panneau.js`, `assistant-z.js`, `barre.js`, `canvas.js`, `public/css/atelier.css` ; Test `atelier-assistant.test.mjs`, `atelier-memoire.test.mjs`, `atelier-piece.test.mjs`

**Interfaces — Consumes:** tâche 4. **Produces:** `empreintePiece(params) -> [[u,v]]` dans `piece.js`.

- [ ] Écrire les tests, les voir échouer : `arretsAssistant(piece)` donne `z: null` partout puis `z: 38` partout après `enregistrerZ` sur un seul arrêt (qui écrit `z_depot_mm`, sans `profil_z`) ; `sauvegarder` puis `restaurer` conserve pose, hauteurs et un `z_depot_mm` `null` (Review Focus 5) ; `empreintePiece` suit la pose.
- [ ] Implémenter :
  - panneau d'un `piece` : bloc `Part` (nom, champs `U`, `V`, `Angle`), `Dispense Z` **vide** tant qu'absent, sans « Back to default », avec `Not set: lower the tip on the part, then Robot Z.` et `Assumes the part lies flat on the table.` ;
  - l'assistant envoie `hauteur_piece_mm: hauteurPieceMax(elements)` à `/api/aller-a` quand elle n'est pas nulle (Review Focus 4) ;
  - la barre passe `zPieceManquant: elements.some(zPieceManquant)` ;
  - le plateau dessine l'empreinte en pointillé.
- [ ] Tests verts ; commit `feat(atelier): réglages et protections de hauteur d'une pièce`.

### Task 6: Import et vue 3D

**Files:** Create `front/js/vendor/three/{three.module.js,three.core.js,OrbitControls.js,LICENSE}`, `atelier/piece-panneau.js`, `atelier/vue-piece.js` ; Modify `front/index.html`, `atelier.js`, `public/css/atelier.css`, `NOTICE.md`, `tests/test_front_hors_ligne.py`, `tests/test_front_app.py`

**Interfaces — Produces:**
- `monterPiecePanneau(racine, {appeler, plateau, onCreer(brouillon), onFermer, vue}) -> {demonter()}`
- `monterVuePiece(conteneur, {sommets, triangles, faces, onFace(id)}) -> {choisir(id), tracer(points3d), demonter()}`
- `piece.js` : `faceDuTriangle(faces, indexTriangle) -> id | null` ; `trace3d(chemin_local, sommets, z) -> [[x,y,z]]` (centre = boîte englobante des `sommets` ; `x = cx + u`, `y = cy − v`)

- [ ] **Demander à Alexis l'autorisation de télécharger** `three@0.187.0` (paquet npm, licence MIT, quelques Mo), puis `npm pack three@0.187.0` dans un dossier vide du scratchpad ; copier `build/three.module.js`, `build/three.core.js`, `examples/jsm/controls/OrbitControls.js`, `LICENSE`.
- [ ] Écrire les tests, les voir échouer : `index.html` contient une `importmap` qui associe `three` à `./js/vendor/three/three.module.js`, placée avant le script module ; les fichiers sont servis avec session ; `test_aucune_ressource_externe` ignore `js/vendor/` (liens dans les commentaires) et un nouveau test refuse dans `vendor/` tout `import … from "http` ; `faceDuTriangle` et `trace3d` (aller-retour avec le repère local).
- [ ] Implémenter. Bouton `Import part` dans la colonne d'outils (masqué en démo, désactivé pendant une exécution). Fichier choisi → `fetch` du corps brut (étendre `appeler` avec `options.brut`, en gardant les erreurs `ErreurApi`). Panneau : dimensions, avertissement `Check units: the file is read in millimetres.` si une dimension < 5 mm ou si la pièce dépasse le plateau, liste des faces, `Centerline` (faces `ring`) ou `Outline` + `Inset (mm)`, longueur, largeur, `Create bead`. Aucune face : `No flat face facing up: re-export the part with Z up.` Vue : Z vers le haut, rotation et zoom à la souris et au doigt, face survolée et choisie surlignées, tracé affiché. `vue-piece.js` est chargé par `import()` à l'ouverture seulement ; sans WebGL, la liste des faces reste utilisable. `Create bead` → `projet.ajouter`, fermeture, élément sélectionné. `NOTICE.md` : Three.js, MIT, version.
- [ ] Vérifier dans le navigateur (serveur de simulation via `.claude/launch.json`) : importer le STL produit par `boitier_gorge()`, cliquer le fond de gorge, créer, placer, pivoter, essai à blanc refusé sans Z, saisir Z 38 (plateau 56, déplacement 20), essai à blanc réussi ; console sans erreur ; capture d'écran.
- [ ] Tests verts ; commit `feat(atelier): import d'une pièce et vue 3D`.

### Task 7: Documentation, relecture, essais à faire

**Files:** Modify `docs/superpowers/BANC-A-TESTER.md`, `REPRISE.md`, `README.md` ; Create `docs/superpowers/conformite/stl-trajectoire.md`

- [ ] Ajouter à `BANC-A-TESTER.md` des cases **non cochées** : Z enseigné sur la pièce test, position réelle de la gorge après placement, refus de franchissement, essai à blanc puis dosage.
- [ ] Tableau de conformité objectif par objectif (prouvé / non prouvé), mise à jour de `REPRISE.md` et du README ; relire le diff à la recherche de texte français visible.
- [ ] Relecture indépendante de la branche, une passe de corrections, tests verts ; commit `docs: STL vers trajectoire livré en simulation`.
- [ ] Montrer à Alexis sur le serveur de simulation **avant** d'ouvrir la PR.
