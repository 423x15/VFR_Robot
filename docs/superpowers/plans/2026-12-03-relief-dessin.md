# Dessiner sur une pièce en relief : plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** poser une pièce STL sur le plateau, dessiner dessus (2D, puis 3D) et exécuter les tracés à une hauteur qui suit le relief.

**Architecture:** la pièce devient un objet du projet. Le serveur calcule la hauteur depuis le maillage (`services/relief.py`), transforme les éléments en chemins à Z variable avant tout mouvement, et fait foi ; le front affiche le relief et n'envoie jamais de Z pour un projet avec pièce.

**Tech Stack:** Python 3.10+, FastAPI, pytest ; modules ES, `node --test` ; Three.js déjà copié.

**Spec:** [`../specs/2026-12-03-relief-dessin-design.md`](../specs/2026-12-03-relief-dessin-design.md)

## Global Constraints

- Aucune dépendance nouvelle. Texte visible en **anglais** ; commentaires, docs et commits en français.
- **Z+ fait descendre.** `H(u,v)` = hauteur de la surface au-dessus du dessous de la pièce, 0 hors pièce. `Z = z0 + (H_max − H)` ; Z de déplacement = `z0 − marge`, marge **5 mm** par défaut.
- Constantes serveur, sans champ de saisie : pointe **r = 0,5 mm** ; corps **R = 5 mm** à partir de **L = 10 mm** au-dessus de la pointe ; pente suivie **≤ 60°**.
- Pas d'échantillonnage XY **0,5 mm**, aucun lissage, droites 3D seulement, tolérance 0,1 mm.
- Aucun lancement sans `z0` confirmé ; aucun **dosage** sans essai à blanc réussi sur le même projet. Une hauteur n'est jamais devinée.
- STL dans `webapp/data/pieces/` (hors git). Calculs refusés (409) pendant un tracé.
- Branche `feature/stl-trajectoire` ; tests verts avant chaque commit (`cd webapp && python3 -m pytest -q`, `node --test "front/tests/*.test.mjs"` ; base 384 et 401). Aucune case de `BANC-A-TESTER.md` cochée par l'assistant.

## Écarts avec la conception (à valider avec ce plan)

- `piece.confirmee` est supprimé : la pièce est confirmée quand `z0` n'est pas `null`.
- Pour le réglage de hauteur, le robot vient au-dessus du point le plus haut à **Z = 0** (position la plus haute possible) : aucune hauteur n'a besoin d'être connue avant.

## Review Focus

1. **Orientation** : relief serveur, image du plateau et vue 3D doivent coïncider pour une pièce asymétrique pivotée (tâches 1, 4, 5).
2. **Entre deux points** : aucun segment envoyé au robot ne passe sous la surface élargie (tâche 2, contrôle sur chaque segment).
3. **Confirmation périmée** : après déplacement, rotation, annulation, retouche du dessin ou recette rouverte, le dosage est refusé par le serveur (tâches 3 et 4).
4. **Fichier de pièce absent** (autre PC, dossier vidé) : refus, jamais d'exécution à plat (tâche 3).
5. **Trou traversant ou maillage ouvert** dans l'empreinte : la pointe ne plonge pas, le tracé est refusé (tâche 2).

## Fichiers

| Fichier | Rôle |
|---|---|
| `webapp/services/relief.py` (créé) | Hauteurs, disque, grille, point haut |
| `webapp/services/trajectoire_relief.py` (créé) | Éléments + pièce → chemins à Z variable ou refus |
| `webapp/api/piece.py`, `api/trajectoire.py`, `api/config.py`, `services/recettes.py` | API, verrou d'essai à blanc, config, recettes |
| `front/js/pages/atelier/piece.js` | Pièce du projet : pose, `z0`, requête |
| `atelier/relief-plateau.js`, `atelier/reglage-hauteur.js` (créés) | Image du relief ; assistant de hauteur |
| `atelier/piece-panneau.js`, `vue-piece.js`, `projet.js`, `panneau.js`, `canvas.js`, `barre.js`, `execution.js`, `memoire.js`, `atelier.js` | Intégration |

