# Remplissage d'une forme fermée — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** une case « Fill » sur toute forme fermée de l'Atelier, qui couvre la zone de lignes en zigzag à demi-tours arrondis, avec trous automatiques, envoyée au robot comme des cordons ordinaires.

**Architecture :** un module pur `atelier/remplissage.js` calcule les passes (géométrie seule). Le modèle stocke `remplissage` sur l'élément ; le projet sait trouver les trous et met le calcul en cache ; la requête d'exécution déplie une forme remplie en contour + passes (`chemin_exact`, `numero`). Le serveur ne génère rien : il saute le lissage des passes et cite le numéro de la forme dans ses messages.

**Tech Stack :** JS natif (modules ES, sans build, `node --test`), Python 3.10+/FastAPI/pytest.

**Spec :** `docs/superpowers/specs/2026-12-08-remplissage-design.md`

## Global Constraints
- Aucune dépendance nouvelle (ni JS ni Python).
- Texte visible en anglais ; commentaires, docstrings, docs et commits en français. Glossaire : Bead, Fill, Spacing.
- `remplissage = { motif: "zigzag", ecart_mm, angle_deg, contour }` ; départ `{ motif: "zigzag", ecart_mm: 2, angle_deg: 0, contour: true }` ; `ecart_mm` borné 1 à 20 ; `angle_deg` ramené à [0, 180).
- Débit et hauteur des passes = débit de base (`reglagesEffectifs(e).debit_v`) et `hauteur_mm` de la forme, constants ; profil et `hauteurs_mm` ne s'appliquent qu'au contour.
- Retrait depuis les bords : extérieur `ecart/2` si `contour: false`, `ecart` si `contour: true` ; bord d'un trou toujours `ecart`.
- Le bord d'un trou reste un cordon dosé (pas d'état « sans colle »).
- Process du dépôt : branche `feature/remplissage` depuis `master` à jour, test d'abord, un commit par tâche.

