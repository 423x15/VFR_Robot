# Zéro du plateau, hauteurs en mm, vue 3D — plan d'implémentation

> **Pour l'exécutant :** exécution « native » (Claude dans la session, à la demande d'Alexis : « rédige la spec et commence à l'implémenter »), revue de toute la branche par un sous-agent à la fin, une seule passe de corrections. Cases `- [ ]` cochées au fil de l'eau.

**But :** le plateau est mesuré (plan Z à trois coins), sert de plancher à tout mouvement, et toutes les hauteurs de l'Atelier se règlent en mm au-dessus du plateau, d'une épaisseur ou d'une pièce STL ; la vue 3D montre tout projet, avec ou sans pièce.

**Architecture :** un module serveur pur `services/plateau.py` (plan, plancher) et un module `services/hauteurs.py` (hauteurs → Z absolus) placés **devant** l'exécuteur existant : `executer_projet` et le pilote ne changent pas. Une pièce plate sans STL est un `ReliefPlat` (hauteur constante) pour l'aperçu 3D. Le front stocke des hauteurs (`hauteur_mm`…), jamais de Z absolus.

**Tech :** FastAPI + pytest ; JS natif + `node --test` ; Three.js déjà vendu.

**Spec :** [`../specs/2026-12-07-zero-plateau-vue-3d-design.md`](../specs/2026-12-07-zero-plateau-vue-3d-design.md)

## Contraintes globales
- Z+ fait descendre : le plancher est la **plus grande** valeur de Z permise ; `Z = Z0(u,v) − (base + hauteur)`.
- Texte visible en anglais (glossaire `CLAUDE.md`), commentaires et docs en français.
- Aucune nouvelle dépendance. Tests : `cd webapp && python3 -m pytest -q` et `node --test "front/tests/*.test.mjs"`.
- `webapp/config.json` réelle : ne pas la modifier pendant les essais (les tests utilisent une config temporaire).
- Valeurs de la spec : bande JOG **20 mm** ; pas **10 / 1 / 0,1 mm** ; inclinaison avertie **> 1 mm** ; hauteur de dépôt par défaut **5 mm** (ancien défaut conservé) ; hauteur de déplacement par défaut **20 mm** ; largeur de cordon affichée **1,5 mm**.

## Points à surveiller en revue
1. Plateau incliné : un déplacement XY à Z constant (pas X/Y, suivi du stylet) peut finir sous le plancher là où le plateau remonte → borné au plancher **à la cible**.
2. Changement d'aiguille → zéro effacé → plus de plancher : JOG continu vers le bas limité au niveau lent (spec, « Choix de Claude »).
3. Recette ancienne (Z absolus) ouverte sans zéro mesuré : rien ne doit partir avec une hauteur devinée.
4. Élément à cheval sur un plateau incliné : Z constant seulement si l'écart de plan sur l'élément ≤ 0,1 mm (garde le chemin M7 avec arcs validé au banc), sinon un Z par point.
5. JOG vers le bas commencé hors bande : coupé par la boucle dès que la position entre dans la bande (position lue à chaque tour).

---

