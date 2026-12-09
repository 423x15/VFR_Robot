# Reprise de travail — contexte (mis à jour le 2026-12-03)

> **La prochaine étape est fixée par [`PLAN-REFONTE-ET-VERIFICATION.md`](PLAN-REFONTE-ET-VERIFICATION.md) : les essais au robot (phase A).**
> Ce fichier-ci garde le contexte : acquis, décisions, pièges, dette, historique.

> **2026-12-09 (soir) : pièces STL créées par Claude** (branche `feat/mcp-pieces`, simulation seulement). Outils MCP `creer_piece` (formes assemblées avec `manifold3d`, STL dans `Téléchargements/VFR parts/`), `placer_piece`, `ajouter_cordon_sur_piece` ; les éléments suivent la pièce dans l'Atelier ; la vue Live attend une nouvelle recette et montre la pièce se construire en 3D ; `Lancer-MCP-VFR.bat` (**jamais essayé sur Windows**). Aucune pièce imprimée, rien essayé au robot. Conception : [`specs/2026-12-09-mcp-pieces-stl-design.md`](specs/2026-12-09-mcp-pieces-stl-design.md). Après une mise à jour du code, **fermer l'ancienne fenêtre du serveur** avant de relancer. Essai navigateur : copie isolée de `webapp` dans le scratchpad + configuration temporaire dans `.claude/launch.json` (à retirer ensuite).
> **Prochaine fonctionnalité demandée** (branche à créer depuis `master`) : goutte de potting qui grossit en 3D, masse volumique et viscosité dans la recette, quantité estimée : [`specs/2026-12-09-potting-produit-quantite-design.md`](specs/2026-12-09-potting-produit-quantite-design.md).

> **2026-12-08 (soir) : retours de la démo à l'équipe ViscoTec France** (branche `claude/dazzling-allen-6zknbo`, simulation seulement). (1) **Calibration « Needle height »** : le plateau ne bouge pas, ses coins XY restent ; Bench › Calibration propose d'abord de ne remesurer que Z : le robot va seul au-dessus de chaque coin enregistré (`POST /api/calibration/aller-coin`), l'opérateur descend au pavé Z seul et « Record Z » ; le relevé complet des coins est replié (« Table moved? »). L'ancien zéro est oublié au début de la mesure (`DELETE /api/calibration/zero`) : il servait de plancher et bloquait une aiguille plus courte. (2) **Outil Text** (Workshop, touche T) : police à un trait faite pour le dosage (`atelier/texte.js`, A-Z, 0-9, ponctuation courante, minuscules et accents en capitales), un cordon par trait, le message entier sélectionné après création. Essais : `BANC-A-TESTER.md`, dernière section.

> **2026-12-08 : sélection multiple et remplissage** (simulation seulement). Sélection multiple livrée (PR 18 : cadre, Maj + clic, Select all, suppression groupée). **Remplissage** d'une forme fermée (zone de colle) sur la branche `feature/remplissage` : conception [`specs/2026-12-08-remplissage-design.md`](specs/2026-12-08-remplissage-design.md), plan [`plans/2026-12-08-remplissage.md`](plans/2026-12-08-remplissage.md). Géométrie pure `atelier/remplissage.js` (zigzag, demi-tours en Bézier, trous = formes fermées intérieures non remplies), onglet Fill, Fill / No fill sur la sélection, passes envoyées en `chemin_exact` (serveur sans lissage) avec `numero`. **Essai au banc obligatoire avant usage** (demi-tours à pleine vitesse jamais essayés) : `BANC-A-TESTER.md`, section du 2026-12-08. Motif concentrique : plus tard.

