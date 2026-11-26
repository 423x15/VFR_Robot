# Exécution multi-éléments (plan 4) — plan d'implémentation

> **Pour les agents** : sous-compétence requise : `superpowers:executing-plans` (ou `subagent-driven-development`). Les étapes utilisent des cases `- [ ]`.

**Goal :** rendre actifs Lancer et Essai à blanc de l'Atelier : le serveur exécute la liste d'éléments (points, cordons) avec Z de déplacement entre éléments, en simulation d'abord.

**Architecture :** nouvelle route `POST /api/execution` qui lance en fond `executer_projet` (boucle sur les éléments, réutilise `executer_cordon` et un nouveau `executer_point`) ; même arrêt (`/api/stop`), mêmes événements SSE + `element`. Côté interface, un module pur construit la requête (tensions par point calculées avec `tensionA`) et décide de l'état des boutons ; le DOM de la barre du bas branche confirmation, case de sécurité, progression.

**Tech Stack :** FastAPI + pytest (robot/doseur factices et simulés) ; JS natif + `node --test`.

**Spec :** `docs/superpowers/specs/2026-11-26-execution-multi-elements-design.md` (contrat, déroulé, interface) · `docs/05-trace-cordon.md` · `docs/superpowers/BANC-A-TESTER.md` (liste des essais robot réel, à compléter, jamais exécutés ici).