---

### Task 1: Relief d'une pièce

**Files:** Create `services/relief.py`, `tests/test_relief.py` ; Modify `tests/pieces_test.py`

**Interfaces — Produces:**
- `Relief(triangles, pose: dict)` ; `pose = {"u","v","angle_deg"}` ; même convention que `appliquerPose` du front et repère local `u = x − cx`, `v = cy − y`
- `.hauteur(u, v, rayon: float = 0.0) -> float` : maximum **exact** de la surface sur le disque (sommets dans le disque, arêtes coupant le cercle, point du cercle dans le sens de la pente) ; 0 si rien
- `.hauteur_max -> float` ; `.point_haut -> tuple[float, float]` (plateau) ; `.empreinte -> list[list[float]]` (plateau, 4 coins)
- `.grille(pas: float) -> {"pas", "u0", "v0", "nx", "ny", "h": [float]}` en repère local, ≤ 200 000 cases (sinon pas augmenté)
- `pieces_test` : `plan_incline(angle_deg=30)` (base 60 × 40, plus haut côté x = 60), `dome()` (base 80 × 80, sommet 12), `marche()` (deux niveaux 5 et 15), `plaque_trouee()` (trou traversant 10 × 10), `rainure_etroite()` (1,2 de large, 15 de profondeur)

- [ ] Tests (les voir échouer) :
```python
def test_plan_incline():
    r = Relief(lire_stl(plan_incline(30)), POSE0)          # pose au centre (150, 150), angle 0
    assert r.hauteur(150, 150) == pytest.approx(30 * math.tan(math.radians(30)), abs=0.01)
    assert r.hauteur(150, 150, 0.5) == pytest.approx(30.5 * math.tan(math.radians(30)), abs=0.01)
    assert r.hauteur(20, 20, 5.0) == 0.0
def test_pose_pivotee_sans_miroir():
    r = Relief(lire_stl(plan_incline(30)), {"u": 150, "v": 150, "angle_deg": 90})
    assert r.hauteur(150, 175) > r.hauteur(150, 125)        # le côté haut (+u local) part vers l'avant
def test_pic_et_paroi_mince_jamais_manques(): ...          # arête vive entre deux échantillons : max exact
```
Aussi : `point_haut` du dôme au centre ; `plaque_trouee` au centre du trou → 0 ; grille cohérente avec `.hauteur` en 20 cases ; 180 000 triangles construits en < 5 s.
- [ ] Implémenter (cases de 2 mm en repère local pour retrouver les triangles) ; tests verts ; commit `feat(relief): hauteur d'une pièce en tout point`.

### Task 2: Éléments → chemins à hauteur variable

**Files:** Create `services/trajectoire_relief.py`, `tests/test_trajectoire_relief.py` ; Modify `services/trajectoire.py`

**Interfaces — Consumes:** `Relief`. **Produces:**
- `preparer(elements: list[dict], relief: Relief, z0: float, marge: float, cfg: dict) -> tuple[list[dict], float, list[dict]]` : `(elements_prets, z_deplacement, refus)` ; `refus = [{"element": int, "u", "v", "raison": str}]` ; un cordon prêt a `points` tous les 0,5 mm, `tensions` interpolées, `z_mm`, `relief=True` ; un point prêt a `z_depot_mm`
- Raisons : `too steep here`, `the needle body would hit the part`, `the part is too tall for this height setting`, `height out of robot travel`
- `executer_cordon(..., deja_echantillonne: bool = False)` : ni rééchantillonnage ni lissage, tolérance XY 0,1
- `executer_projet` honore `relief=True`

- [ ] Tests : sur plan incliné, `z_mm[i] == z0 + H_max − hauteur(p_i, 0.5)` ; `z_deplacement == z0 − 5` ; marche et trou traversant refusés (`too steep`) ; `rainure_etroite` refusée (corps) ; `z0 < marge` refusé (`too tall`) ; élément hors pièce → `z0 + H_max` ; **pour chaque segment reçu par un `ServiceRobot(sim=True)`** (M7 et M2) sur dôme et plan incliné, 20 points par segment vérifient `z_segment ≤ z0 + H_max − hauteur(p, 0.5) + 0.2` et les montées / descentes d'approche partent du Z de déplacement.
- [ ] Implémenter ; tests verts ; commit `feat(relief): tracés à hauteur variable, refus de pente et de collision`.