## Review Focus
- Forme qui se recoupe (contour d'image torturé, courbe dessinée en 8) : refus avec « This shape crosses itself: it cannot be filled. », jamais de passes absurdes. → test Task 1.
- Zone plus étroite que deux retraits (bande de 1,5 mm à 2 mm d'écartement) : aucune passe, résumé « Too small to fill at this spacing », pas de cordon vide envoyé. → tests Task 1 et Task 4.
- Forme en U ou avec trou : deux passes séparées (montée/descente entre elles), jamais un demi-tour qui traverse le vide ou le trou. → test Task 1.
- Projet ancien (recette, mémoire locale) sans `remplissage` : se charge et s'exécute comme avant. → test Task 2.
- Forme remplie déplacée hors d'un trou, ou trou supprimé : le remplissage suit (cache invalidé). → test Task 2.

---

### Task 1 : géométrie du remplissage (module pur)

**Files :**
- Create : `webapp/front/js/pages/atelier/remplissage.js`
- Test : `webapp/front/tests/atelier-remplissage.test.mjs`

**Interfaces :**
- Produces :
  - `REMPLISSAGE_DEFAUT` = `{ motif: "zigzag", ecart_mm: 2, angle_deg: 0, contour: true }`
  - `normaliserRemplissage(r: object|null): object|null` (bornes ci-dessus ; null reste null)
  - `estFerme(element): boolean` : cordon dont `forme` est `cercle`, ou `courbe` avec `params.ferme`, ou dont le premier et le dernier point du `chemin` sont à ≤ 0,5 mm (contours d'image)
  - `seRecoupe(polygone: [u,v][]): boolean`
  - `passesRemplissage(polygone, trous: [u,v][][], reglages): { passes: [u,v][][], erreur: string|null }` — `erreur` ∈ `null`, `"This shape crosses itself: it cannot be filled."`, `"Too small to fill at this spacing"`

- [ ] **Step 1 : tests en échec**

```js
test("carré 20 × 20, écart 2, contour tracé : une seule passe, lignes à 2 mm du bord, demi-tours arrondis", () => {
  const carre = [[0,0],[20,0],[20,20],[0,20]];
  const { passes, erreur } = passesRemplissage(carre, [], { ...REMPLISSAGE_DEFAUT });
  assert.equal(erreur, null); assert.equal(passes.length, 1);
  const p = passes[0], vs = p.map((q) => q[1]), us = p.map((q) => q[0]);
  assert.ok(Math.min(...vs) >= 2 - 1e-6 && Math.max(...vs) <= 18 + 1e-6);
  assert.ok(Math.min(...us) >= 2 - 1.0 - 1e-6 && Math.max(...us) <= 18 + 1.0 + 1e-6);   // demi-tour : déborde de r = écart/2
  assert.ok(angleMaxDeg(p) < 110);                    // jamais de coin vif (coupure M7)
});
test("sans contour : retrait d'un demi-écart", () => {
  const vs = passesRemplissage(carre, [], { ...REMPLISSAGE_DEFAUT, contour: false }).passes.flat().map((q) => q[1]);
  assert.ok(Math.abs(Math.min(...vs) - 1) < 1e-6 && Math.abs(Math.max(...vs) - 19) < 1e-6);
});
test("angle 90° : les lignes deviennent verticales", () => {
  // les segments de plus de 5 mm de chaque passe ont |Δu| < 1e-6
});
test("anneau (trou au centre) : aucun point à moins d'un écart du trou, au moins deux passes ou contournement", () => {
  // carré 40×40, trou carré 10..30 ; chaque point de chaque passe à distance ≥ 2 - 1e-6 du bord du trou (sauf bulles de
  // demi-tour : ≥ 1) et hors du trou
});
test("forme en U : jamais de demi-tour qui traverse le vide entre les branches", () => {
  // U : [[0,0],[30,0],[30,30],[20,30],[20,10],[10,10],[10,30],[0,30]] ; tout point de toute passe est dans le polygone
});
test("bande trop étroite : aucune passe, erreur Too small", () => {
  assert.equal(passesRemplissage([[0,0],[50,0],[50,1.5],[0,1.5]], [], REMPLISSAGE_DEFAUT).erreur, "Too small to fill at this spacing");
});
test("forme en 8 : refus « crosses itself »", () => {
  assert.equal(passesRemplissage([[0,0],[10,10],[10,0],[0,10]], [], REMPLISSAGE_DEFAUT).erreur, "This shape crosses itself: it cannot be filled.");
});
test("estFerme : cercle, courbe fermée, contour d'image fermé ; pas une ligne ni une courbe ouverte", () => {
  assert.equal(estFerme({ type: "cordon", forme: "cercle", chemin: [[0,0],[1,1]], params: {} }), true);
  assert.equal(estFerme({ type: "cordon", forme: "courbe", chemin: [[0,0],[5,0],[5,5]], params: { ferme: true } }), true);
  assert.equal(estFerme({ type: "cordon", forme: "libre", chemin: [[0,0],[10,0],[10,10],[0.3,0.2]], params: {} }), true);
  assert.equal(estFerme({ type: "cordon", forme: "ligne", chemin: [[0,0],[10,0]], params: {} }), false);
  assert.equal(estFerme({ type: "cordon", forme: "courbe", chemin: [[0,0],[5,0],[5,5]], params: { ferme: false } }), false);
  assert.equal(estFerme({ type: "point", x: 1, y: 1 }), false);
});
test("normaliserRemplissage : écart borné 1..20, angle ramené dans [0,180), null reste null", () => {
  assert.deepEqual(normaliserRemplissage({ ...REMPLISSAGE_DEFAUT, ecart_mm: 0.2, angle_deg: 270 }), { ...REMPLISSAGE_DEFAUT, ecart_mm: 1, angle_deg: 90 });
});
```
(`angleMaxDeg` : helper de test, plus grand angle entre deux segments consécutifs.)

- [ ] **Step 2 : `node --test front/tests/atelier-remplissage.test.mjs`** → échec (module absent).

- [ ] **Step 3 : implémenter `remplissage.js`.** Algorithme (non déterminé par les tests) :
  1. `seRecoupe` : test d'intersection de toute paire d'arêtes non voisines (O(n²), polygones de quelques centaines de points).
  2. Tourner polygone et trous de `−angle_deg` ; lignes horizontales `v = vmin + ecart/2 + k·ecart`.
  3. Sur chaque ligne : intervalles intérieurs par pair-impair sur toutes les arêtes (extérieur + trous), puis retirer, pour chaque arête, l'intervalle de la ligne à moins de `d` de l'arête (`d` = retrait de la contrainte globale selon extérieur/trou). Cet ensemble est convexe (capsule ∩ droite) : point le plus proche par projection, puis bornes par dichotomie sur la distance point-segment. Écarter les morceaux de moins de 0,5 mm.
  4. Chaînage glouton en allers-retours : depuis la fin d'un segment, sur la ligne suivante, le segment non utilisé dont l'extrémité proche est la plus proche ; raccord `P→Q` = `P + t(Q−P) + s·(ecart/2)·sin(πt)·x̂`, `t∈[0,1]`, échantillonné tous les 0,2 mm, `s` = côté du demi-tour ; raccord valide si tous ses points sont dans la zone (dans l'extérieur, hors des trous) — sinon fin de passe, la suivante repart de la plus basse ligne restante.
  5. Lignes échantillonnées tous les 1 mm (le serveur ne ré-échantillonne pas ces passes) ; rotation inverse.

- [ ] **Step 4 :** tests du fichier au vert, puis `node --test "front/tests/*.test.mjs"` au vert.
- [ ] **Step 5 : commit** `feat(atelier): géométrie du remplissage (zigzag, demi-tours arrondis, trous)`.

### Task 2 : modèle et projet (réglage, trous, cache, durée)

**Files :**
- Modify : `webapp/front/js/pages/atelier/projet.js` (BORNES_ELEMENT, méthodes), `webapp/front/js/pages/atelier/modele.js` (`dureeElement`, `dureeEstimee`, `resumeElement`)
- Test : `webapp/front/tests/atelier-projet.test.mjs`, `webapp/front/tests/atelier-modele.test.mjs`

**Interfaces :**
- Consumes : Task 1.
- Produces :
  - `trousDe(element, elements): [u,v][][]` (dans `remplissage.js`) : chemins des autres éléments fermés entièrement dans `element`, sauf ceux contenus dans un autre de ces trous.
  - `parcoursRemplissage(element, elements): { passes, erreur }` (dans `remplissage.js`) : `{ passes: [], erreur: null }` si pas de `remplissage` ou forme non fermée ; cache interne `Map` clé = JSON(chemin, trous, réglages), taille bornée (200 entrées).
  - `projet.modifierRemplissage(id, patch: object|null)` : `null` retire ; sinon fusion avec l'existant ou `REMPLISSAGE_DEFAUT`, normalisée ; ignoré si la forme n'est pas fermée ; une étape d'annulation.
  - `projet.remplirSelection(actif: boolean): number` : applique/retire sur les formes fermées de `selectionnes()`, une seule étape d'annulation ; renvoie le nombre de formes changées.
  - `dureeElement(element, recette, elements = [])` : ajoute `Σ longueur(passes) / vitesse` ; `dureeEstimee(elements, …)` compte aussi une montée/descente par passe supplémentaire ; `resumeElement` ajoute `· filled, 2 mm` (ou `· too small to fill`).

- [ ] **Step 1 : tests en échec** : `modifierRemplissage` sur un rectangle (valeurs par défaut, puis `{ecart_mm: 3}` fusionné), ignoré sur une ligne ; `remplirSelection(true)` sur un groupe de 3 dont 1 ligne → 2 formes, un `annuler()` retire tout ; `trousDe` sur deux cercles concentriques et un troisième dans le petit (île) → seul le petit est trou du grand ; durée d'un carré rempli > durée du carré seul ; `sauvegarder` puis `restaurer` (`memoire.js`) garde `remplissage` ; projet chargé sans `remplissage` → `parcoursRemplissage` vide ; carré rempli autour d'un cercle, puis cercle déplacé hors du carré → les passes changent (cache invalidé).
- [ ] **Step 2 :** lancer → échec.
- [ ] **Step 3 :** implémenter (le champ `remplissage` passe par `BORNES_ELEMENT` avec `normaliserRemplissage`).
- [ ] **Step 4 :** `node --test "front/tests/*.test.mjs"` au vert.
- [ ] **Step 5 : commit** `feat(atelier): réglage Fill sur les formes fermées (modèle, trous, durée)`.

### Task 3 : serveur — passes sans lissage, numéro de la forme dans les messages

**Files :**
- Modify : `webapp/api/trajectoire.py` (`ElementCordon`, `ElementPoint`, messages de refus l. ~358 et ~381), `webapp/services/trajectoire.py` (`valider_projet` l. ~716, `executer_projet` l. ~814-826), `webapp/services/hauteurs.py` (`verifier_sous_deplacement` reçoit le numéro), `webapp/services/trajectoire_relief.py` si elle numérote les refus
- Test : `webapp/tests/test_execution_projet.py`

**Interfaces :**
- Produces (contrat `POST /api/execution`) : `ElementCordon.chemin_exact: bool = False` ; `ElementCordon.numero` et `ElementPoint.numero : int | None = Field(None, ge=1)`. Helper `numero_de(e: dict, k: int) -> int` (`e["numero"]` sinon `k`, 1-based) dans `services/trajectoire.py`, utilisé par tous les messages « element N: ».
- `chemin_exact: True` → `executer_cordon(..., deja_echantillonne=True)` et `simplification_tolerance_mm = TOLERANCE_PIECE_MM` (0,1) pour cet élément.

- [ ] **Step 1 : tests en échec** : un cordon `chemin_exact` est passé tel quel au robot simulé (mêmes points, pas de lissage : comparer aux points envoyés) ; un cordon ordinaire reste lissé (test existant) ; deux cordons avec `numero: 3` dont le second a un Z hors course → message commençant par `"element 3: "` ; sans `numero`, messages inchangés (tests existants).
- [ ] **Step 2 :** `cd webapp && python3 -m pytest -q tests/test_execution_projet.py` → échec.
- [ ] **Step 3 :** implémenter.
- [ ] **Step 4 :** `python3 -m pytest -q` (tout le dossier) au vert.
- [ ] **Step 5 : commit** `feat(execution): passes de remplissage exécutées sans lissage, numéro de la forme dans les messages`.

### Task 4 : requête d'exécution et progression

**Files :**
- Modify : `webapp/front/js/pages/atelier/execution.js`, `webapp/front/js/pages/atelier.js` (appel de `libelleProgression`)
- Test : `webapp/front/tests/atelier-execution.test.mjs`

**Interfaces :**
- Consumes : Task 2 (`parcoursRemplissage`), Task 3 (contrat).
- Produces : `construireRequete` déplie chaque forme remplie en : son contour (si `remplissage.contour`, tel qu'aujourd'hui, profil et hauteurs compris) puis une entrée par passe `{ type: "cordon", points, tensions: même debit_v partout, vitesse_mm_s, hauteur_mm, chemin_exact: true, numero }` ; tout élément envoyé porte `numero` (position dans la liste, 1-based). Une forme remplie « trop petite » n'envoie que son contour. `numerosEnvoyes(etatProjet): number[]` (même dépliage). `libelleProgression({ index, total, kind }, numeros = null)` → `Element ${numeros ? numeros[index] : index + 1} / ${total}` où `total` = nombre d'éléments de la liste.

- [ ] **Step 1 : tests en échec** : rectangle rempli contour coché → 1 + n entrées, la première sans `chemin_exact`, les suivantes `chemin_exact: true`, toutes `numero: 1` ; contour décoché → seulement les passes ; profil rampe sur la forme → passes à tension constante = `debit_v` de base ; `signatureProjet` change quand l'écartement change ; `libelleProgression({index: 3, total: 2, kind: "cordon"}, [1,1,1,2])` → `"Element 2 / 2 · …"`.
- [ ] **Step 2 :** lancer → échec. **Step 3 :** implémenter. **Step 4 :** `node --test "front/tests/*.test.mjs"` au vert.
- [ ] **Step 5 : commit** `feat(atelier): exécution d'une forme remplie (contour puis passes)`.

### Task 5 : interface (panneau, sélection multiple, plateau)

**Files :**
- Modify : `webapp/front/js/pages/atelier/panneau.js` (vue élément : section Fill ; barre de sélection : boutons Fill / No fill), `webapp/front/js/pages/atelier/canvas.js` (dessin des passes), `webapp/front/public/css/atelier.css`

**Interfaces :**
- Consumes : Task 2 (`modifierRemplissage`, `remplirSelection`, `parcoursRemplissage`, `estFerme`).
- Textes exacts (anglais) : section `Fill` ; case `Fill this shape` ; `Pattern` = `Lines` (seul choix, affiché) ; `Spacing` (mm, pas 0.1) avec sous-libellé `about one bead width: set it with a test` ; `Angle` (°) ; case `Trace the outline first` ; note `The fill uses the shape's base flow and height.` ; erreurs de Task 1 affichées sous la section. Barre de sélection : boutons `Fill` (title `Fill the closed shapes in the selection`) et `No fill`.
- Plateau : passes dessinées comme les cordons (`segmentsColores` à tension constante), classe `tr-rempl` un peu plus fine ; pas de poignées sur les passes ; un clic sur une passe sélectionne la forme (`data-id` de la forme).

- [ ] **Step 1 :** implémenter (rendu DOM : pas de test unitaire, la logique est couverte par Tasks 1-2).
- [ ] **Step 2 : vérifier dans le navigateur (preview `webapp`)** : rectangle → Fill → passes visibles, Spacing 3 → passes recalculées, Angle 45 ; cercle dans le rectangle → trou contourné, cercle coché Fill → rempli aussi ; sélection de 3 formes → Fill → toutes remplies, Cmd+Z → aucune ; forme en 8 → message ; console sans erreur.
- [ ] **Step 3 :** `node --test "front/tests/*.test.mjs"` au vert ; relire le diff pour du français visible.
- [ ] **Step 4 : commit** `feat(atelier): section Fill, Fill / No fill sur la sélection, passes sur le plateau`.

### Task 6 : documentation et essai au banc

**Files :**
- Modify : `docs/superpowers/BANC-A-TESTER.md` (section 2026-12-08 : carré 20 × 20 rempli à 1 puis 2 mm d'écartement, vitesse du Banc — demi-tours sans arrêt ni `FFFF`/erreur 22, lignes jointives ; anneau ; forme d'image remplie), `docs/06-webapp-api.md` (`chemin_exact`, `numero`), `docs/superpowers/REPRISE.md` (état).

- [ ] **Step 1 :** écrire. **Step 2 : commit** `docs: remplissage (API, essais au banc, reprise)`.

Ensuite (process du dépôt) : relecture du diff par un sous-agent (touche le robot et plusieurs fichiers), une passe de corrections, essai d'Alexis en simulation, PR avec vérifié / non vérifié, fusion sur son oui.