## Global Constraints
- Français partout (messages d'erreur qui disent quoi vérifier). Aucune dépendance nouvelle.
- **Simulation seulement** : aucun essai avec le robot réel ; chaque point non prouvable en simulation va dans `docs/superpowers/BANC-A-TESTER.md`.
- Sur ce robot **Z+ descend** : `z_deplacement_mm < z_depot_mm` pour tout élément.
- Repère des éléments = repère du plateau (mm) ; la conversion vers le robot est celle de `executer_cordon` (calibration) — inchangée.
- `POST /api/trajectoire` et `executer_cordon` seul gardent **exactement** leur comportement (tests existants verts) ; ajouts par paramètres optionnels à valeur par défaut = ancien comportement.
- Règles de sécurité du doseur inchangées (suck-back, CH1/CH2, DI2) ; ARRÊT : doseur coupé en premier, puis R4.
- Commandes : `cd webapp && python3 -m pytest -q` ; `cd webapp && node --test "front/tests/*.test.mjs"`.

## Review Focus
- Élément hors plateau au milieu de la liste : refus de **toute** la liste avant le moindre mouvement (message avec n° d'élément).
- `z_deplacement_mm >= z_depot_mm` (ou négatif / non numérique) : refusé.
- Arrêt entre deux éléments, ou pendant un point : doseur coupé, plus aucun mouvement, jamais de `fin`.
- Erreur du doseur (défaut DI2, suck-back trop long) pendant un point : boucle interrompue, dosage coupé, message clair.
- Liste de 1 élément, liste vide, point seul, cordon à 2 points : fonctionnent ou sont refusés clairement.
- Essai à blanc : aucun `doser`/`retraire`, mêmes mouvements.
- Double clic sur Lancer : une seule exécution (409 sinon).
- Page quittée ou rechargée pendant l'exécution : l'exécution continue côté serveur et ARRÊT reste disponible ; au retour la barre affiche l'exécution en cours.

---

## Structure des fichiers
Modifiés : `webapp/services/robot.py` (+`deplacer_a`), `webapp/services/trajectoire.py` (+`executer_point`, `executer_projet`, extraction `_repere`, paramètre `retour_origine` de `executer_cordon`), `webapp/api/trajectoire.py` (+route `/execution`, événement `element`), `webapp/api/etat.py` (exécution multi-éléments visible dans l'état), `webapp/front/js/pages/atelier.js`, `atelier/barre.js`, `atelier/canvas.js`, `public/css/atelier.css`, docs.
Créés : `webapp/tests/test_execution_projet.py`, `webapp/front/js/pages/atelier/execution.js`, `webapp/front/tests/atelier-execution.test.mjs`.

---

### Task 1: Point de dosage et déplacement public du robot

**Files:** Modify `services/robot.py`, `services/trajectoire.py` · Test `tests/test_execution_projet.py`

**Interfaces — Produces :**
- `ServiceRobot.deplacer_a(x: float, y: float, z: float, vitesse_mm_s: float, z_en_dernier: bool) -> None` (délègue à `_deplacer_doucement`, repère robot).
- `executer_point(x, y, duree_s, debit_v, z_depot, z_deplacement, robot, doseur, cfg, stop_event, sans_dosage) -> None` (coordonnées déjà en repère robot ; lève `DefautDoseur`/`SuckbackEnCours` du doseur sans les avaler).

- [ ] **Step 1: tests** (robot et doseur factices qui enregistrent leurs appels dans une liste ordonnée) : `executer_point` normal → `["deplacer_a(x,y,z_dep, z_en_dernier=False)", "deplacer_a(x,y,z_depot, z_en_dernier=True)", "attendre_suckback", "regler_debit(3.0)", "doser(0.3)", "couper_dosage", "retraire(duree_retrait)", "deplacer_a(x,y,z_dep, z_en_dernier=False)"]` ; `sans_dosage=True` → seulement les 3 déplacements (aucun `doser`/`retraire`/`regler_debit`) ; `stop_event` déjà posé → aucun appel ; `stop_event` posé pendant l'attente de `doser` → `couper_dosage` appelé, pas de remontée de dépôt ni `retraire` ; un doseur qui lève `DefautDoseur` dans `doser` → `couper_dosage` appelé puis l'exception ressort.
- [ ] **Step 2:** lancer `python3 -m pytest tests/test_execution_projet.py -q` — attendu : échec (`executer_point` absent).
- [ ] **Step 3:** implémenter `deplacer_a` et `executer_point`. L'attente de `duree_s` se fait par `stop_event.wait(duree_s)` (réveil immédiat sur arrêt) ; le débit est réglé avant `doser`.
- [ ] **Step 4:** tests verts + suite complète. **Step 5:** commit `feat(execution): point de dosage et déplacement public du robot`.

### Task 2: Exécution de la liste d'éléments

**Files:** Modify `services/trajectoire.py` · Test `tests/test_execution_projet.py`

**Interfaces — Consumes :** `executer_point`, `ServiceRobot.deplacer_a`. **Produces :**
- `executer_cordon(..., retour_origine: bool = True)` : à `False`, ni `retour_position_initiale` ni `on_fin` ; **valeur par défaut = comportement actuel**.
- `executer_projet(elements: list[dict], z_deplacement_mm: float, robot, doseur, cfg, on_element, on_position, on_fin, on_erreur, stop_event, sans_dosage=False) -> None` ; `on_element(index:int, total:int, type:str)`.
- `valider_projet(elements, z_deplacement_mm, cfg) -> str | None` : message d'erreur ou `None` (appelée par la route **et** au début de `executer_projet`).

- [ ] **Step 1: tests** — `valider_projet` : liste vide → message ; `z_deplacement_mm` ≥ `z_depot_mm` d'un élément → message citant l'élément ; tension 11 V / négative → message ; durée de point 0 ou 100 s → message ; vitesse 0 ou 150 → message ; élément n° 3 hors plateau (calibration de test 320 × 300) → message « élément 3 … points n° … » ; tout valide → `None`. `executer_projet` avec robot/doseur factices : 3 éléments (cordon, point, cordon) → `on_element` appelé 3 fois dans l'ordre avec `total=3` ; entre deux éléments un `deplacer_a(…, z_deplacement, z_en_dernier=False)` ; **aucun** retour 0/0/0 entre éléments, **un seul** à la fin (après une remontée) ; `on_fin` une fois ; `sans_dosage=True` → aucun `doser` ; élément invalide → rien n'est appelé sur le robot et `on_erreur` une fois ; `stop_event` posé pendant l'élément 1 → pas d'élément 2, pas de `on_fin`, `on_erreur` appelé une seule fois ; `executer_cordon` en erreur (robot qui lève) → boucle interrompue, doseur coupé, `on_erreur` une fois, pas de `on_fin` ; `executer_cordon(..., retour_origine=True)` par défaut inchangé (tests existants verts).
- [ ] **Step 2:** lancer — attendu : échec.
- [ ] **Step 3:** extraire de `executer_cordon` la conversion de repère en `_repere(cfg, points_bruts) -> (vers_robot, vers_canvas) | message_erreur` **sans changer son comportement** ; implémenter `valider_projet` (vérification de tous les éléments avant tout mouvement), `executer_projet` (réglages par élément = `cfg` surchargé avec `vitesse_avance_mm_s` et `z_depot_mm` de l'élément), et le paramètre `retour_origine`.
- [ ] **Step 4:** tests verts + toute la suite (`test_trajectoire`, `test_suckback`, `test_revue_finale`…). **Step 5:** commit `feat(execution): exécution d'une liste d'éléments avec Z de déplacement`.

### Task 3: Route `POST /api/execution` et événements

**Files:** Modify `api/trajectoire.py`, `api/etat.py` · Test `tests/test_execution_projet.py` (TestClient)

**Interfaces — Produces :** `POST /api/execution` (corps du design) → `{ok:true}` ; 422 corps mal formé ou `valider_projet` ≠ None (message en clair) ; 403 robot non armé ; 409 déjà en cours ; 503 services absents. Événement SSE `{"type":"element","index","total","kind"}`. `GET /api/etat` : `robot.execution` = `"projet"` pendant l'exécution (pour que la page retrouve l'état au retour).

- [ ] **Step 1: tests** (`TestClient`, services factices injectés par `init_services`) : liste valide → 200 puis événement `fin` lu sur le flux ; corps avec point `[1]` → 422 ; Z de déplacement ≥ dépôt → 422 avec le message ; robot non armé → 403 ; deuxième POST pendant l'exécution → 409 ; `POST /api/stop` en cours → `erreur` « arrêt d'urgence », plus d'élément exécuté ; `GET /api/statut` `en_cours` vrai pendant, faux après ; `/api/trajectoire` inchangé (409 si une exécution multi-éléments est en cours, et réciproquement).
- [ ] **Step 2:** échec. **Step 3:** implémenter (modèles pydantic `ElementCordon`/`ElementPoint` avec bornes, `Field`), réutiliser `_en_cours`, `_stop_event`, la file SSE. **Step 4:** tests verts + suite complète. **Step 5:** commit `feat(execution): route POST /api/execution`.

### Task 4: Requête et état des boutons côté interface (logique pure)

**Files:** Create `front/js/pages/atelier/execution.js` · Test `front/tests/atelier-execution.test.mjs`

**Interfaces — Produces :**
- `construireRequete(etatProjet, { sansDosage }) -> {elements, z_deplacement_mm, sans_dosage}` : cordon `{type:"cordon", points: chemin, tensions: [V par point], vitesse_mm_s, z_depot_mm}` avec `tensions[i] = tensionA(profilEffectif, fraction d'arc au point i, longueur)` bornée 0–10 ; point `{type:"point", x, y, duree_s, debit_v, z_depot_mm}` ; réglages effectifs (héritage recette).
- `etatBoutons({ etatServeur, nbElements, zoneDegagee, enCours }) -> {lancer:{actif, raison}, essai:{actif, raison}}` : lancer exige robot connecté ET armé, doseur connecté, ≥ 1 élément, zone dégagée, rien en cours ; essai à blanc n'exige pas le doseur ; `raison` = phrase pour l'infobulle quand inactif.
- `libelleProgression({index,total,kind}) -> string` (`"Élément 3 / 7 · Cordon"`).

- [ ] **Step 1: tests** — cordon constant 3 V de 2 points → `tensions [3,3]` ; rampe 2→6 sur 3 points alignés (0, 50, 100 mm) → `[2,4,6]` ; sinus/perso bornés 0–10 ; un point hérite la durée/débit de la recette et prend ses valeurs propres sinon ; `z_deplacement_mm` = celui de la recette ; `sans_dosage` recopié ; `etatBoutons` : robot non armé → lancer inactif, raison contient « armé » ; zone non cochée → raison contient « zone » ; doseur déconnecté → lancer inactif **mais** essai actif ; 0 élément → les deux inactifs ; `enCours` → les deux inactifs ; `libelleProgression`.
- [ ] **Step 2:** échec. **Step 3:** implémenter. **Step 4:** verts. **Step 5:** commit `feat(atelier): requête d'exécution et état des boutons`.

### Task 5: Barre d'action branchée (Lancer, Essai à blanc, progression, verrou)

**Files:** Modify `front/js/pages/atelier/barre.js`, `atelier.js`, `canvas.js` (marqueur de l'élément en cours), `public/css/atelier.css`

- [ ] **Step 1:** dans la barre : case « Zone dégagée, main sur l'arrêt d'urgence » (44 px) ; **Essai à blanc** (envoie `construireRequete(..., {sansDosage:true})` à `POST /api/execution`) ; **Lancer** en deux temps (premier appui → « Confirmer le lancement », expire en 4 s, retour au libellé normal) ; infobulles = `raison` de `etatBoutons`. Enregistrer dans Recettes reste grisé.
- [ ] **Step 2:** progression : `EventSource("/api/events")` ouvert au lancement ; `element` → bandeau « Élément k / n · type » et mise en avant de l'élément dans la liste/canvas ; `pos` → position du robot ; `fin` → « Terminé » ; `erreur` → message (arrêt d'urgence, défaut, refus) dans l'`alerte` ; fermeture propre au démontage. Si la page est rouverte pendant une exécution (`etat.robot.execution === "projet"`), la barre l'affiche en cours (boutons inactifs, ARRÊT disponible).
- [ ] **Step 3:** verrou : pendant l'exécution les outils, la saisie du plateau et les champs du panneau sont inactifs (classe `.verrou`, `pointer-events:none` sur le plateau) ; un 409/422/403 s'affiche en clair sans verrouiller.
- [ ] **Step 4: vérif navigateur** (serveur + simulation, dans le volet puis Chrome) : dessiner 2 cordons + 2 points ; case décochée → boutons inactifs avec la raison ; essai à blanc : progression, robot qui bouge sur le plateau, fin ; Lancer : confirmation en deux temps, exécution, `fin` ; ARRÊT en cours : message, verrou levé ; élément hors plateau forcé par la console → refus affiché ; rechargement en cours d'exécution.
- [ ] **Step 5:** suites vertes ; commit `feat(atelier): Lancer et Essai à blanc, progression, verrou`.

### Task 6: Conformité, revue, documentation

**Files:** Modify `docs/superpowers/BANC-A-TESTER.md`, `docs/06-webapp-api.md`, `docs/05-trace-cordon.md`, `docs/superpowers/REPRISE.md`, `CLAUDE.md` ; Create `docs/superpowers/plans/2026-11-26-execution-multi-elements-conformite.md`

- [ ] **Step 1:** tableau de conformité : chaque ligne du design (contrat, déroulé, interface, refus) cochée seulement si **essayée** (test ou navigateur) ; sinon « non vérifié : banc » et ajoutée à `BANC-A-TESTER.md`.
- [ ] **Step 2:** revue finale par un sous-agent Opus (diff depuis le début du plan 4, Review Focus verbatim), **une seule passe de corrections** (test d'abord en échec).
- [ ] **Step 3:** documentation : routes (`docs/06`), pipeline multi-éléments (`docs/05`), `REPRISE.md` (plan 4 livré en simulation, suite = plan 5 Recettes), `CLAUDE.md` (ligne d'état). Suites complètes vertes ; commit ; push sur la branche du plan 4.
- [ ] **Step 4:** rendre à l'utilisateur le tableau d'écarts et le lien vers `BANC-A-TESTER.md`.