### Task 3: API, verrou d'essai à blanc, réglages

**Files:** Modify `api/piece.py`, `api/trajectoire.py`, `api/config.py`, `services/config.py`, `services/recettes.py`, `services/trajectoire.py`, `docs/06-webapp-api.md` ; Create `tests/test_api_relief.py` ; Remove `tests/test_hauteur_piece.py` (remplacé)

**Interfaces — Produces:**
- `PieceProjet = {id, nom, pose{u,v,angle_deg}, z0: float|None, marge: float (1..50, défaut 5)}`
- `GET /api/piece/{id}/relief?pas=1` → grille + `{"hauteur_max", "empreinte_locale", "point_haut_local"}`
- `POST /api/piece/{id}/apercu` `{pose, chemins: [[[u,v]]]}` → `{chemins: [{points: [[u,v,h]], refus: [{u,v,raison}]}]}`
- `ExecutionBody.piece: PieceProjet | None` ; avec pièce, `z_depot_mm`, `z_mm`, `z_deplacement_mm` du client sont ignorés
- Refus 422 : `z0` absent (`Set the part height first`), pièce introuvable (404), premier élément refusé (message avec numéro) ; 409 dosage sans essai : `Run a successful dry run of this drawing first`
- Signature d'essai : SHA-256 de `{elements, piece}` + identité du robot, mémorisée seulement à la fin réussie d'un essai à blanc, effacée au redémarrage
- Config : `z_plateau_aiguille: float | None` (0..200)
- Recettes : champ facultatif `piece` validé et conservé
- Retiré : `hauteur_piece_mm`, `profondeur_face_mm`, `empreinte_piece`, `verifier_hauteur_piece`, `_verifier_empreintes`

- [ ] Tests : essai à blanc puis dosage accepté ; dosage direct, ou après `pose.u + 1`, ou après retouche d'un point, ou essai arrêté par STOP → 409 ; fichier supprimé → 404 et robot immobile ; recette aller-retour avec `piece` ; 409 pendant une exécution pour `relief` et `apercu`.
- [ ] Implémenter (relief mis en cache par `(id, pose)`, 4 entrées) ; tests verts ; commit `feat(relief): API, essai à blanc obligatoire, réglage par défaut`.

### Task 4: La pièce dans le projet (logique pure)

**Files:** Modify `piece.js`, `projet.js`, `modele.js`, `execution.js`, `memoire.js`, `demo.js`, `recettes/modele.js` ; Rewrite `front/tests/atelier-piece.test.mjs`

**Interfaces — Produces:**
- `etat().piece: PieceProjet | null` ; `projet.poserPiece(p)`, `projet.retirerPiece()`, `projet.reglerPose(patch, plateau)` (met `z0` à `null`), `projet.confirmerHauteur(z0)` ; tous annulables
- `construireRequete` ajoute `piece` ; `etatBoutons({..., hauteurManquante, essaiRequis})` → raisons `Set the part height first`, `Run a successful dry run first` (Run seulement)
- `signatureProjet(etat) -> string` pour savoir si l'essai réussi vaut encore
- `peutEntrer({aUnePiece})` inchangé
- Anciens éléments `forme: "piece"` ignorés à la restauration

- [ ] Tests : pose modifiée efface `z0` ; Ctrl+Z restaure pièce et `z0` ensemble ; mémoire et recette aller-retour ; `essaiRequis` redevient vrai après toute modification ; restauration d'un vieux cordon `piece` sans erreur.
- [ ] Implémenter ; tests verts ; commit `feat(atelier): la pièce devient un objet du projet`.

### Task 5: Pièce sur le plateau et réglage de hauteur

