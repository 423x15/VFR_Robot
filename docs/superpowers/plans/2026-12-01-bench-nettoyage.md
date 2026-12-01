# Chantier 1 — Nettoyage du Bench : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** Calibrer un coin depuis la page Calibration (avec les flèches), supprimer « Work area », rendre « Heights and speeds » lisible, préciser le libellé du réseau du PC.

**Architecture :** un composant « pavé de déplacement » (`manuel/pave.js`) qui réutilise `creerPilote` et `creerLiaison` (déjà testés) et sa propre logique d'autorisation pure ; monté dans la carte Calibration. La page Manuel **garde son pavé actuel** (il est mêlé au doseur, aux touches clavier et au suivi du stylet : le remplacer serait un risque de régression sans bénéfice pour ce chantier) ; la logique partagée est déjà dans `pilote.js` / `liaison.js`.

**Tech Stack :** JS natif (modules ES), `node --test` ; FastAPI/pytest (un seul libellé côté serveur).

**Spec :** `docs/superpowers/specs/2026-12-01-retours-salon-courbes-z3d-design.md` (section 6). Chantiers 2 et 3 : plans séparés.

## Global Constraints

- Tout texte visible est en **anglais** (règle permanente de `CLAUDE.md`) ; code, commentaires, tests et commits en français.
- Z+ fait descendre la pointe ; Z de déplacement < Z de dépôt (message de `validerHauteurs` inchangé : « The travel Z must be smaller than the dispense Z (Z+ lowers the tip). »).
- Aucun mouvement robot sans robot connecté **et** armé **et** case « Area clear » cochée **et** liaison WebSocket ouverte.
- Pas de nouvelle dépendance, pas de build. Tout se teste en simulation (`VFR_PIN=none python3 -m uvicorn main:app --app-dir webapp`, case « Simulation » du Start-up).
- La page Manuel ne change pas de comportement.
- Tests : `cd webapp && node --test "front/tests/*.test.mjs"` et `python3 -m pytest -q` (le test `test_ports_masque_les_ports_internes…` exige `pyserial`).

## Review Focus

- Pavé affiché alors que le robot est non connecté / non armé / « Area clear » décochée : touches désactivées et message qui dit pourquoi (`autorisationPave`).
- Liaison WebSocket fermée pendant l'enregistrement d'un coin : le JOG est arrêté, « Record corner » désactivé.
- Position illisible au moment d'enregistrer (`erreur`, `x_mm` absent, `NaN`, `null`) : message d'erreur, **aucun coin stocké** (`positionCoin`).
- Quitter la page (changer de sous-page) en tenant une flèche : le pavé arrête tout et ferme la liaison (`demonter`).
- Ancien signet `#/banc/zone` : tombe sur « Start-up », pas sur une page vide (`routeDepuisHash`).

---

## Task 0 : Branche

- [ ] **Step 1 :** depuis `master` propre : `git checkout -b feature/retours-bench` ; commiter la conception et ce plan (`git add docs/superpowers CLAUDE.md webapp/CLAUDE.md webapp/services/trajectoire.py webapp/services/robot.py webapp/services/recettes.py`, message `docs: conception retours salon, règle « tout en anglais », messages restés en français`).
- [ ] **Step 2 :** `node --test "front/tests/*.test.mjs"` et `python3 -m pytest -q` : noter l'état de départ (seul `test_ports_masque…` peut échouer si `pyserial` manque).

## Task 1 : Pavé de déplacement partagé

**Files :**
- Create : `webapp/front/js/pages/manuel/pave.js`
- Test : `webapp/front/tests/pave.test.mjs`
- Style : `webapp/front/public/css/` (réutiliser les classes `pad`, `pad-z`, `touche`, `seg`, `alerte` de la page Manuel ; n'ajouter du CSS que si le pavé n'est pas stylé hors de `.manuel`)

**Interfaces :**
- Produces (pur, testé) : `autorisationPave({ zoneLibre: boolean, etat: object|null, liaisonOuverte: boolean }) -> { ok: boolean, niveau: "ok"|"warn", texte: string }`. `etat` = `store.courant()` (`etat.robot.connecte`, `.arme`, `.simule`). Textes exacts, dans cet ordre de priorité : non connecté → `"Robot not connected: see Bench › Start-up."` ; non armé → `"Robot not armed: see Bench › Start-up."` ; case décochée → `"Tick the box to allow movements."` ; liaison fermée → `"Link closed: reconnect to move the robot."` ; simulé → ok avec `"Simulated robot: no real movement."` (niveau `warn`) ; sinon `"Movements allowed."` (niveau `ok`).
- Produces (DOM) : `monterPave(conteneur: HTMLElement, { store }) -> { position: () => {x_mm,y_mm,z_mm}|null, demonter: () => void }`. Affiche : case `Area clear, hand on the emergency stop`, message d'autorisation, flèches X/Y, flèches Z (`Z + (down)` / `Z − (up)`), vitesse (`Slow · 5 mm/s`, `Medium · 7 mm/s`, `Fast · 47 mm/s`, **Slow par défaut**), position XYZ en direct, bouton `Reconnect` si la liaison est fermée.
- Consumes : `creerPilote`, `creerLiaison` (mêmes arguments que dans `manuel.js`, sans doseur ni suivi : `getDebit: () => 0`, `onDebit` absent).

