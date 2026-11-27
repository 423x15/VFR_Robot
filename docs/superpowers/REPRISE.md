# Reprise de travail — lire en premier (mis à jour le 2026-11-27)

Ce fichier permet de reprendre sans le contexte des conversations. L'historique détaillé est dans `git log` ; les designs dans `specs/` ; les preuves dans `conformite/`.

## Le plan principal (refonte du front)
**Spécification validée** : [`specs/2026-11-25-refonte-frontend-design.md`](specs/2026-11-25-refonte-frontend-design.md) · **maquette** : [`../maquette/maquette.html`](../maquette/maquette.html) (4 écrans, clair/sombre, mode démo). Front en **JS natif sans build** servi sous `/app/` (`webapp/front/`) ; les anciennes pages (`webapp/static/`) restent en service tant que la racine `/` n'est pas basculée.

| # | Étape | État | Détails |
|---|---|---|---|
| 0 | Socle (barre du haut, thèmes, état global, PIN) | ✅ simulation | PR 1 |
| 1 | Écran **Banc** (mise en route, calibration, zone, hauteurs Z, réseau, accès) | ✅ simulation | PR 1 |
| 2 | Écran **Manuel** (JOG clavier + pavé tactile, doseur, touches) | ✅ simulation | PR 2 |
| 3 | **Atelier** : dessin (outils, modes Naviguer/Dessiner au stylet, liste, propriétés, profils de débit **en graphique**, tracé **coloré** selon le débit) | ✅ simulation | PR 4 + PR 5 · [`conformite/atelier.md`](conformite/atelier.md) |
| 4 | **Exécution multi-éléments** (Lancer / Essai à blanc, Z de déplacement, points de dosage) | ✅ simulation | PR 5 · [`specs/2026-11-26-execution-multi-elements-design.md`](specs/2026-11-26-execution-multi-elements-design.md) · [`conformite/execution-multi-elements.md`](conformite/execution-multi-elements.md) |
| 5 | **Recettes** (enregistrer, ouvrir, simuler, lancer ; statut « testé en réel » automatique) | ✅ simulation | PR 6 · [`specs/2026-11-27-recettes-design.md`](specs/2026-11-27-recettes-design.md) · [`plans/2026-11-27-recettes.md`](plans/2026-11-27-recettes.md) · [`conformite/recettes.md`](conformite/recettes.md) |
| 6 | **Mode démo salon** : le plateau seul pour dessiner/signer, Effacer, Lancer (confirmation 2 temps), ARRÊT, sortie protégée | ✅ simulation | PR 7 · [`specs/2026-11-27-mode-demo-design.md`](specs/2026-11-27-mode-demo-design.md) · [`plans/2026-11-27-mode-demo.md`](plans/2026-11-27-mode-demo.md) · [`conformite/mode-demo.md`](conformite/mode-demo.md) |
| 7 | Finitions iPad, liste des appareils connectés, bascule de `/` vers `/app/` | à faire | spec § 8 |

