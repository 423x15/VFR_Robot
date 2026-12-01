# Atelier simplifié — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Simplifier l'Atelier : 6 outils à gauche, panneau liste ↔ élément, courbes à un rayon par point, rayon commun du rectangle, assistant « Check with robot », annuler/rétablir global.

**Architecture:** Front JS natif sans build (`webapp/front/js/pages/atelier/`). La logique pure (courbe, projet, arrêts de l'assistant, historique) est testée par `node --test` ; le DOM (panneau, assistant, barre) est vérifié dans le navigateur en simulation. Serveur inchangé.

**Tech Stack:** modules ES natifs, `node --test` (Node ≥ 22), FastAPI (inchangé), pytest (doit rester vert).

**Spec:** `docs/superpowers/specs/2026-12-01-atelier-simplifie-design.md`

## Global Constraints
- Tout texte visible en **anglais** ; commentaires et docstrings en français.
- Aucun mouvement du robot sans appui explicite ; Échap = ARRÊT, jamais réassigné ; ARRÊT visible partout.
- Cibles tactiles ≥ 44 px ; boutons avec libellé visible = nom accessible (infobulle en `title`, pas à la place du libellé).
- Tests : `cd webapp && node --test "front/tests/*.test.mjs"` et `cd webapp && python3 -m pytest -q`, tous verts à chaque commit.
- Pas de nouvelle dépendance. Commits en français, avec la ligne `Co-Authored-By` de la session.

## Review Focus
1. **Ancienne recette / projet en `localStorage` avec points `lisse`, `type`, rayons > plafond** : s'ouvre, points convertis en `rayon_mm: 0`, rayons ramenés au plafond (Task 1, test `charger migre les courbes`).
2. **Rectangle modifié** (sommet déplacé seul, point ajouté/supprimé) : perd `modele`, rayons redeviennent individuels ; le panneau affiche alors la courbe (Task 2, test `rectangle déplacé perd son modèle`).
3. **Ctrl+Z pendant un glisser, un trait de pinceau, dans un champ texte, en démo** : un glisser = une étape ; champ texte = annulation native ; démo = rien (Task 3).
4. **Assistant sur un élément déplacé pendant l'assistant / élément supprimé (Ctrl+Z)** : arrêts recalculés ; élément disparu → assistant fermé sans erreur (Task 7, vérif navigateur).
5. **Robot non connecté / non armé / plateau non calibré** dans l'assistant : message clair, Go/Next/Previous grisés, rien n'est envoyé (Task 7, vérif navigateur ; serveur refuse déjà).

---

### Task 1: Courbes à un seul rayon par point (modèle + migration)

**Files:**
- Modify: `webapp/front/js/pages/atelier/courbe.js` (tout point = coin ; Bézier supprimé ; `RATIO_RACCORD = 0.5`)
- Modify: `webapp/front/js/pages/atelier/projet.js` (`charger` migre ; `reglerPointCle` sans `type` ; `basculerPointCle`, `ajouterPointCleAuRobot` supprimés ; points créés sans `type`)
- Modify: `webapp/front/js/pages/atelier/saisie.js:49`, `formes.js:55`, `modele.js` (poignées : plus de forme `lisse`, toutes `coin`)
- Test: `webapp/front/tests/atelier-courbe.test.mjs`, `atelier-projet.test.mjs`

**Interfaces:**
- Produces: `rayonMaxPoint(pointsCles, ferme, index) -> number` (0 pour une extrémité de courbe ouverte) ; `pointSurChemin(pointsCles, ferme, index) -> [u, v]` (milieu de l'arc si arrondi, sinon le sommet) ; `normaliserPointsCles(pointsCles, ferme) -> [{u, v, rayon_mm, z_mm?}]` (retire `type`, borne chaque rayon à `rayonMaxPoint`) — tous dans `courbe.js`.
- `projet.reglerPointCle(id, index, { rayon_mm })` (plus de `type`).

- [ ] **Step 1: Tests qui échouent** (`atelier-courbe.test.mjs`)
  - `point sans rayon = coin vif` : `echantillonnerCourbe([{u:0,v:0},{u:10,v:0},{u:10,v:10}], false)` contient `[10, 0]`.
  - `ancien point lisse traité comme coin` : même résultat avec `type: "lisse"` sur le point du milieu.
  - `rayonMaxPoint carré 10 mm angle droit = 5` : carré fermé de côté 10 → `rayonMaxPoint(..., 1)` ≈ 5 (50 % × 10 × tan 45°).
  - `pointSurChemin coin arrondi = milieu de l'arc` : coin (10,0) rayon 2 entre (0,0) et (10,10) → distance au centre de l'arc = 2, et le point appartient à `echantillonnerCourbe` (à 0,05 mm près).
  - `normaliserPointsCles` : `{type:"lisse", rayon_mm: 113.6}` sur un carré de 10 → `{u, v, rayon_mm: 5}` sans clé `type` ; `z_mm` conservé.
- [ ] **Step 2: Tests qui échouent** (`atelier-projet.test.mjs`)
  - `charger migre les courbes` : élément courbe avec points `lisse` / rayon 113.6 → après `charger`, aucun `type`, rayons ≤ plafond, `chemin` régénéré.
  - `reglerPointCle borne au plafond` : `rayon_mm: 999` sur un carré de 10 → 5.
- [ ] **Step 3: Lancer** `cd webapp && node --test front/tests/atelier-courbe.test.mjs front/tests/atelier-projet.test.mjs` → FAIL.
- [ ] **Step 4: Implémenter.** Dans `echantillonnerCourbe`, `tIn = entrant || sortant`, `tOut = sortant || entrant` pour tous les points (plus de bissectrice) : les tronçons deviennent droits ; garder la fonction Bézier n'est plus utile → tronçon = segment échantillonné. `charger` applique `normaliserPointsCles` + `recalculerChemin` à chaque courbe. `reglerPointCle` et la poignée `r<i>` bornent à `rayonMaxPoint`. Supprimer `basculerPointCle`, `ajouterPointCleAuRobot` et leurs tests ; adapter les tests existants qui attendaient un lissage.
- [ ] **Step 5: Lancer toute la suite front** → PASS.
- [ ] **Step 6: Commit** `feat(atelier): courbes à un seul rayon par point (Smooth supprimé, migration au chargement)`

### Task 2: Rectangle à rayon commun

**Files:**
- Modify: `webapp/front/js/pages/atelier/projet.js` (`reglerPointCle`, `deplacerPoignee` clés `r<i>` et index numérique, `insererPointCle`, `supprimerPointCle`)
- Test: `webapp/front/tests/atelier-projet.test.mjs`

**Interfaces:**
- Produces: `estRectangle(el) -> bool` exporté de `projet.js` (`params.modele === "rectangle"`), utilisé par le panneau (Task 6).

- [ ] **Step 1: Tests qui échouent**
  - `rayon d'un coin de rectangle = les 4` : rectangle 40×20 ; `reglerPointCle(id, 2, {rayon_mm: 6})` → les 4 `rayon_mm === 6`.
  - `poignée de rayon de rectangle = les 4` : `deplacerPoignee(id, "r0", …)` → 4 rayons égaux.
  - `rayon commun borné au plus petit plafond` : rectangle 40×6, rayon 50 → 4 rayons = `rayonMaxPoint` minimal (3).
  - `rectangle déplacé perd son modèle` : `deplacerPoignee(id, 1, u, v)` (sommet seul) → `params.modele` absent ; idem `insererPointCle`, `supprimerPointCle`.
  - `déplacer tout le rectangle garde son modèle` : `deplacer(id, 5, 5)` → `modele === "rectangle"`.
- [ ] **Step 2: Lancer** → FAIL. **Step 3: Implémenter** (rayon commun = min(demandé, min des plafonds des 4 coins)). **Step 4: Lancer la suite** → PASS.
- [ ] **Step 5: Commit** `feat(atelier): rectangle à rayon commun aux 4 coins`

### Task 3: Annuler / rétablir global

**Files:**
- Modify: `webapp/front/js/pages/atelier/projet.js` (historique dans `creerProjet`)
- Modify: `webapp/front/js/pages/atelier/saisie.js` (rappel `onGeste("debut"|"fin")` autour des rôles `elem`, `poignee`, `peinture`)
- Modify: `webapp/front/js/pages/atelier.js` (raccourcis, boutons ↶ ↷ dans la barre des modes, câblage `onGeste`)
- Test: `webapp/front/tests/atelier-projet.test.mjs`, `atelier-saisie.test.mjs`

**Interfaces:**
- Produces: `projet.annuler() -> bool`, `projet.retablir() -> bool`, `projet.peutAnnuler() -> bool`, `projet.peutRetablir() -> bool`, `projet.debutGeste()`, `projet.finGeste()`, `projet.viderHistorique()`.
- Une étape = instantané `{recette, elements}` pris **avant** un `changer` qui modifie `elements` ou `recette` ; une sélection seule n'en crée pas. Entre `debutGeste` et `finGeste`, seul le premier changement empile. Pile de 50 ; tout nouveau changement vide la pile « rétablir ». `charger` et `nouveau` vident l'historique **sauf** `nouveau` appelé par « Clear » qui doit rester annulable → `nouveau(recette, { annulable: true })`. Sélection après annuler : conservée si l'élément existe encore, sinon `null`.
- `annulerTrait` et `pileTraits` supprimés (« Undo stroke » = `annuler`). `debutTrait`/`finTrait` appellent `debutGeste`/`finGeste`.
- Saisie : `creerSaisie({ …, onGeste = () => {} })`.

- [ ] **Step 1: Tests qui échouent** (`atelier-projet.test.mjs`)
  - `annuler un ajout puis rétablir` ; `annuler une suppression` ; `tout effacer annulable` (`nouveau(r, {annulable:true})` puis `annuler` → éléments revenus).
  - `un glisser = une étape` : `debutGeste`, 10 × `deplacer`, `finGeste`, `annuler` → position initiale.
  - `un trait de pinceau = une étape` : `debutTrait`, 3 × `poserTrait`, `finTrait`, `annuler` → `profil` d'avant.
  - `sélection seule ne crée pas d'étape` : `selectionner` puis `peutAnnuler() === false` sur projet vide.
  - `nouveau changement vide rétablir` ; `pile limitée à 50`.
  - `charger vide l'historique`.
- [ ] **Step 2: Test qui échoue** (`atelier-saisie.test.mjs`) : `glisser un élément appelle onGeste debut puis fin` (pointer down sur cible, move > seuil, up).
- [ ] **Step 3: Lancer** → FAIL. **Step 4: Implémenter.** **Step 5: Lancer** → PASS.
- [ ] **Step 6: Câbler dans `atelier.js`** : `keydown` — Ctrl/Cmd+Z = annuler, Ctrl/Cmd+Maj+Z et Ctrl+Y = rétablir ; ignoré si `saisieTexte(e)`, démo, verrou (exécution) ou brouillon en cours (alors Ctrl+Z = « Undo point » du brouillon de courbe, sinon rien). Boutons `↶ Undo` / `↷ Redo` (libellés visibles, `aria-label` « Undo » / « Redo », `title` avec le raccourci) dans `.modes`, désactivés selon `peutAnnuler`/`peutRetablir`. « Clear » de la démo garde `nouveau` non annulable (rien du prospect n'est mémorisé).
- [ ] **Step 7: Commit** `feat(atelier): annuler / rétablir global (Ctrl+Z, Ctrl+Maj+Z)`

### Task 4: Barre de gauche réduite, menu Shape, pinceau sans outil

**Files:**
- Modify: `webapp/front/js/pages/atelier/saisie.js` (`OUTILS` sans `pinceau`/`hauteur` ; `TOUCHES` sans `KeyB`/`KeyH` ; `onHauteur`/`onStation`/`onBasculer`/`ajouterPointCleBrouillon` supprimés ; drapeau `s.peinture`)
- Modify: `webapp/front/js/pages/atelier.js` (`SECTIONS`, menu Shape, palette du pinceau retirée de la colonne)
- Modify: `webapp/front/public/` CSS de l'Atelier (classe du sous-menu)
- Test: `webapp/front/tests/atelier-saisie.test.mjs`

**Interfaces:**
- Produces: `s.peinture: boolean` — vrai : tout pointeur non tactile posé sur le plateau peint l'élément **sélectionné** (`onPeindre` avec `id = s.selection`), ne sélectionne ni ne déplace rien ; `s.choisirOutil` remet `s.peinture = false`.
- Produces: `onPointCle(id, index)` — appui bref sur un point clé (remplace `onBasculer`) ; l'Atelier garde `pointChoisi = {id, index}` (Task 6).
- Barre : `Select V · Dot P · Bead C · Curve U · Line L · Shape ▸`. « Shape ▸ » déplie sous lui 4 boutons (Rectangle R, Circle O, Spiral S, Sine wave N) ; son libellé = dernière forme choisie (`Rectangle ▸` …) ; un appui sur le bouton principal choisit cette dernière forme **et** déplie/replie la liste. « Bead » a `title="Freehand bead"`. Import supprimé. Demo mode inchangé.

- [ ] **Step 1: Tests qui échouent** : `KeyB et KeyH ne choisissent aucun outil` ; `en peinture, un appui peint la sélection sans la changer` ; `appui bref sur un point clé appelle onPointCle` ; `choisirOutil coupe la peinture`.
- [ ] **Step 2: Lancer** → FAIL. **Step 3: Implémenter** et supprimer les tests des outils retirés. **Step 4: Lancer** → PASS.
- [ ] **Step 5: Commit** `feat(atelier): barre d'outils réduite (menu Shape), pinceau et hauteur hors des outils`

### Task 5: Arrêts de l'assistant (logique pure) + pavé Z seul

**Files:**
- Create: `webapp/front/js/pages/atelier/assistant-z.js` (fonction pure ici ; DOM en Task 7)
- Modify: `webapp/front/js/pages/manuel/pave.js` (option `{ axes: "z" }`)
- Test: `webapp/front/tests/atelier-assistant.test.mjs` (nouveau), `pave.test.mjs`

**Interfaces:**
- Produces: `arretsAssistant(element) -> [{ u, v, f, ref, z }]` — `ref` : `{ index }` (courbe), `{ f }` (autres cordons), `{ point: true }` (Dot) ; `z` = Z déjà enregistré à cet arrêt ou `null`. `PAS_ARRET_MM = 50`.
- Produces: `enregistrerZ(projet, element, arret, z_mm)` — courbe : `marquerZ(id, {index}, z)` ; cordon : `marquerZ(id, {f}, z)` ; Dot : `modifierElement(id, {z_depot_mm: z})`.
- Produces: `monterPave(conteneur, { store, axes = "xyz" })` ; avec `"z"` : pas de flèches XY, deux touches pleine largeur `▲ Up` (Z−) / `▼ Down` (Z+), vitesses `Slow` (niveau 0) / `Fast` (niveau 2) seulement ; reste identique (case Area clear, autorisation, position).

- [ ] **Step 1: Tests qui échouent** (`atelier-assistant.test.mjs`)
  - `rectangle 40×20 sans arrondi : 4 arrêts aux sommets, dans l'ordre des points`.
  - `rectangle arrondi : arrêts au milieu des arcs` (= `pointSurChemin`).
  - `ligne : 2 arrêts f=0 et f=1`.
  - `cercle : 4 arrêts à f = 0, .25, .5, .75`.
  - `cordon libre de 230 mm : début, fin et arrêts réguliers` → 6 arrêts (230/50 arrondi au-dessus = 5 intervalles), f régulièrement espacés.
  - `Dot : 1 arrêt` ; `z repris d'un z_mm existant` ; `enregistrerZ courbe / cordon / point`.
- [ ] **Step 2: Test qui échoue** (`pave.test.mjs`) : si le module expose une fonction pure des niveaux, `niveauxPave("z")` → `[["Slow",5],["Fast",47]]` ; sinon tester via le DOM n'est pas requis (vérif navigateur Task 7).
- [ ] **Step 3: Lancer** → FAIL. **Step 4: Implémenter.** **Step 5: Lancer** → PASS.
- [ ] **Step 6: Commit** `feat(atelier): arrêts de l'assistant de hauteur et pavé Z seul`

### Task 6: Panneau de droite liste ↔ élément

**Files:**
- Modify (réécriture large): `webapp/front/js/pages/atelier/panneau.js`
- Modify: `webapp/front/js/pages/atelier.js` (câblage), CSS de l'Atelier
- Test: navigateur (DOM) ; `node --test` doit rester vert

**Interfaces:**
- `monterPanneau(racine, { projet, pinceau, getPeinture, onPeinture(bool), getPointChoisi, onPointChoisi(index|null), getMisEnAvant, onAssistant(id), onNoeud, lireZRobot })` → `{ rendre }`.
- Vue liste (`selection === null`) : lignes compactes (numéro glissable, nom via `resumes()`, durée) ; section **Recipe** repliée (ligne résumé `Speed · Z · Flow`, ▸ déplie les champs actuels + boutons Robot Z de Travel/Dispense Z). Vue élément : `‹ Back` (désélectionne), titre `N · Rectangle|Curve|Line…` ; sections :
  - **FLOW** : graphe ; bouton `Paint` (bascule, `aria-pressed`) ; si actif : Flow V, Size mm, Hardness %, Strength %, case Eraser, alignés en grille 2 colonnes ; `Constant [V]` ; menu `Presets ▾` (Ramp, Sine → champs actuels). Texte d'aide du pinceau → `title`.
  - **HEIGHT** : résumé (`Z 50 mm everywhere` ou `Z 46.8–47.5 mm · 4 points`), mini-profil (le SVG de `apprentissage.js`, déplacé), `Check with robot` (primaire + ligne « Check placement and height with the robot » si `getMisEnAvant() === id`), `Clear heights` si des Z existent.
  - **SHAPE** : rectangle (`estRectangle`) → `Corner radius` ; sinusoïde → Amplitude, Periods ; courbe → Open | Closed, puis `Point i / n` avec Radius, Add point after, Delete si `getPointChoisi()` sinon « Tap a point on the table to edit it ».
  - Ligne grise `Defaults: 20 mm/s · Z 50 · 3.0 V ▸ Edit` (déplie Speed, Dispense Z, Flow/Duration avec pastille « hérité », **sans** bouton Robot Z) ; `Move up · Move down · Delete`.
- Atelier : `misEnAvant` = id du dernier élément créé (validation d'un brouillon) ; effacé quand la sélection change ou à l'ouverture de l'assistant. Retirer la palette du pinceau de la colonne de gauche.

- [ ] **Step 1: Implémenter** le panneau et le câblage ; supprimer les longs `p.hint` (→ `title`).
- [ ] **Step 2: Lancer** `node --test "front/tests/*.test.mjs"` → PASS.
- [ ] **Step 3: Vérifier dans le navigateur** (serveur de simulation, voir Task 8) : liste → élément → Back ; Paint peint ; rectangle : un rayon ; courbe : appui sur un point → ses réglages ; aucun défilement nécessaire pour Flow + Height + Shape sur 1366×768.
- [ ] **Step 4: Commit** `feat(atelier): panneau de droite liste / élément, pinceau et réglages par défaut repliés`

### Task 7: Assistant « Check with robot » (DOM) et retrait de l'ancien panneau Robot

**Files:**
- Modify: `webapp/front/js/pages/atelier/assistant-z.js` (ajout `monterAssistant`)
- Delete: `webapp/front/js/pages/atelier/apprentissage.js`
- Modify: `webapp/front/js/pages/atelier.js` (retirer `station`, `onHauteur`, actions de l'ancien panneau ; ouvrir l'assistant), `canvas.js` (retirer l'affichage outil Height ; anneau sur l'arrêt courant + étiquettes `Z …` des arrêts enregistrés)
- Test: `node --test` vert ; navigateur

**Interfaces:**
- `monterAssistant(conteneur, { store, appeler, projet, id, onArret(i), onFermer })` → `{ demonter() }`. Remplace le contenu du panneau tant qu'il est ouvert.
- En-tête `Check with robot · <nom>` + `✕ Close` ; `Point i / n` ; `‹ Previous` / `Next ›` (amènent le robot : `POST /api/aller-a {u, v, z_deplacement_mm}`) ; `Go to point` (même appel, point courant) ; `monterPave(…, { axes: "z" })` ; `Save Z here` (Z de `pave.position()` sinon `GET /api/robot/position`, via `zDepuisPosition`) → `enregistrerZ`, puis Next en primaire ; mini-profil ; message d'erreur serveur affiché tel quel.
- Arrêts relus à chaque rendu (`arretsAssistant` de l'élément courant) ; élément absent → `onFermer()`. Index courant borné au nombre d'arrêts.
- Garde : Go/Next/Previous désactivés si `store.courant().robot` non connecté / non armé ou plateau non calibré (`getCalibre`), avec la raison.

- [ ] **Step 1: Implémenter** ; supprimer `apprentissage.js`, les imports et le code mort (`positionStation`, `lirePositionRobot` gardé seulement s'il sert, `fractionDepuisClic` si inutilisé, tests associés).
- [ ] **Step 2: Lancer** `node --test` → PASS ; `grep -rn "apprentissage\|hauteur\" \|Add point at robot\|Mark robot" webapp/front/js` → rien.
- [ ] **Step 3: Vérifier dans le navigateur** le scénario du téléphone (Task 8, étape 3).
- [ ] **Step 4: Commit** `feat(atelier): assistant Check with robot (point par point, Z seul), ancien panneau Robot retiré`

### Task 8: Vérification complète, documentation, relecture

**Files:**
- Modify: `docs/superpowers/REPRISE.md`, `docs/superpowers/CORRECTIONS-A-FAIRE.md` (cocher), `docs/superpowers/BANC-A-TESTER.md` (assistant au robot réel), `webapp/CLAUDE.md` (mise à jour du 2026-12-01)

- [ ] **Step 1:** `cd webapp && node --test "front/tests/*.test.mjs"` et `python3 -m pytest -q` → tout PASS.
- [ ] **Step 2:** Sauvegarder `webapp/config.json`, lancer `VFR_PIN=none python3 -m uvicorn main:app --app-dir webapp --port 8000` (via `.claude/launch.json`), connecter robot et doseur simulés.
- [ ] **Step 3: Scénario téléphone** : Shape ▸ Rectangle → tracer → la vue élément s'ouvre, `Check with robot` mis en avant → Corner radius 6 (4 coins arrondis, poignée = 4) → Check with robot : Go, Down ×, Save Z, Next ×3, Close → profil de Z visible → Ctrl+Z annule le dernier Z, Ctrl+Maj+Z le rétablit → Delete puis Ctrl+Z le ramène → Essai à blanc OK. Capture d'écran.
- [ ] **Step 4:** Ancienne courbe lisse en `localStorage` → s'ouvre en coins vifs. Console sans erreur.
- [ ] **Step 5:** Relire le diff pour toute chaîne française visible (accents, mots français entre guillemets hors commentaires).
- [ ] **Step 6:** Restaurer `config.json` ; mettre à jour les docs ; commit `docs: Atelier simplifié livré en simulation`.