- [ ] **Step 1 : tests** (`pave.test.mjs`) : une assertion par ligne du tableau ci-dessus (état `null` → « not connected » ; connecté non armé ; armé, case décochée ; tout vrai mais `liaisonOuverte:false` ; simulé → `ok:true, niveau:"warn"` ; réel → `ok:true, niveau:"ok"`), plus : priorité (non connecté l'emporte sur case décochée).
- [ ] **Step 2 :** lancer, vérifier l'échec (module absent).
- [ ] **Step 3 :** implémenter `autorisationPave` (fonction pure exportée).
- [ ] **Step 4 :** implémenter `monterPave` en suivant `manuel.js` (création du pilote, liaison `/ws/manuel`, `pilote.activer(ok)` à chaque changement d'état/liaison/case, `pilote.toutArreter()` à la fermeture de la liaison et dans `demonter`, `liaison.fermer()` dans `demonter`, boutons désactivés si `!ok`). Z lent par défaut (`niveau = 0`).
- [ ] **Step 5 :** `node --test "front/tests/pave.test.mjs"` → PASS.
- [ ] **Step 6 :** commit `feat(front): pavé de déplacement réutilisable (autorisation pure testée)`.

## Task 2 : Calibration guidée par coin

**Files :**
- Modify : `webapp/front/js/pages/banc/calibration.js`
- Test : `webapp/front/tests/calibration.test.mjs`

**Interfaces :**
- Produces (pur) : `positionCoin(p: object|null|undefined) -> { xy: [number, number] } | { erreur: string }` ; `consigneCoin(nom: string) -> string` (`"Move the tip to the rear-left corner with the arrows, then press Record corner."`, idem `rear-right`, `front-left` ; nom inconnu → chaîne vide).
- Consumes : `monterPave` (Task 1).

- [ ] **Step 1 : tests** : `positionCoin({x_mm:1,y_mm:2,z_mm:3})` → `{xy:[1,2]}` ; `null`, `{}`, `{erreur:"x"}`, `{x_mm:NaN,y_mm:2}`, `{x_mm:1,y_mm:"2"}` → `{erreur}` dont le texte commence par `"Robot position unreadable"` ; `consigneCoin("arriere_gauche")` contient `rear-left` ; `consigneCoin("x")` vaut `""`.
- [ ] **Step 2 :** lancer, échec attendu.
- [ ] **Step 3 :** implémenter les deux fonctions (reprendre le test inline actuel de `calibration.js` : `p.erreur` ou X/Y non numériques).
- [ ] **Step 4 :** modifier `monter` : un clic sur « Rear-left corner » (etc.) ouvre sous la liste une étape (consigne, pavé monté par `monterPave`, boutons `Record corner` / `Cancel`) ; une seule étape ouverte à la fois ; `Record corner` lit `pave.position()` (repli : `/api/robot/position`), applique `positionCoin`, stocke et affiche `X … Y …`, ferme l'étape (le pavé est démonté) ; erreur → `montrer(message)` sans rien stocker ; `Cancel` ferme sans rien stocker. Remplacer le texte d'aide qui renvoie vers Manual. Garder le lien vers l'ancien assistant seulement s'il existe encore (sinon le supprimer ; vérifier `webapp/static/calibration.html`).
- [ ] **Step 5 :** le démontage de la page appelle `pave.demonter()` s'il est ouvert.
- [ ] **Step 6 :** tests node verts ; essai dans le navigateur en simulation : cocher « Simulation » au Start-up, armer, ouvrir Calibration, enregistrer les trois coins avec les flèches, « Apply calibration ».
- [ ] **Step 7 :** commit `feat(banc): calibration guidée, coins pris avec les flèches sur la même page`.

## Task 3 : Suppression de « Work area »

**Files :**
- Modify : `webapp/front/js/router.js`, `webapp/front/js/pages/banc/index.js`, `webapp/front/tests/router.test.mjs`, `webapp/front/tests/hauteurs.test.mjs`
- Delete : `webapp/front/js/pages/banc/zone.js`

- [ ] **Step 1 : tests** : dans `router.test.mjs`, remplacer les deux tests qui utilisent `zone` par `#/banc/hauteurs` ; ajouter `routeDepuisHash("#/banc/zone")` → `{ page: "banc", sous: null }` (ancien signet) et `SOUS_PAGES.banc` égal à `["miseenroute","calibration","hauteurs","reseau","acces"]`. Dans `hauteurs.test.mjs` supprimer l'import et les 3 tests `validerZone`.
- [ ] **Step 2 :** lancer, échec attendu.
- [ ] **Step 3 :** retirer `zone` de `SOUS_PAGES`, de `LIBELLES` et de `MODULES` ; `git rm zone.js`. Ne **pas** toucher à `cfg["limites"]` côté serveur (repli utilisé par `_repere` sans calibration) ni à `PUT /api/config` (accepte encore `limites`).
- [ ] **Step 4 :** vérifier qu'aucune référence ne subsiste (`grep -rn "zone.js\|Work area\|banc/zone" webapp/front docs/README.md docs/06-webapp-api.md`) et corriger les docs.
- [ ] **Step 5 :** tests node + pytest verts ; commit `refactor(banc): suppression de « Work area » (la calibration est la seule référence)`.

## Task 4 : « Heights and speeds » réorganisé

**Files :**
- Modify : `webapp/front/js/pages/banc/hauteurs.js`
- Test : `webapp/front/tests/hauteurs.test.mjs`

**Interfaces :**
- Produces (pur) : `zDepuisPosition(p: object|null) -> { z: number } | { erreur: string }` (même règle que le « Read Z » actuel : `p.erreur` ou `z_mm` non numérique → `{erreur: "Robot position unreadable: …"}`). `validerHauteurs`, `validerVitesseDeplacement`, `VITESSE_DEPLACEMENT_MAX` : inchangés.

- [ ] **Step 1 : tests** : `zDepuisPosition({z_mm: 12.5})` → `{z:12.5}` ; `null`, `{erreur:"x"}`, `{z_mm:"1"}`, `{}` → `{erreur}` commençant par `"Robot position unreadable"`.
- [ ] **Step 2 :** lancer, échec attendu.
- [ ] **Step 3 :** implémenter `zDepuisPosition` et l'utiliser pour « Read Z ».
- [ ] **Step 4 :** réorganiser l'écran en deux blocs sous un en-tête `Defaults` (« These values are the starting point for new drawings. You can change them for each recipe and each element in the Workshop. ») :
  - bloc `Travel (between elements)` : `Travel Z` (aide : « Tip height while moving between elements. Z+ lowers the tip, so this is the smaller value. »), `Travel speed` (aide : « Robot speed between elements: approach, Z moves, “Go home”. ») ;
  - bloc `Dispensing (new drawings)` : `Dispense Z` (aide : « Tip height while dispensing. »), `Default work speed` (aide : « Speed while dispensing a bead. »), `Dispense lead time` (aide actuelle conservée).
  - un bouton `Read from the robot` à côté de chacun des deux Z (remplit **seulement** le champ voisin, jamais enregistré tout seul).
  - supprimer le sélecteur « Height profile » grisé et sa colonne. Texte de sauvegarde inchangé.
- [ ] **Step 5 :** tests verts ; contrôle visuel (capture) en clair et en sombre ; commit `feat(banc): hauteurs et vitesses regroupées, valeurs par défaut expliquées`.

## Task 5 : Libellé du réseau au Start-up

**Files :** Modify : `webapp/services/preparation.py` (étape `reseau`, cas `ok`), Test : `webapp/tests/test_preparation.py`

- [ ] **Step 1 : test** : en cas `ok` le détail contient l'adresse du PC **et** celle du robot et le mot `robot network` (ex. `"This PC's address on the robot network: 192.168.200.250 (robot: 192.168.200.180). Same network: OK."`).
- [ ] **Step 2 :** lancer, échec attendu. **Step 3 :** modifier le message. **Step 4 :** `python3 -m pytest -q` vert ; commit `fix(startup): libellé du réseau du PC plus clair`.

## Task 6 : Documentation et passage final

- [ ] **Step 1 :** mettre à jour `docs/superpowers/REPRISE.md` (état : chantier 1 livré en simulation ; chantiers 2 et 3 à venir, liens vers la conception), `docs/superpowers/BANC-A-TESTER.md` (calibration avec les flèches sur le robot réel), `docs/06-webapp-api.md` / `docs/README.md` si « Work area » y figure, et le bloc « Mises à jour » de `webapp/CLAUDE.md`.
- [ ] **Step 2 :** suite complète : `node --test "front/tests/*.test.mjs"` et `python3 -m pytest -q`.
- [ ] **Step 3 :** lancer le serveur de simulation et **le montrer à Alexis avant d'ouvrir la PR** (règle du projet) ; parcours : Start-up (Simulation), Calibration (3 coins, Apply), Heights and speeds (lire, enregistrer, valeur invalide refusée), `#/banc/zone` → Start-up.
- [ ] **Step 4 :** commit `docs: chantier 1 (Bench) livré en simulation`.