**Files:** Create `relief-plateau.js`, `reglage-hauteur.js` ; Modify `piece-panneau.js`, `panneau.js`, `canvas.js`, `barre.js`, `atelier.js`, `atelier.css` ; Tests `atelier-piece.test.mjs`

**Interfaces — Produces:** `couleurHauteur(h, max) -> [r,g,b]` ; `celluleVersPlateau(grille, i, j, pose)` ; `z0DepuisDefaut(z_plateau_aiguille, hauteur_max) -> number | null`

- [ ] Tests purs de ces trois fonctions (pose à 90° sans miroir ; défaut absent → `null`).
- [ ] Implémenter : `Place on table` (centre du plateau) ; image du relief sous la grille, contour ; panneau **Part** (nom, U, V, Angle, Safety margin, Remove part) ; **Set height** : case `Area clear`, `Go above the highest point` (`/api/aller-a`, `z_deplacement_mm: 0`), pavé Z seul, `Looks good: save height` (écrit `z0` et `z_plateau_aiguille = z0 + H_max` au Banc) ; si une valeur par défaut existe, bouton `Try last needle setting (Z …)` qui amène la pointe à cette hauteur **après** le point haut, sans confirmer ; refus de l'aperçu surlignés en rouge avec la raison ; champs `Dispense Z` / `Travel Z` et « Check with robot » masqués tant qu'une pièce est posée.
- [ ] Navigateur (copie isolée) : plan incliné, pose, hauteur, trait, Run grisé, essai à blanc, Run actif, déplacement → Run grisé.
- [ ] Tests verts ; commit `feat(atelier): pièce en relief sur le plateau et réglage de hauteur`.

### Task 6: Aperçu et dessin en 3D

**Files:** Modify `vue-piece.js`, `atelier.js`, `piece.js`, `saisie.js`

**Interfaces — Produces:** `plateauVers3d(u, v, h, pose, centre) -> [x,y,z]` et son inverse `point3dVersPlateau`

- [ ] Tests : aller-retour des deux fonctions à 0°, 37° et 90°.
- [ ] Implémenter : bascule `Table | 3D` quand une pièce est posée ; tracés de tous les éléments posés sur la pièce (hauteurs de `apercu`), refus en rouge ; outil Curve : un appui sur la pièce ajoute un point au brouillon (glisser = tourner) ; `Confirm path` inchangé.
- [ ] Navigateur, puis tests verts ; commit `feat(atelier): tracés en 3D et points ajoutés sur la pièce`.

### Task 7: Face cliquée → « Trace border »

**Files:** Modify `services/piece.py`, `api/piece.py`, `vue-piece.js`, `piece-panneau.js` ; Tests `test_piece.py`

**Interfaces — Produces:** `regions(piece, angle_max_deg=20) -> [{"id", "triangles", "bord": [[u,v]] | None}]` : triangles voisins tournés vers le haut (pente < 80°), liés sous `angle_max_deg` ; `bord` = boucle extérieure vue de dessus, en repère local. Renvoyé par l'import.

- [ ] Tests : plan incliné → une région inclinée avec bord 60 × 40 ; dôme → une région ; maillage ouvert → `bord: null`.
- [ ] Implémenter : clic sur une région = surlignage et `Trace border` (+ `Trace groove centerline` si face horizontale en anneau), qui crée un cordon libre ordinaire à la pose courante.
- [ ] Tests verts ; commit `feat(piece): bord d'une face inclinée ou courbe`.

### Task 8: Documentation, relecture, démonstration

- [ ] `BANC-A-TESTER.md` : cases **non cochées** (réglage de hauteur, écart mesuré en haut et en bas d'une pente, M7 à nombreux segments, franchissement, STOP puis Go home au-dessus de la pièce).
- [ ] `conformite/relief-dessin.md`, `REPRISE.md`, README ; ancienne conception marquée remplacée.
- [ ] Essai navigateur avec une pièce inclinée d'Alexis (lue localement, jamais commitée) ; relever refus et temps de calcul.
- [ ] Relecture indépendante de la branche, une passe de corrections, tests verts ; montrer à Alexis **avant** toute PR.