**« Simulation » = robot et doseur simulés.** Rien de ce qui est livré n'a été essayé avec le robot réel : tout est dans [`BANC-A-TESTER.md`](BANC-A-TESTER.md), **la** liste d'essais (à dérouler avec l'utilisateur présent, robot dégagé, main sur l'arrêt d'urgence).

## Pour reprendre
1. Partir de `master` (une fois la PR 7 fusionnée), créer une branche (`feature/front-demo`…). Prochaine étape : **6, mode démo salon** (spec § 7.2) ; elle utilise les recettes (réglages figés d'une recette de démonstration).
2. Lire : ce fichier → la spec (§ 7.4 Recettes, § 7.2 Démo, § 12) → la maquette → le code de `webapp/front/` et `services/trajectoire.py`.
3. Méthode qui a bien marché : brainstorming court → design → plan par tâches → exécution **TDD** (un test qui échoue d'abord) → essais dans le navigateur → **une revue indépendante par un sous-agent Opus** → **une seule passe de corrections** → tableau de conformité → PR. Garder la liste des tâches de l'app à jour à chaque étape.
4. Commandes : `cd webapp && python3 -m pytest -q` (≈ 232 tests) ; `cd webapp && node --test "front/tests/*.test.mjs"` (≈ 192, Node ≥ 22 ; la forme `node --test front/tests` échoue) ; serveur : `cd webapp && VFR_PIN=aucun python3 -m uvicorn main:app --port 8000` puis `/app/` ; connecter en simulation par `POST /robot/connecter {"sim":true}` et `/doseur/connecter {"sim":true}`.

## Acquis à ne pas redécouvrir
- Sur ce robot **Z+ fait descendre** la pointe : `z_deplacement_mm` < `z_depot_mm`. Le robot simulé est armé d'office. Course : X 0-300, Y 0-320, Z 0-100 ; plateau calibré 320 × 300 mm ; Z de dépôt 56,56 mm.
- **Repère du plateau** (Atelier) : `u` vers la droite, `v` vers l'avant, en mm, origine = coin arrière-gauche ; la calibration (`services/calibration.py`) le convertit en repère robot. **Lancer exige un plateau calibré.**
- `GET /api/etat` est la source unique de l'état affiché : jamais bloquant, ne lit pas le bus RS485, position lue en tâche de fond, sondé **un appel à la fois** (délai 2 s) — ne pas réintroduire de minuteur qui empile des requêtes devant ARRÊT. Champs utiles : `robot.{connecte,arme,simule,position,execution}`, `doseur.{connecte,defaut}`, `cordon_en_cours`, `cordon_actif` (le fil d'exécution tourne encore, il survit quelques secondes à ARRÊT).
- ARRÊT doit rester visible partout (la barre se compacte, le bouton ne rétrécit jamais). Toute page : `monter(conteneur, {store, appeler, sous})` renvoie sa fonction de démontage. Échap = ARRÊT global, **jamais** réassignable ni utilisé pour annuler un tracé.
- Seul `webapp/front/public/` est accessible sans session. Le serveur envoie `Cache-Control: no-cache` sous `/app/` (sans cela le navigateur gardait d'anciens modules → page blanche).
- `webapp/config.json` est la **vraie** config du banc : les essais manuels qui font des `PUT /api/config` la modifient (la sauvegarder avant, la restaurer après ; les tests pytest utilisent une config temporaire).
- Polices IBM Plex embarquées (OFL) ; le glyphe → n'y est pas ; pas d'emoji ni de pictogrammes (design system ViscoTec).
- Un arrêt (R4) est une **annulation** : pas de reprise, le robot reste en pause (état `00000028`) ; il faut le ramener au départ (Banc → Mise en route, ou `POST /robot/retour-origine`) avant de relancer. R4 répond avec ~6 s de retard : le doseur est donc coupé côté PC sans attendre.
- Le relais du doseur travaille au **dixième de seconde** : durée minimale d'un point 0,1 s.
- Au banc : JOG validé (M4/M5/M6, `docs/02`), course confirmée par la calibration, pas d'axe R. Aucune source « IA généraliste » n'est une preuve : tout détail de protocole se vérifie par un essai (`docs/08`).

## Décisions prises (ne pas rouvrir)
Front JS natif sans build (phase B de refonte à confirmer à la fin) · ordre d'exécution = ordre du dessin · mode démo plein écran avec Lancer protégé · stylet = tracé continu (événements `pointer`), modes Naviguer/Dessiner avec validation · thèmes clair et sombre · l'utilisateur est présent pour tout essai qui fait bouger le robot · tout se fait **en simulation d'abord**, les essais robot sont regroupés dans `BANC-A-TESTER.md` · matériau en texte libre · durée estimée hors déplacements à vide · la spec fait foi sur la maquette (grille 10/50 mm).

## Pièges rencontrés
- Le volet navigateur de l'app et Chrome gardent des modules ES en cache : `fetch(url,{cache:"reload"})` puis `location.reload()` **dans deux appels séparés** (un rechargement dans le même script le coupe). `?debug` dans l'URL expose `window.__atelier`.
- Une boucle de rappels `activer → toutArreter → onChange → activer` invisible aux tests purs : **toujours ouvrir la page dans le navigateur avant de conclure**.
- Les événements `pointer` synthétiques ne passent pas `setPointerCapture` : tester par clavier ou `.click()` ne prouve rien pour le tactile.
- `sed -i` BSD (macOS) veut `-i ''` et ne gère pas `\n` : utiliser Python.
- La page doit être placée explicitement dans la grille du corps (`shell.css`) : sinon elle glisse dans la rangée « auto » quand le bandeau d'erreur est masqué.
- Événements SSE émis avant toute connexion : conservés dans la file (sinon `fin` perdu au premier lancement).

## Mode démo : à savoir
- Ce n'est pas une page : un état de l'Atelier (`atelier/demo.js`, `saisie.activerDemo`, `barre.definirDemo`, classe `.demo`, `body[data-demo]`). Entrée : bouton « Mode démo » (colonne d'outils) + case « Zone dégagée » cochée une fois ; sortie : appui long 2 s sur « Quitter ». Le dessin d'avant la démo est mis de côté et revient ; rien du prospect n'est mémorisé.
- Garde de navigation (`js/garde.js`) : seule l'Atelier est atteignable en démo. Le rechargement ne se bloque pas : Accès guidé iOS (voir `BANC-A-TESTER.md`).
- Mineurs reportés : `conformite/mode-demo.md`.

## Recettes : à savoir
- Une recette = fichier `webapp/data/recettes/<id>.json` (id généré par le serveur). Le projet de l'Atelier est aussi mémorisé dans le `localStorage` du navigateur (`vfr.atelier.projet`) : il survit au rechargement.
- Ouvrir / Simuler / Lancer **ne lancent rien** : ils chargent la recette dans l'Atelier (`recettes/intention.js`), l'opérateur coche « Zone dégagée » puis clique. « Testé en réel » est posé par le serveur (`recette_id` dans `POST /api/execution`) seulement après un Lancer réel réussi d'un dessin non modifié.
- Reporté : import de fichier de recette et filtre « Importées » (statut « Importée · non testée » prévu par la spec), vignettes dessinées à la volée (pas d'image stockée).

## Dette connue (mineurs reportés, aucun ne bloque la simulation)
- **Plan 1 / bascule** : `confirm()` natif de « Supprimer la calibration » (bloque la page, ARRÊT compris) ; « Tester le doseur » écrit AO5 = 0 V (libellé « lectures seules » faux, à refuser pendant un cordon) ; positions périmées acceptées pour « Lire Z » et les coins ; échec d'import d'une page non signalé (`front/js/main.js`) ; double envoi possible dans Mise en route ; NaN accepté dans la config par un client forgé ; liste des appareils connectés (iPad) à faire.
- **Plan 2 (Manuel)** : message d'erreur serveur « collant » ; double clic « Reconnecter » ; le clavier contourne le grisage de Start/Retrait en cas de défaut ; `Minus`/`Equal` mal libellées en AZERTY ; appui long « Maintenir » sur iPad sans blocage du menu contextuel ; keyup perdu avec Cmd sur macOS (filet 10 s) ; un *pas* (M2 ≤ 50 mm) en cours n'est interrompu que par ARRÊT.
- **Revue du 2026-11-25** : deux clients WebSocket peuvent empiler deux M4 ; fenêtre de quelques µs entre contrôle du défaut et `flash_on` ; échec de renouvellement d'un flash sans message ; `doseur_maintenu` non refusé pendant un cordon (autre onglet) ; `limites_robot` non validée ; réponses non sollicitées de M5/M6.
- **Plan 3 (Atelier)** : après Entrée un champ garde la valeur non bornée jusqu'à sa sortie ; perte de focus au premier réglage du débit d'un cordon hérité ; un champ vidé est enregistré à la valeur minimale sans avertissement ; bornes incomplètes (Z sans maximum, sinus min > max, poignée de ligne sur l'autre extrémité) ; toucher la pastille de numéro désélectionne ; recette initiale liée à l'existence du projet (config tardive) ; deux définitions de « calibré » ; une annulation en plein glissement ne remet pas l'élément en place ; le projet est perdu au rechargement (→ Recettes).
- **Plan 4** : M1–M7 listés dans [`conformite/execution-multi-elements.md`](conformite/execution-multi-elements.md).