> **2026-12-07 : zéro du plateau, hauteurs en mm, vue 3D** (branche `feature/zero-plateau-vue-3d`, simulation seulement) : Z mesuré aux trois coins à la calibration (plan, inclinaison), plancher sur tous les mouvements (JOG continu interdit à 20 mm du plateau, après une aiguille cassée en JOG rapide), toutes les hauteurs de l'Atelier en mm au-dessus de la surface (plateau, épaisseur « Part thickness », ou pièce STL sans réglage enseigné), anciennes recettes converties, pavé partagé en pas, vue 3D toujours disponible façon logiciel de tranchage. Voir [`conformite/zero-plateau-vue-3d.md`](conformite/zero-plateau-vue-3d.md) et `BANC-A-TESTER.md` (section du 2026-12-07, **à faire en premier**). **Import d'image** livré en simulation sur la branche `feature/import-image` (empilée sur la précédente) : [`specs/2026-12-07-import-image-design.md`](specs/2026-12-07-import-image-design.md), tout dans le navigateur (`atelier/image-contours.js`, `atelier/image-panneau.js`). Retours d'Alexis du même jour livrés sur cette branche : image et pièce saisies à la souris (`atelier/manip.js` : glisser, coins, poignée de rotation), panneau de la pièce replié (« Edit ▸ »), menu « Shapes ▸ » qui garde son nom, réglages de l'image repliés (« Fine-tune »), animation 3D du zéro à la calibration (`banc/animation-zero.js`), face d'appui d'une pièce STL (`POST /api/piece/{id}/orienter` : nouvelle pièce tournée, l'originale reste). Puis panneau de droite revu sur maquette validée (`docs/maquette/panneau-droit-2026-12-07.html`) : fil d'Ariane, bloc Heights toujours visible, onglets de l'élément (Settings / Flow profile / Height along path), pièce et image verrouillées (« Move / rotate », « Done: lock it »), image = fond à dessiner par-dessus (contours seulement à la demande), « Check position with robot » à deux coins (`atelier/verif-position.js`, remplace « Check at the highest point »). Collisions contrôlées à la vraie hauteur de la pointe, pente raide n'est plus un refus ; face d'appui = face plane entière. L'image de fond n'est pas mémorisée (perdue au rechargement). Reste demandé : dépôt propre et licence avant publication.

> **2026-12-03 : corrections de sécurité P0 fusionnées** (PR 12) : exécution, doseur, verrou ; ancienne route `POST /api/trajectoire` supprimée.

> **2026-12-03 : dessin sur pièce STL en relief livré en simulation** (PR 11, fusionnée dans `master`) : `services/stl.py`, `piece.py`, `relief.py`, `trajectoire_relief.py`, `api/piece.py` ; front `atelier/piece.js`, `relief-plateau.js`, `reglage-hauteur.js`, `vue-piece.js`, `vue-traces.js`. Voir [`conformite/relief-dessin.md`](conformite/relief-dessin.md). Suite prévue : essais robot, puis agent texte. L'aperçu intégré de l'app ne lit pas le Bureau (macOS) : essais navigateur sur une copie isolée.

> **2026-12-04 : simulation de l'aiguille livrée en simulation** (PR 14, avancée avant les essais robot à la demande d'Alexis) : forme réglable (Bench › Needle), collisions par partie, animation 3D. Voir [`conformite/simulation-aiguille.md`](conformite/simulation-aiguille.md). Reste de la demande ci-dessous : mémoire « pièce posée », retour après STOP, JOG.

## Demande d'origine : simulation de l'aiguille et sécurité autour de la pointe (2026-12-03)
**But, ses mots :** « améliorer le mode simulation pour qu'on puisse **voir vraiment la pointe venir** et se rendre compte si ça va pas toucher d'autres parties de la pièce
importée, et régler la partie **sécurité autour de la pointe et de l'aiguille** qui va venir doser. » Il a essayé le dessin sur relief dans son navigateur (« très cool »).
**À commencer par un brainstorming** (rien de conçu). Ce qui existe pour s'appuyer :
- Modèle d'aiguille fixe dans `services/trajectoire_relief.py` : pointe r 0,5 ; corps r 5 à partir de 10 mm ; pente ≤ 60°. Aucune dimension saisie (décision du 03/12 :
  une hauteur enregistrée ne donne **pas** la largeur de l'aiguille). Pour la simulation, il faudra sans doute ces dimensions : les demander.
