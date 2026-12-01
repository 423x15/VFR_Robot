# Chantier 3 — Z par points et « Teach by robot » : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (ou subagent-driven-development). Steps use checkbox (`- [ ]`) syntax.

**Goal :** déposer sur une pièce réelle à Z variable : le robot sert d'instrument de mesure (il vient au-dessus d'un point, on descend, on valide le Z), et le Z est interpolé entre les points marqués.

**Architecture :** le chemin reste 2D (spec, option A). Le Z est une liste de **repères** `[fraction de la longueur, Z mm]`, rangée à deux endroits : sur les **points clés** d'une courbe (`points_cles[i].z_mm`, donc le Z suit le point quand on le déplace) ou, pour les autres cordons, dans `profil_z`. Une seule fonction pure (`reperesZ`, `zA`) les évalue ; le front envoie au serveur **un Z par point** (comme les tensions) ; le serveur trace alors en **petits segments droits** (pas d'arc M3) avec un Z par cible M7. Le robot est conduit avec le pavé de déplacement du chantier 1 ; un nouvel appel serveur « aller au-dessus de ce point » (**le stub `/robot/aller` est en 501 : il n'existait pas, contrairement à ce que disait la spec**) amène le robot à Z de déplacement.

**Tech Stack :** FastAPI/pytest (serveur), JS natif/`node --test` (front), simulateur `FauxJanomeEthernet`.

**Spec :** `docs/superpowers/specs/2026-12-01-retours-salon-courbes-z3d-design.md` (section 8) ; gestes visuels : `plans/2026-12-01-manipulation-directe.md`.

## Global Constraints
- Texte visible en **anglais** ; code, commentaires, tests, commits en français.
- **Z+ fait descendre la pointe** : tout Z de dépôt doit être **strictement supérieur** au Z de déplacement ; course Z `limites_robot.z` (0–100 mm par défaut).
- Sécurité inchangée : robot connecté et armé, `Area clear` cochée, STOP visible, rien ne bouge sans ces conditions ; aucun dosage pendant l'apprentissage ; le robot ne se déplace sans que l'opérateur l'ait demandé par un bouton.
- Un cordon sans repère Z se comporte **exactement comme aujourd'hui** (aucun champ nouveau obligatoire ; recettes anciennes intactes).
- **M7 avec un Z qui change n'a jamais été validé au robot réel** : c'est un essai à faire (`BANC-A-TESTER.md`) ; en cas de refus, le message d'erreur et les journaux existants s'appliquent, le dosage est coupé.
- Pas de dépendance nouvelle, pas de build.

## Review Focus
- Repère Z au niveau ou au-dessus du Z de déplacement (valeur plus petite ou égale) : refusé **avant** tout mouvement, côté serveur, avec le numéro de l'élément ; signalé aussi à l'écran.
- Un seul repère : Z constant sur tout le cordon (pas d'erreur, pas de `NaN`) ; repères hors ordre ou deux repères à la même fraction : tri et fusion, pas de division par zéro.
- « Go here » sans robot armé, case décochée, robot occupé, ou cible hors plateau / hors course : refusé avec un message clair, **le robot ne bouge pas**.
- Déplacer ou supprimer un point clé d'une courbe après marquage : le Z reste attaché aux autres points, jamais décalé sur un voisin.
- Cordon à Z variable lancé en essai à blanc et en réel : mêmes mouvements, même Z ; un cordon sans repère : requête identique à celle d'avant (pas de champ `z_mm`).

---

## Task 0 — Branche
- [ ] `git checkout -b feature/retours-z` depuis `feature/retours-courbes` ; état de départ des deux suites (328 / 306 attendus).

## Task 1 — Serveur : modèle et validation du Z par point
**Files :** `webapp/api/trajectoire.py`, `webapp/services/trajectoire.py` (`valider_projet`), tests `webapp/tests/test_execution_projet.py`
**Interfaces :** `ElementCordon.z_mm: list[float] | None = None` (une valeur par point de `points`) ; `valider_projet` refuse un cordon dont `z_mm` n'a pas la même longueur que `points`, contient une valeur non finie, hors course `limites_robot.z`, ou **≤ `z_deplacement_mm`**, avec le même format de message que l'existant (`element k: …`, en anglais).
- [ ] Tests : cordon sans `z_mm` → comportement inchangé ; `z_mm` valide → accepté ; longueur différente → 422 / message ; une valeur `≤ z_deplacement_mm` → message contenant `element 2:` et `travel Z` ; valeur hors course → refusée ; `NaN` → refusée.
- [ ] Implémenter ; commit `feat(serveur): Z par point d'un cordon (modèle et validation)`.

## Task 2 — Serveur : exécution avec un Z par point
**Files :** `webapp/services/trajectoire.py` (`executer_cordon`, `executer_projet`), `webapp/services/robot.py` (`executer_chemin`, `_tracer_segments`, `_tracer_continu`), tests `webapp/tests/test_trajectoire.py` / `test_service_robot.py`
**Interfaces :** `executer_cordon(..., z_par_point: list[float] | None = None)` ; `ServiceRobot.executer_chemin(..., z_mm: float | list[float])` accepte un Z par point du chemin simplifié ; `executer_projet` passe `e["z_mm"]` s'il existe.
- Le Z de chaque point du chemin ré-échantillonné/segmenté s'obtient par la même interpolation que les tensions (`interpoler_tensions`, utilisable pour toute valeur). **Avec un Z par point : `segmenter_chemin` ne produit que des lignes** (arcs désactivés : `angle_max_deg` ramené à 0 ou paramètre dédié) ; chaque cible M7 / chaque `ligne_a` reçoit son Z ; l'approche du premier point se fait à Z de déplacement puis descend à `z[0]` ; le retour monte à Z de déplacement.
- [ ] Tests (simulateur) : cordon de 3 points à Z `[10, 20, 30]` : toutes les cibles envoyées ont un Z dans `[10, 30]`, croissant ; aucun arc M3 ; début à Z de déplacement puis `z[0]` ; sans `z_mm` : cibles et arcs **identiques à avant** (comparer à un enregistrement fait avant la modification) ; essai à blanc : mêmes Z.
- [ ] Implémenter ; commit `feat(serveur): tracé à Z variable (segments droits, un Z par cible)`.

## Task 3 — Serveur : « aller au-dessus » d'un point
**Files :** `webapp/services/robot.py` (`ServiceRobot.aller_au_dessus`), `webapp/api/trajectoire.py` ou `api/robot.py` (route), tests
**Interfaces :** `ServiceRobot.aller_au_dessus(x: float, y: float, z: float, vitesse_mm_s: float) -> None` (repère robot, non bloquant, action de fond comme `retour_origine`, Z d'abord puis XY via `deplacer_a(..., z_en_dernier=False)`) ; `POST /api/aller-a` corps `{ "u": float, "v": float }` (repère plateau) → `{ "ok": true }` ; Z = Z de déplacement de la config ; vitesse = `vitesse_approche_mm_s`. Conversion plateau → robot par `_repere` (refus hors plateau / hors course, message existant). Codes : 403 non armé, 409 occupé / pas en standby, 422 cible refusée, 503 robot non connecté.
- [ ] Tests : cible valide → le simulateur reçoit une montée en Z de déplacement puis un déplacement XY ; non armé → 403 sans mouvement ; robot occupé (tracé en cours) → 409 ; cible hors plateau → 422 sans mouvement ; robot non connecté → 503.
- [ ] Implémenter ; commit `feat(serveur): aller au-dessus d'un point (POST /api/aller-a)`.

## Task 4 — Front : modèle des repères Z (pur)
**Files :** Create `webapp/front/js/pages/atelier/hauteur.js` ; Modify `modele.js`, `projet.js`, `execution.js` ; Tests `webapp/front/tests/atelier-hauteur.test.mjs`, `atelier-projet.test.mjs`, `atelier-execution.test.mjs`
**Interfaces :**
- `reperesZ(element) -> [fraction: number, z_mm: number][]` triés par fraction, fusionnés si deux fractions à moins de 1e-6 : pour une **courbe**, les `points_cles` ayant `z_mm` (fraction = projection du point sur le chemin) ; pour les autres cordons, `element.profil_z.reperes` ; sinon `[]`.
- `zA(reperes, f, defaut) -> number` : `defaut` si aucun repère ; un seul repère = constant ; interpolation linéaire ; constant avant le premier et après le dernier.
- `zParPoint(element, recette) -> number[] | null` : un Z par point du chemin (fraction = distance cumulée / longueur, comme `tensionsDuCordon`), `null` sans repère. `construireRequete` ajoute `z_mm: zParPoint(...)` **uniquement** si non `null`.
- `projet.marquerZ(id, { index?: number, f?: number }, z_mm)` (courbe : `points_cles[index].z_mm` ; autre : repère dans `profil_z` à la fraction `f`, remplacé s'il existe déjà à moins de 0,5 % près) ; `projet.effacerZ(id, ref)` ; `projet.deplacerRepereZ(id, i, f)` (non-courbes) ; `projet.ajouterPointCleAuRobot(id, { u, v, z_mm })` (courbe : ajoute un point clé `lisse` en fin, ou avant la fermeture) ; `projet.dureeZ` non nécessaire. `projet.deplacerPoignee` / `supprimerPointCle` conservent les `z_mm` des autres points.
- [ ] Tests : `zA` : aucun repère → défaut ; un repère → constant ; deux repères `[0.2, 10]`, `[0.8, 20]` → `f=0.5 → 15`, `f=0 → 10`, `f=1 → 20` ; repères hors ordre et doublons (même `f`) → triés / fusionnés, sans `NaN` ; `reperesZ` d'une courbe avec `z_mm` sur 2 de ses 4 points → 2 repères aux bonnes fractions, et **un point clé déplacé garde son `z_mm`**, supprimé disparaît sans décaler les autres ; `marquerZ` sur une ligne à `f=0.5` crée `profil_z` ; remarquer à `f=0.501` remplace ; `construireRequete` d'un cordon sans repère : **identique** à avant (pas de clé `z_mm`) ; avec repères : `z_mm` de même longueur que `points`, valeurs égales à `zA` ; l'ancien aller-retour JSON d'une recette sans `profil_z` est inchangé.
- [ ] Implémenter ; commit `feat(atelier): repères Z sur les cordons (courbe : points clés, autres : profil_z)`.

## Task 5 — Front : outil « Height » et apprentissage par le robot
**Files :** `webapp/front/js/pages/atelier.js`, `atelier/saisie.js`, `atelier/canvas.js`, `atelier/panneau.js`, nouveau `atelier/apprentissage.js` (panneau robot), `front/js/api.js` si besoin, `atelier.css`, tests (logique pure)
**Interfaces :** outil `"hauteur"` (touche `H`, section « Height ») ; avec un cordon sélectionné, le plateau montre ses repères (losange + Z) ; cliquer le cordon ajoute un repère à cette fraction (`projeterSurChemin`, hors-tolérance ignoré), tirer un repère le long du cordon le déplace (non-courbes ; les points clés d'une courbe sont leurs propres repères) ; le panneau « Robot » (`monterApprentissage(conteneur, { store, appeler, onPosition })`) contient le **pavé de déplacement** (chantier 1), la position XYZ, et les boutons `Go here` (appelle `POST /api/aller-a` pour le repère / point / début du cordon sélectionné), `Set Z` (lit `/api/robot/position`, `projet.marquerZ`), `Add point at robot` (courbe sélectionnée : `projet.ajouterPointCleAuRobot`, position robot → plateau par `positionVersPlateau` inverse) ; un graphe « Height » (Z le long du cordon, en lecture, repères numérotés comme le graphe de débit) ; alerte si un repère est ≤ Z de déplacement. Outil « Curve » : bouton `Mark robot position` dans la barre de brouillon (ajoute un point clé lisse + son Z). Textes d'aide **courts, détails en infobulle** (`title`).
- [ ] Fonctions pures testées : `fractionDepuisClic(element, u, v, tolerance) -> number | null` ; `positionRobotVersPlateau(calibration, position) -> [u, v] | null` (inverse de `positionVersPlateau`, aller-retour exact) ; `alerteHauteur(reperes, zDeplacement) -> string | null`.
- [ ] Brancher le DOM ; **essai au navigateur** en simulation (robot simulé armé, `Area clear` cochée) : carré avec 2 points marqués par le robot, `Go here` puis descendre au pavé puis `Set Z`, courbe qui change de Z, enregistrement en recette puis rechargement ; refus sans armement ; STOP.
- [ ] Commit `feat(atelier): outil Height, panneau robot (Go here, Set Z, Add point at robot)`.

## Task 6 — Boutons « Use robot Z » sur les champs Z
**Files :** `panneau.js` (Dispense Z de la recette et de l'élément ; Travel Z de la recette), tests de la fonction pure `zDepuisPosition` (déjà dans `banc/hauteurs.js` : l'**importer**, ne pas la dupliquer)
- [ ] À côté de chaque champ Z : petit bouton `Use robot Z` (info-bulle « Read the Z of the robot's tip », actif seulement si robot connecté) ; la lecture remplit le champ (pas d'enregistrement caché, passe par la borne habituelle) ; message d'erreur anglais si la position est illisible. Commit `feat(atelier): Z lu sur le robot depuis les champs Z`.

## Task 7 — Documentation et passage final
- [ ] `REPRISE.md`, `webapp/CLAUDE.md`, `docs/05-trace-cordon.md` (Z par point, segments droits), `docs/06-webapp-api.md` (`z_mm`, `POST /api/aller-a`) ; `BANC-A-TESTER.md` : **M7 avec Z variable** (pente douce, vitesse lente, main sur l'arrêt d'urgence ; repli M2 par segment si refus), `Go here` au robot réel (le robot s'arrête bien à Z de déplacement), précision du Z marqué.
- [ ] Suites complètes (node + pytest), serveur de simulation montré à Alexis avant la PR ; commit `docs: chantier 3 (Z par points) livré en simulation`.