### Tâche 1 : plan du plateau et calibration à Z
**Fichiers :** créer `webapp/services/plateau.py` ; modifier `services/calibration.py`, `api/calibration.py`, `api/config.py` (effacement au changement d'aiguille) ; tests `tests/test_plateau.py`, `tests/test_api_calibration.py` (existant si présent, sinon nouveau).
**Produit :**
- `calculer_calibration(coins)` accepte `[x, y]` ou `[x, y, z]` par coin ; si les trois ont Z → `calib["plan_z"] = {"z0": z_ag, "gu": (z_ad−z_ag)/largeur, "gv": (z_avg−z_ag)/profondeur}` et `coins_robot` garde les Z.
- `plateau.z_plateau(calib, u, v) -> float | None` (None sans plan) ; `plateau.inclinaison_mm(calib) -> float | None` (max − min des 4 coins) ; `plateau.plancher(cfg, x, y) -> float` (Z max permis au point robot : plan prolongé, borné par la course ; course max sans plan) ; `plateau.zero_mesure(cfg) -> bool` ; `plateau.z_haut_du_plateau(calib) -> float` (plus petit Z0 des 4 coins = point le plus haut).
- `POST /api/calibration/zero {"z": {"arriere_gauche": z, "arriere_droit": z, "avant_gauche": z}}` : remplace seulement les Z (422 sans calibration XY).
- `GET /api/calibration` ajoute `inclinaison_mm`.
- Changement d'aiguille (`api/config.py`) : `plan_z` et les Z des coins retirés (XY gardé).
**Tests :** plan exact sur 3 coins (z ag 50, ad 50,3, avg 49,9 → `z_plateau` aux 4 coins, `inclinaison_mm` = 0,4) ; ancienne calibration sans Z → `plan_z` absent, `zero_mesure` faux ; `plancher` sans plan = 100 ; route `/zero` ; aiguille changée → plan retiré, XY gardé.

### Tâche 2 : plancher sur tous les mouvements
**Fichiers :** `services/robot.py` (`deplacer_relatif`, `suivi_pas`), `services/manuel.py` (`pas`, `jog`, `_boucle`, suivi), `api/trajectoire.py` (`aller_a`), `services/trajectoire.py` (`valider_projet`) ; tests `tests/test_plancher.py`.
**Produit :**
- `ServiceRobot.deplacer_relatif(..., plancher=None)` et `suivi_pas(..., plancher=None)` : `plancher: Callable[[float, float], float]` (repère robot). Pas : cible Z bornée à `plancher(x_cible, y_cible)` ; si rien ne bouge → `ValueError("Stopped at the table: …")`. Suivi : si `z > plancher(nx, ny)` → pas refusé, `RuntimeError("follow stopped: the table is higher here")`.
- `ServiceManuel` : constante `BANDE_JOG_MM = 20.0`. `jog(axe="z", sens=+1)` refusé (`RuntimeError("Near the table: use steps (Table zero …)")`) si `z ≥ plancher − 20` ; sans zéro mesuré, `niveau > 0` vers le bas refusé (`"Table zero not set: continuous downward moves at slow speed only"`). `_boucle` : pendant un JOG Z vers le bas, lit la position à chaque tour et coupe (M6, `derniere_erreur`) en entrant dans la bande.
- `aller_a` : Z demandé > plancher → 422. `valider_projet(..., cfg)` : tout Z (dépôt, par point, déplacement) > plancher au point robot → message « element N: below the table … ».
**Tests :** robots factices (position imposée) : pas Z rabotés, pas XY sur plan incliné refusé, JOG refusé dans la bande, JOG coupé en entrant dans la bande, JOG rapide refusé sans zéro / lent permis, `aller_a` 422, `valider_projet` refuse un Z sous le plan.

### Tâche 3 : hauteurs → Z (serveur)
**Fichiers :** créer `services/hauteurs.py`, `services/relief.py` (`ReliefPlat`) ; modifier `services/trajectoire_relief.py` (`preparer` à hauteurs), `services/trajet.py` (tête de l'aiguille à `h + écart`), `api/trajectoire.py` (`ExecutionBody`, `AllerABody`), `api/piece.py` (aperçu) ; nouvelle route `POST /api/apercu` (projet sans pièce) ; tests `tests/test_hauteurs.py`, `tests/test_api_hauteurs.py`.
**Produit :**
- Éléments : `hauteur_mm: float` (0,2 à 100) et, pour un cordon, `hauteurs_mm: list[float] | None` (une par point). `ExecutionBody` : `hauteur_deplacement_mm: float | None` (0,5 à 100, `None` = ancien mode à Z absolus, gardé pour les tests et la route historique), `epaisseur_mm: float = 0` (0 à 100). En mode hauteurs, sans zéro → 422 `"Measure the table zero first (Bench › Calibration)."`.
- `hauteurs.vers_absolu(elements, hauteur_deplacement_mm, epaisseur_mm, cfg) -> (elements_abs, z_deplacement)` : `z = Z0(u,v) − (épaisseur + h)` ; Z constant (`z_depot_mm`) si l'écart du plan sur l'élément ≤ `TOLERANCE_PLAN_MM = 0.1`, sinon `z_mm` par point ; `z_deplacement = z_haut_du_plateau − (épaisseur + hauteur_deplacement)`.
- `preparer(elements, relief, cfg, hauteur_deplacement_mm)` : `z = Z0(u,v) − (H + hauteur)` ; déplacement `z_haut_du_plateau − (H_max + hauteur_deplacement)`. `PieceProjet.z0` et `marge` restent acceptés en mode absolu seulement ; en mode hauteurs ni confirmation ni `z0` requis (essai à blanc toujours exigé).
- `ReliefPlat(epaisseur_mm, largeur, profondeur)` : même interface que `Relief` utilisée par `geometrie` / `construire` (hauteur constante).
- `AllerABody.hauteur_mm` (au-dessus de la surface : plateau + épaisseur, ou pièce au point) en alternative à `z_deplacement_mm`.
- `POST /api/apercu {elements, epaisseur_mm, hauteur_deplacement_mm}` et `POST /api/piece/{id}/apercu` (trajet) : points `[u, v, h_pointe]` avec `h_pointe = surface + hauteur` (pointe à l'écart réel).
**Tests :** plan incliné → Z par point et Z constant selon la tolérance ; épaisseur ; plan d'un dôme (pièce) : `Z0 − (H + 5)` partout ; 422 sans zéro ; ancien mode inchangé (suite existante verte) ; aperçu sans pièce.

### Tâche 4 : config et Banc (front + serveur)
**Fichiers :** `services/config.py`, `api/config.py` (`hauteur_depot_mm` 5, `hauteur_deplacement_mm` 20, bornes) ; `front/js/pages/banc/hauteurs.js` (défauts en hauteurs) ; `front/js/pages/banc/calibration.js` (Z de chaque coin, inclinaison, « Measure table zero again ») ; tests node `front/tests/banc-plateau.test.mjs`.
**Produit :** `coinsComplets` accepte `[x, y, z]` ; `texteInclinaison(mm) -> {texte, niveau}` ("Table tilt: 0.4 mm over the table", `warn` > 1) ; pavé de calibration : pas 10/1/0,1 proposés ; rappel « Table zero not set » sur le Banc. L'ancien `z_depot_mm` de la config est proposé converti (`Z0 − z_depot`) une fois le zéro mesuré, pas imposé.

### Tâche 5 : modèle de l'Atelier en hauteurs
**Fichiers :** `front/js/pages/atelier/modele.js`, `projet.js`, `hauteur.js`, `execution.js`, `assistant-z.js`, `panneau.js`, `memoire.js`, `recettes` (ouverture) ; créer `front/js/pages/atelier/migration-hauteurs.js` ; tests `front/tests/migration-hauteurs.test.mjs` + mise à jour des tests existants.
**Produit :**
- Renommage : `z_depot_mm → hauteur_mm` (élément et recette), `z_deplacement_mm → hauteur_deplacement_mm`, `points_cles[].z_mm → h_mm` ; recette gagne `epaisseur_mm` (0).
- `migrerHauteurs(projet, calib) -> {projet, converti: bool, bloque: bool}` : projet à Z absolus + plan → hauteurs `Z0(u,v) − z` (au point concerné, centre de l'élément pour un Z constant), `converti` (bandeau « Heights converted from the old absolute Z: check before running », statut « testé en réel » retiré) ; sans plan → `bloque` (Lancer refusé « Measure the table zero first »).
- `corpsExecution` envoie `hauteur_mm`, `hauteurs_mm`, `hauteur_deplacement_mm`, `epaisseur_mm`.
- Assistant « Check with robot » gardé : `Go` via `aller-a` avec `hauteur_mm` ; « Save height here » enregistre `Z0(u,v) − z_robot − base(u,v)` (base = épaisseur, ou hauteur de la pièce au point via `/api/piece/{id}/hauteurs`).
- Panneau recette : champ « Part thickness » (masqué avec une pièce STL), « Dispense height », « Travel height ».
- Pièce STL : « Set height » n'est plus obligatoire (bouton gardé en contrôle « Check at the highest point »).

### Tâche 5b : recettes côté serveur
**Fichiers :** `services/recettes.py` (`_REGLAGES` en hauteurs + `epaisseur_mm`, lecture tolérante des anciennes clés) ; tests existants mis à jour.

### Tâche 6 : vue 3D de l'Atelier
**Fichiers :** `front/js/pages/atelier/vue-piece.js` (scène sans maillage, plaque du plateau et grille 10/50 mm, cordons en tubes de largeur réelle colorés par le débit, cote de l'écart), `vue-traces.js` (bascule toujours dispo, `POST /api/apercu` sans pièce), `lecteur.js` (barre tirable, ×1/×4, cordon qui apparaît au fil de la lecture), `atelier.js` (bascule) ; tests node pour la logique pure (`couleurDebit` réutilisée, `trajetJusqua(trajet, t)`).
**Produit :** `trajetJusqua(trajet, t) -> {troncons, pointe}` (pur) ; `LARGEUR_CORDON_MM = 1.5` ; une seule scène.

### Tâche 7 : documentation et essais
`docs/05`, `docs/06` (API), `BANC-A-TESTER.md` (section de la spec), `REPRISE.md`, `conformite/zero-plateau-vue-3d.md`.

### Fin
Navigateur (copie isolée, serveur `--port 8010`, simulation) : calibration à Z, Lancer à plat 5 mm, épaisseur, pièce STL, vue 3D sans pièce. Puis revue de la branche par un sous-agent, une passe de corrections, PR.