- `services/relief.py` : maximum exact de la surface sur un disque ; `trajectoire_relief.preparer` : hauteurs et refus ; `POST /api/piece/{id}/apercu`.
- Vue 3D : `atelier/vue-piece.js` (Three.js copié dans `js/vendor`) et `vue-traces.js` ; l'aiguille animée n'existe pas. Les déplacements à vide ne sont pas dessinés en 3D.
- **Priorités de sécurité laissées par la relecture** : mémoire côté serveur « une pièce est posée » (refuser tout mouvement à plat tant qu'on ne l'a pas retirée) ;
  retour après STOP (R3 avant montée en Z) ; écart de dosage sur pente ; aperçu (une seule requête à la fois, cache des reliefs avec verrou).
- Non contrôlés vis-à-vis de la pièce : « Go home », JOG, suivi du stylet, pièce retirée du projet mais restée sur le plateau.
- Conformité et limites : [`conformite/relief-dessin.md`](conformite/relief-dessin.md) ; essais robot : `BANC-A-TESTER.md` (aucun fait).
- Voir l'écran en simulation depuis Claude : l'aperçu intégré ne lit pas le Bureau (macOS) ; copier `webapp` + `banc-dosage` dans le scratchpad et lancer le serveur dans un
  onglet de terminal (`VFR_PIN=none … --port 8010`), avec une calibration de test.

Ce fichier permet de reprendre sans le contexte des conversations. L'historique détaillé est dans `git log` ; les designs dans `specs/` ; les preuves dans `conformite/`.

## Le plan principal (refonte du front)
**Spécification validée** : [`specs/2026-11-25-refonte-frontend-design.md`](specs/2026-11-25-refonte-frontend-design.md) · **maquette** : [`../maquette/maquette.html`](../maquette/maquette.html) (4 écrans, clair/sombre, mode démo). Front en **JS natif sans build** servi sous `/app/` (`webapp/front/`) ; `/` redirige vers `/app/` ; les anciennes pages `webapp/static/` ont été retirées le 2026-12-02.

| # | Étape | État | Détails |
|---|---|---|---|
| 0 | Socle (barre du haut, thèmes, état global, PIN) | ✅ simulation | PR 1 |
| 1 | Écran **Banc** (mise en route, calibration, zone, hauteurs Z, réseau, accès) | ✅ simulation | PR 1 |
| 2 | Écran **Manuel** (JOG clavier + pavé tactile, doseur, touches) | ✅ simulation | PR 2 |
| 3 | **Atelier** : dessin (outils, modes Naviguer/Dessiner au stylet, liste, propriétés, profils de débit **en graphique**, tracé **coloré** selon le débit) | ✅ simulation | PR 4 + PR 5 · [`conformite/atelier.md`](conformite/atelier.md) |
| 4 | **Exécution multi-éléments** (Lancer / Essai à blanc, Z de déplacement, points de dosage) | ✅ simulation | PR 5 · [`specs/2026-11-26-execution-multi-elements-design.md`](specs/2026-11-26-execution-multi-elements-design.md) · [`conformite/execution-multi-elements.md`](conformite/execution-multi-elements.md) |
| 5 | **Recettes** (enregistrer, ouvrir, simuler, lancer ; statut « testé en réel » automatique) | ✅ simulation | PR 6 · [`specs/2026-11-27-recettes-design.md`](specs/2026-11-27-recettes-design.md) · [`plans/2026-11-27-recettes.md`](plans/2026-11-27-recettes.md) · [`conformite/recettes.md`](conformite/recettes.md) |
| 6 | **Mode démo salon** : le plateau seul pour dessiner/signer, Effacer, Lancer (confirmation 2 temps), ARRÊT, sortie protégée | ✅ simulation | PR 7 · [`specs/2026-11-27-mode-demo-design.md`](specs/2026-11-27-mode-demo-design.md) · [`plans/2026-11-27-mode-demo.md`](plans/2026-11-27-mode-demo.md) · [`conformite/mode-demo.md`](conformite/mode-demo.md) |
| 7 | Bascule de `/` vers `/app/`, accès iPad (lanceur `.bat`), finitions : mise en page sans recouvrement, panneaux repliables, erreurs lisibles | ✅ simulation (30/11) | [`../12-journal-du-projet.md`](../12-journal-du-projet.md) |
| 8 | Outils d'exploitation : **Go home**, vitesse de déplacement (Banc), Z calibré repris par l'Atelier, **suivi du stylet** (Manuel), M7 coupé aux virages, diagnostic `FFFF`, **interface en anglais** | ✅ simulation ; M7 / vitesse : essais réels partiels | § « Session du 2026-11-30 » plus bas |
| 9 | Reste : liste des appareils connectés, essais réels du front, licence définitive | à faire | |

**« Simulation » = robot et doseur simulés.** Rien de ce qui est livré n'a été essayé avec le robot réel : tout est dans [`BANC-A-TESTER.md`](BANC-A-TESTER.md), **la** liste d'essais (à dérouler avec l'utilisateur présent, robot dégagé, main sur l'arrêt d'urgence).

## Pour reprendre
1. Partir de `master` à jour (PR 1 à 14 fusionnées, dont la simulation de l'aiguille) et suivre le **process de travail** du [`CLAUDE.md` racine](../../CLAUDE.md). Priorité : la phase A de `PLAN-REFONTE-ET-VERIFICATION.md`.
2. Lire : ce fichier → la spec (§ 7.4 Recettes, § 7.2 Démo, § 12) → la maquette → le code de `webapp/front/` et `services/trajectoire.py`.
3. Méthode qui a bien marché : brainstorming court → design → plan par tâches → exécution **TDD** (un test qui échoue d'abord) → essais dans le navigateur → **une revue indépendante par un sous-agent Opus** → **une seule passe de corrections** → tableau de conformité → PR. Garder la liste des tâches de l'app à jour à chaque étape.
4. Commandes : `cd webapp && python3 -m pytest -q` (464 tests) ; `cd webapp && node --test "front/tests/*.test.mjs"` (430, Node ≥ 22 ; la forme `node --test front/tests` échoue) ; serveur : `cd webapp && VFR_PIN=aucun python3 -m uvicorn main:app --port 8000` puis `/app/` ; connecter en simulation par `POST /robot/connecter {"sim":true}` et `/doseur/connecter {"sim":true}`.

## Acquis à ne pas redécouvrir
- Sur ce robot **Z+ fait descendre** la pointe : `z_deplacement_mm` < `z_depot_mm`. Le robot simulé est armé d'office. Course : X 0-300, Y 0-320, Z 0-100 ; plateau calibré 320 × 300 mm  ; Z de dépôt : valeur calibrée dans Banc › Heights and speeds (56,56 mm le 25/11, 50 mm au dernier essai).
- **Repère du plateau** (Atelier) : `u` vers la droite, `v` vers l'avant, en mm, origine = coin arrière-gauche ; la calibration (`services/calibration.py`) le convertit en repère robot. **Lancer exige un plateau calibré.**
- `GET /api/etat` est la source unique de l'état affiché : jamais bloquant, ne lit pas le bus RS485, position lue en tâche de fond, sondé **un appel à la fois** (délai 2 s) — ne pas réintroduire de minuteur qui empile des requêtes devant ARRÊT. Champs utiles : `robot.{connecte,arme,simule,position,execution}`, `doseur.{connecte,defaut}`, `cordon_en_cours`, `cordon_actif` (le fil d'exécution tourne encore, il survit quelques secondes à ARRÊT).
- ARRÊT doit rester visible partout (la barre se compacte, le bouton ne rétrécit jamais). Toute page : `monter(conteneur, {store, appeler, sous})` renvoie sa fonction de démontage. Échap = ARRÊT global, **jamais** réassignable ni utilisé pour annuler un tracé.
- Seul `webapp/front/public/` est accessible sans session. Le serveur envoie `Cache-Control: no-cache` sous `/app/` (sans cela le navigateur gardait d'anciens modules → page blanche).
- `webapp/config.json` est la **vraie** config du banc **et n'est plus suivie par git** (depuis le 30/11) : elle est créée au premier enregistrement, les défauts sont dans `services/config.py`. Les essais manuels qui font des `PUT /api/config` la modifient (la sauvegarder avant, la restaurer après ; les tests pytest utilisent une config temporaire). **La sauvegarder à part** : elle n'est plus dans l'historique.
- **Interface en anglais** : tout ce que voit l'utilisateur (front, erreurs du serveur et des pilotes, lanceur) est en anglais ; commentaires, docstrings, docs et noms de variables restent en français. Glossaire dans `CLAUDE.md` (Atelier = Workshop, Banc = Bench, Cordon = Bead…). Piège : certains messages servent de **condition** dans le code (ex. `"robot error"` dans `janome_ethernet.py`) : les modifier ensemble.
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
- **Revue du 2026-11-25** : deux clients WebSocket peuvent empiler deux M4 ; `limites_robot` non validée ; réponses non sollicitées de M5/M6.
- **Plan 3 (Atelier)** : après Entrée un champ garde la valeur non bornée jusqu'à sa sortie ; perte de focus au premier réglage du débit d'un cordon hérité ; un champ vidé est enregistré à la valeur minimale sans avertissement ; bornes incomplètes (Z sans maximum, sinus min > max, poignée de ligne sur l'autre extrémité) ; toucher la pastille de numéro désélectionne ; recette initiale liée à l'existence du projet (config tardive) ; deux définitions de « calibré » ; une annulation en plein glissement ne remet pas l'élément en place ; le projet est perdu au rechargement (→ Recettes).
- **Plan 4** : M1–M7 listés dans [`conformite/execution-multi-elements.md`](conformite/execution-multi-elements.md).

## Session du 2026-11-30 : ce qui a changé
- **Usage réel** : `Lancer-VFR-Robot.bat` (git pull, serveur ouvert au réseau pour l'iPad, adresse affichée, navigateur) ; `/` redirige vers `/app/` (et vers la nouvelle page de code d'accès sans session).
- **Mise en page** : plus aucun élément flottant sur le plateau (barre des modes, infos, zoom, position) ; sur écran large ils passent sur les côtés (le plateau prend la hauteur) ; panneaux gauche / droit **repliables** (languettes, mémorisées) ; le plateau de l'Atelier prend le plus grand format qui tient (`container-type: size`).
- **Erreurs lisibles** : bandeau pleine largeur fermable dans l'Atelier ; diagnostic du doseur sans doublons (« non testé » quand le relais est muet) et sans conseil de fluide quand c'est le bus qui ne répond pas.
- **Banc** : port réel du doseur affiché, ports internes (Intel, Bluetooth) masqués (`/doseur/ports?tous=true` pour tout voir) ; page « Heights and speeds » = Z + **vitesse de déplacement** (`vitesse_approche_mm_s`, 1 à 100 mm/s, validée côté serveur).
- **Atelier** : un nouveau Z calibré est repris (comparaison avec la dernière valeur vue, mémorisée dans `vfr.atelier.zcalibres`, + relecture de la config toutes les 4 s).
- **Barre du haut** : **Go home** (retour 0/0/0, confirmation en deux appuis, arme si besoin), réutilise `POST /robot/retour-origine`.
- **Manuel** : **suivi du stylet** (WebSocket `suivi` / `suivi_stop`, petits M2, Z constant ; voir `docs/05`) ; indicateur de défaut du doseur masqué quand tout va bien.
- **Robot** : un refus `FFFF` ajoute l'état et les codes `F1`/`F2` ; un tronçon M7 refusé est enregistré dans `webapp/logs/` ; le tracé continu est **coupé aux virages > 110°**. Cas d'étude dans `docs/12`.
- **Journal du serveur** : `GET /api/etat` n'y apparaît plus.
- **Dépôt** : README racine, CI (`.github/workflows/tests.yml`), `.gitattributes`, `.mailmap`, `config.json` sorti du suivi, captures dans `docs/img/`.

- **Session du 2026-11-30** : suivi du stylet par à-coups (pas d'essai réel) ; détection de défaut du doseur écrite pour l'ancien contrôleur (clignotement de DI2), à revoir pour l'EC200 2.0 ; M7 à haute vitesse non caractérisé (`docs/10`) ; anciennes pages `webapp/static/` (français) encore atteignables (retirées depuis, le 2026-12-02) ; `GET /robot/preparation` confond « pas de route » et « robot muet » (voir `docs/12`, cas d'étude 3) ; pas de licence.

## Session du 2026-12-01 : retours du salon (branche `feature/retours-bench`)
Retours d'Alexis après essais sur le PC Windows du salon : voir la conception `specs/2026-12-01-retours-salon-courbes-z3d-design.md` (trois chantiers) et le plan `plans/2026-12-01-bench-nettoyage.md`.
- ✅ **Chantier 1 (Bench) livré en simulation** : calibration guidée (pavé de déplacement `manuel/pave.js`, coins pris sur la même page), « Work area » supprimée (`limites` reste le repli sans calibration), « Heights and speeds » en deux blocs « par défaut », libellé du réseau du PC. La page Manuel garde son propre pavé (volontairement).
- ✅ **Chantier 2 (courbes) livré en simulation** (branche `feature/retours-courbes`, plan `plans/2026-12-01-courbes-workshop.md`) : outil « Curve » (touche U), points Smooth / Corner avec rayon, courbe ouverte ou fermée, poignées sur le plateau, sinusoïde réglable (Amplitude, Periods). Reporté : poignée de rayon sur le plateau, insertion d'un point par clic sur la courbe (bouton « Add point after » à la place).
- ✅ **Chantier 2b (manipulation directe) livré en simulation** (plan `plans/2026-12-01-manipulation-directe.md`) : flèche de rayon sur chaque coin (tirer = arrondi en direct, plafonné à 45 % du côté), Rectangle = courbe fermée à 4 coins, un appui sur un point le bascule Smooth/Corner, poignées de la sinusoïde (↔ période, ◇ amplitude), durée d'un point en tirant, **pinceau de débit** (touche B : débit, taille, dureté, intensité, gomme, annulation) stocké comme profil `peinture` (échantillons par fraction de longueur ; serveur inchangé).
- ✅ **Chantier 3 (Z par points) livré en simulation** (branche `feature/retours-z`, plan `plans/2026-12-01-z-par-points.md`) : serveur (`z_mm` par point, tracé en lignes seulement, `POST /api/aller-a`), front (outil Height touche H : repères Z glissables, panneau Robot avec pavé, Go here, Set Z, Add point at robot ; Curve : « Mark robot position » ; boutons « Robot Z » à côté des champs Z). **M7 à Z variable jamais essayé au robot réel.**
- **Règle permanente** : tout texte visible par l'utilisateur est en anglais (voir `CLAUDE.md`).
- Reste à valider au robot réel : `BANC-A-TESTER.md`, section « Retours du salon ». M7 avec Z variable (chantier 3) jamais essayé.

- Courbe = cordon `forme: "courbe"`, `params: {points_cles: [{u, v, type: "lisse"|"coin", rayon_mm}], ferme}` ; `chemin` DÉRIVÉ (`atelier/courbe.js`). Un élément déplacé translate aussi `points_cles`. La sinusoïde se régénère depuis les extrémités de son chemin (`recalculerChemin`).

## À faire plus tard — retours d'Alexis du 2026-12-01 (finitions, non planifiées)
- **Pinceau** : aligner proprement tous les réglages de la palette ; **curseur** qui montre la dureté (anneau à dégradé : plateau plein + fondu) pour voir ce qu'on va peindre sans appuyer.
- **Cercle et spirale** : modifier après coup la taille du cercle et le **nombre de tours** de la spirale (poignées, comme la sinusoïde).
- **Lisibilité** : réarranger les panneaux, réduire les gros textes explicatifs (les passer en **infobulles au survol**, notamment dans « Flow brush »).
- **Annuler / rétablir (Ctrl+Z / Ctrl+Maj+Z) pour tout le dessin**, y compris « tout effacer » par erreur (aujourd'hui seule l'annulation des traits de pinceau existe).
- Dans le panneau d'un coin, le champ « Radius » peut afficher une valeur plus grande que le plafond géométrique d'un ancien dessin ; à normaliser au chargement.

## Session du 2026-12-01 (suite) : Atelier simplifié
Conception validée avec Alexis : `specs/2026-12-01-atelier-simplifie-design.md` ; plan : `plans/2026-12-01-atelier-simplifie.md`. Principe : **on crée à gauche, on règle à droite, et à droite on ne voit que l'élément touché.**
- **Barre de gauche** : Select, Dot, Bead, Curve, Line, Shape ▸ (Rectangle, Circle, Spiral, Sine wave). Plus d'outils Flow brush (B = bascule « Paint » de l'élément sélectionné) ni Height (H ne fait plus rien).
- **Panneau de droite** (`atelier/panneau.js`) : vue liste (éléments + recette repliée) ou vue élément (Flow : graphe + Paint + profil ; Height : résumé + Check with robot ; Shape ; réglages par défaut repliés). Juste après un dessin, « Check with robot » est mis en avant.
- **Panneau épuré (2026-12-07, branche `feature/atelier-panneau-epure`)** : un réglage = un seul endroit. Vitesse de dosage, hauteurs par défaut et latence se règlent **uniquement** dans Bench › Heights and speeds ; la recette de l'Atelier s'y réaligne à chaque lecture de la config (`ecartsAuBanc`), une vitesse propre d'élément est ignorée (décision d'Alexis : on règle le débit, la vitesse reste constante pour les accélérations du robot). Recette repliée : Material, Flow, Dot duration. Part thickness sous les éléments. Pièce 3D et image de fond = une ligne (nom, hauteur max ou taille) qui ouvre leur vue détail (Move, Check position, Outlines pour l'image, Remove). Onglet Height : « Dispense height above the part / the table ». « Check with robot » marche à nouveau avec une pièce posée (`assistantAFermer`).
- **Courbes** : plus de Smooth/Corner, **un rayon par point** (0 = coin vif), plafond 50 % du segment voisin, arrondi au dixième inférieur ; anciennes courbes migrées au chargement et à l'ajout (`normaliserPointsCles`). Un appui sur un point le choisit (réglages à droite).
- **Rectangle** : `params.modele === "rectangle"` → un seul rayon pour les 4 coins ; un sommet déplacé seul, un point ajouté ou retiré → courbe ordinaire.
- **Assistant** (`atelier/assistant-z.js`) : arrêts calculés (sommets / milieux d'arcs, bouts de ligne, 4 points du cercle, ~50 mm sinon), case Area clear obligatoire pour Go / Previous / Next, pavé Z seul (`monterPave({axes: "z"})`), Save Z here. Ancien panneau Robot (`apprentissage.js`, Go here / Set Z / Add point at robot / Mark robot position, repères posés au clic) **supprimé**.
- **Annuler / rétablir** (`projet.annuler/retablir`, Ctrl/Cmd+Z, Ctrl/Cmd+Maj+Z, Ctrl+Y ; touches lues par `e.key` pour l'AZERTY) : un glisser ou un trait = une étape ; « New » de Recettes annulable ; mises à jour automatiques (Z du Bench) hors historique.
- **Cercle / spirale** réglables après coup (`params.centre`, `rayon`, `tours` ; `projet.reglerForme`, poignée « #R ») ; **curseur du pinceau** = disque plein jusqu'à la dureté puis fondu.
- Reste : toucher iPad ; essais réels : `BANC-A-TESTER.md`, dernière section.
