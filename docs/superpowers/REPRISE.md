# Reprise de travail — lire en premier (écrit le 2026-11-25)

Ce fichier permet de reprendre le travail sur un autre ordinateur sans le contexte de la conversation d'origine.

## Nouveau front (2026-11-25) — plan 1 livré, fusionné dans `feature/pin-acces` ; PR https://github.com/423x15/VFR_Robot/pull/1 vers `master`
- **Spécification** : `docs/superpowers/specs/2026-11-25-refonte-frontend-design.md` (validée) · **maquette** : `docs/maquette/maquette.html` (4 écrans, thèmes clair/sombre, mode démo) · **plan 1** : `docs/superpowers/plans/2026-11-25-front-socle-banc.md`.
- **Fait (plan 1, testé en simulation, vérifié dans le navigateur)** : nouveau front dans `webapp/front/` servi sous `/app/` (JS natif, sans build, polices IBM Plex embarquées), coquille (barre du haut, badges robot/doseur, position, ARRÊT, thème clair/sombre), login par PIN, `GET /api/etat`, config `z_deplacement_mm` (doit être **plus petit** que `z_depot_mm` : Z+ descend) et validation de la zone, écran **Banc** complet (mise en route, calibration, zone de travail, hauteurs Z, réseau, accès). Les **anciennes pages (`webapp/static/`) restent en service** ; la racine `/` n'est pas encore basculée vers `/app/`.
- **Tests** : `cd webapp && python3 -m pytest -q` et `cd webapp && node --test "front/tests/*.test.mjs"` (Node ≥ 22, développement seulement ; la forme « node --test front/tests » du plan ne marche pas sur Node 22).
- **Pas encore testé au banc** : tout le nouveau front a été essayé en simulation uniquement (robot et doseur simulés), jamais avec le robot réel ni sur iPad.
- **Suite** : plan 2 Manuel (JOG clavier + pavé à l'écran, doseur S/T/+/−), plan 3 Atelier (modèle d'éléments, modes Naviguer/Dessiner au stylet), plan 4 exécution multi-éléments (backend à étudier avec l'utilisateur au banc), plan 5 Recettes, plan 6 Mode démo, plan 7 finitions iPad + liste des appareils connectés + bascule de `/`.

## Plan 2 (écran Manuel) livré — branche `feature/front-manuel` (2026-11-26), simulation seulement
- **Plan** : `docs/superpowers/plans/2026-11-26-front-manuel.md`. **Fait** : écran `#/manuel` complet (`webapp/front/js/pages/manuel.js` + `manuel/{pilote,liaison,debit,touches,geometrie}.js`) : JOG continu / pas à pas, pavé tactile (événements pointer, 64 px), 3 vitesses, doseur (débit − / +, Start / Stop verrouillé, Maintenir, Retrait), défaut DI2 + Acquitter, tableau et éditeur des touches, plateau avec calibration et position. Échap = ARRÊT sur toutes les pages, accusé « Arrêt envoyé », cibles 44 px en écran tactile.
- **Décisions** : (1) Start/Stop = dosage verrouillé tant que la page envoie des battements, **coupé par le serveur après 30 s** (`DUREE_MAX_DOSAGE_S`) ; (2) un seul débit affiché pour toutes les actions de dosage (le `tension_v` des touches n'initialise que la valeur de départ) ; (3) nouvelles actions de touches `dosage_start/dosage_stop/debit_plus/debit_moins` (S, T, +, −) : **la config réelle du banc a déjà ses touches, S/T/+/− n'y apparaissent qu'après « Touches par défaut » + Enregistrer** ; (4) case unique « Zone dégagée » (robot armé requis) ; (5) pavé aligné sur les flèches : haut X−, bas X+, gauche Y−, droite Y+.
- **Vérifié en simulation** (navigateur, 768 et 1280 px) : JOG clavier, relâchement, sens opposés, pas, Start/Stop, coupure à 30 s, Échap, éditeur ; **non testé** : pavé au doigt/stylet réel (le `setPointerCapture` n'a pas été exercé), iPad, robot réel. Porte banc = tâche 8 du plan.
- **Piège rencontré** : une boucle infinie `activer → toutArreter → onChange → activer` ne se voyait pas aux tests purs ; corrigée (`activer` ne fait rien sans changement). Le volet navigateur garde des modules en cache : recharger avec `fetch(url, {cache: "reload"})`.
- **Revue finale (sous-agent Opus), corrigée** : relâcher un JOG ne coupe plus un dosage verrouillé (nouveau message WebSocket `jog_stop`, `ServiceManuel.arreter_jog`) ; − / + du débit sont inertes et grisés pendant un dosage. **Non corrigé, assumé** : un *pas* (M2 ≤ 50 mm, borné aux limites, ~2 s) en cours n'est pas interrompu par la case décochée, la perte de focus ou le changement de page — seuls ARRÊT / Échap (R4) l'arrêtent ; le M2 lancé n'est pas annulable par M6.
- **Mineurs reportés (revue)** : message d'erreur serveur « collant » (`derniere_erreur` jamais remis à zéro, réaffiché à chaque état) ; double clic sur « Reconnecter » crée une socket orpheline ; le clavier contourne le grisage de Start/Retrait en cas de défaut doseur (le serveur refuse) ; `pause()` de l'éditeur annulée par le rafraîchissement du store (la capture avale quand même la touche) ; `Minus`/`Equal` mal libellées sur clavier AZERTY, pavé numérique non lié ; appui long « Maintenir » sur iPad sans `contextmenu`/`touch-callout` bloqués ; Espace sur un bouton focalisé (activation au keyup) à tester Chrome/Safari ; keyup perdu avec Cmd sur macOS (filet 10 s).
- **Rapprochement de la maquette (fait, commit `f350b9e`)** : plateau gradué au ratio 320/300 avec croix rouge, puces d'info, pavé fléché allumé au clavier, tableau des touches réduit (Start, Stop, Maintenir, Débit ± , Retrait). Écarts gardés : position X/Y/Z en bas à droite (ne masque pas la pointe à l'origine), bloc Sécurité et bouton « Maintenir » conservés. Pas comparé côte à côte à 1024/768 px.
- **PR** : https://github.com/423x15/VFR_Robot/pull/2 (vers `master`, Auto-fix activé, non fusionnée). Reprendre le plan 3 : fusionner la PR 2 puis partir de `master` (ou empiler sur `feature/front-manuel`) ; branche neuve `feature/front-atelier`.
- **Comment reprendre au plan 3 (Atelier)** : lire ce fichier, la spec `docs/superpowers/specs/2026-11-25-refonte-frontend-design.md` (§ 7.1 Atelier, § 8 iPad/stylet, § 11 backend à fournir, § 12 découpage), la maquette (écran Atelier), puis le code de `webapp/front/` et `webapp/static/canvas.js` (ancien canvas à reprendre pour le stylet). Méthode qui a bien marché pour le plan 2 : `superpowers:writing-plans` → validation par l'utilisateur → `superpowers:executing-plans` en natif (TDD, ledger `.superpowers/sdd/<plan>/progress.md`, une revue finale par sous-agent Opus, une seule passe de corrections). Les scripts `task-start`/`task-done` exigent des titres « ### Task N » (en anglais) dans le plan.
- **Pièges rencontrés (plan 2)** : (a) une boucle de rappels `activer → toutArreter → onChange → activer` invisible aux tests purs, trouvée en regardant le navigateur : toujours ouvrir la page dans le navigateur avant de conclure ; (b) le volet navigateur garde des modules ES en cache : recharger avec `fetch(url, {cache: "reload"})` puis `location.reload()` ; (c) `sed -i` BSD (macOS) veut `-i ''` et ne gère pas `\n` dans le remplacement : utiliser Python ; (d) les événements pointer synthétiques ne passent pas `setPointerCapture` : tester le pavé par clavier/`.click()` ne prouve rien pour le tactile ; (e) la config réelle `webapp/config.json` ne contient pas les touches S/T/+/− : « Touches par défaut » puis Enregistrer pour les avoir.
- **Suite** : plan 3 Atelier (modèle d'éléments, modes Naviguer/Dessiner au stylet, liste et propriétés, sans lancer), puis plans 4 à 7 (voir plus haut).

## Plan 4 (exécution multi-éléments) livré — branche `feature/execution-multi` (2026-11-26), **simulation seulement**
- **Design** `docs/superpowers/specs/2026-11-26-execution-multi-elements-design.md` · **plan** `docs/superpowers/plans/2026-11-26-execution-multi-elements.md` · **conformité** `…-conformite.md` · **liste unique des essais robot réel : `docs/superpowers/BANC-A-TESTER.md`** (à compléter à chaque plan).
- **Fait** : `POST /api/execution` (liste de cordons et points, Z de déplacement entre éléments, essai à blanc, validation complète avant tout mouvement), `executer_point`, `executer_projet`, `valider_projet`, `ServiceRobot.deplacer_a`, `executer_cordon(..., retour_origine)` ; Atelier : Lancer (confirmation en deux temps) et Essai à blanc, case « Zone dégagée », progression par élément, verrou du plateau, suivi après rechargement. Détails : `docs/05`, `docs/06`.
- **Décision de l'utilisateur** : tout en simulation d'abord pour finir la webapp ; les essais robot sont regroupés dans `BANC-A-TESTER.md` et se feront plus tard.
- **Limites connues** : Lancer exige un plateau calibré et le doseur connecté (même à blanc) ; durée estimée hors déplacements à vide ; position du robot pendant un cordon = estimée.
- **Suite** : plan 5 Recettes (enregistrer / ouvrir / lancer, statut « testé en réel »), plan 6 **Mode démo salon** (plateau seul pour dessiner/signer, Effacer, Lancer, ARRÊT ; spec § 7.2), plan 7 finitions iPad.

## Plan 3 (Atelier, partie dessin) livré — branche `feature/front-atelier` (2026-11-26), simulation seulement
- **Plan** : `docs/superpowers/plans/2026-11-26-front-atelier.md` · **tableau de conformité maquette/spec** : `docs/superpowers/plans/2026-11-26-front-atelier-conformite.md` (à lire : il dit ce qui est vérifié, volontairement écarté ou non testé).
- **Fait** : `#/atelier` = outils (V P C L R O S N), canvas au repère du plateau (u droite, v vers l'avant, mm ; grille 10/50, graduations, numéros, déplacements à vide en pointillés, robot, poignées, zoom/déplacement), modes Naviguer/Dessiner avec brouillon + Annuler/Valider, liste réordonnable, propriétés (profils constant/rampe/sinus/perso, héritage « recette »), recette, barre du bas. Logique pure dans `webapp/front/js/pages/atelier/*.js` (modele, formes, plateau, profils, saisie, projet), DOM dans `canvas.js`, `panneau.js`, `barre.js`, `pages/atelier.js` ; tests `front/tests/atelier-*.test.mjs`.
- **Profil de débit (retour utilisateur)** : graphique V en fonction du parcours (mm) dans le panneau (`atelier/graphe.js`, logique pure dans `profils.js`) : en Perso, toucher la courbe ajoute un nœud, glisser le déplace, double appui / clic droit / bouton le retire ; rampe et constant se règlent en glissant les points ; « Perso » part de la courbe courante. Plus de tableau de nœuds en pourcentage. **Tracé coloré selon le débit** (échelle bleu-vert → orange-rouge, légende « Débit 0 V … 10 V » sur le plateau) et **repères numérotés des nœuds sur le cordon sélectionné** (mêmes numéros que le graphique, nœud choisi mis en avant) : logique pure dans `atelier/debit-trace.js` (`couleurTension`, `pointSurChemin`, `segmentsColores`) et `profils.js` (`poigneesProfil`).
- **Volontairement inactifs** : Lancer, Essai à blanc (plan 4 : exécution multi-éléments, backend), Enregistrer dans Recettes (plan 5). Aucun appel serveur d'écriture depuis l'Atelier. Le projet est un singleton de module : perdu au rechargement.
- **Décisions** : brouillon puis validation (Point : plusieurs points, une validation) ; changer d'outil annule le brouillon ; le doigt ne dessine jamais en Dessiner ; matériau en texte libre ; durée estimée hors déplacements à vide ; la spec fait foi sur la maquette (grille 10/50 mm).
- **Non testé** : stylet réel, doigt, pincement, iPad (événements synthétiques ne passent pas `setPointerCapture`) ; cibles 44 px sur écran tactile.
- **Correctif transversal** : `shell.css` place explicitement header/bandeau/page (la page glissait dans la rangée « auto » quand le bandeau d'erreur est masqué).
- **Piège** : le navigateur de l'app garde les modules en cache ; `fetch(url,{cache:"reload"})` puis `location.reload()` **dans deux appels séparés** (un rechargement dans le même script coupe le script) ; `?debug` dans l'URL expose `window.__atelier`.
- **Suite** : plan 4 (exécution multi-éléments, backend à étudier avec l'utilisateur au banc), plan 5 Recettes, plan 6 Mode démo, plan 7 finitions iPad.

## (Historique) Reprise au plan 2 (écran Manuel) — à lire en premier dans une nouvelle session
**Comment reprendre** : partir de `master` (une fois la PR 1 fusionnée), créer une branche neuve (ex. `feature/front-manuel`), lire dans l'ordre : ce fichier, la spécification `docs/superpowers/specs/2026-11-25-refonte-frontend-design.md` (surtout § 7.3 Manuel, § 8 iPad/stylet), la maquette `docs/maquette/maquette.html` (écran Manuel), puis le code du nouveau front (`webapp/front/`). **Écrire le plan 2** (`docs/superpowers/plans/…-front-manuel.md`) à partir du code réel, le faire valider, puis l'exécuter. Méthode utilisée pour le plan 1 : skills `superpowers:writing-plans` puis `superpowers:executing-plans` (TDD, un test qui échoue d'abord, journal de décisions, une revue finale par un relecteur indépendant, un seul passage de corrections).

**Périmètre du plan 2 (spec § 7.3)** : JOG continu au clavier **et pavé directionnel à l'écran** (appui maintenu = déplacement, relâchement = arrêt ; indispensable sur iPad sans clavier), 3 vitesses (5 / 7 / 47 mm/s, mesurées), mode continu ou pas à pas, doseur (débit en grand avec − et +, Start S, Stop T, Retrait R), touches réglables (réutiliser l'éditeur de `webapp/static/editeur-touches.js` et la config `touches`), alerte défaut doseur + Acquitter. Réutilise le WebSocket existant `/ws/manuel` et ses sécurités (battement 250 ms, JOG coupé au relâchement ou à la perte de battement, 10 s maximum, requêtes d'une autre origine refusées). Le Manuel du nouveau front doit aussi permettre d'amener le robot aux coins pour la calibration (le Banc renvoie aujourd'hui vers l'ancienne page `calibration.html`).

**Acquis à ne pas redécouvrir**
- Sur ce robot **Z+ fait descendre** la pointe : `z_deplacement_mm` < `z_depot_mm`. Le robot simulé est **armé d'office** (`services/robot.py`).
- `GET /api/etat` est la source unique de l'état affiché (barre du haut) : jamais bloquant, ne lit pas le bus RS485, position lue en tâche de fond. Le sondage du front est un appel à la fois avec un délai de 2 s ; **ne pas réintroduire** de minuteur qui empile des requêtes devant ARRÊT.
- ARRÊT doit rester visible partout (la barre se compacte, le bouton ne rétrécit jamais ; mesuré à 768 / 1024 / 1280 px). Toute page doit passer par `monter(conteneur, {store, appeler, sous})` et renvoyer sa fonction de démontage.
- Seul `webapp/front/public/` est accessible sans session : un module importé par une page publique doit y être (test `test_les_modules_du_login_sont_tous_publics`).
- Commandes : `cd webapp && python3 -m pytest -q` ; `cd webapp && node --test "front/tests/*.test.mjs"` (Node ≥ 22, développement seulement ; la forme `node --test front/tests` échoue). Serveur : `cd webapp && VFR_PIN=aucun python3 -m uvicorn main:app --port 8000` puis `/app/` ; connecter en simulation par `POST /robot/connecter {"sim":true}` et `/doseur/connecter {"sim":true}`.
- **Attention `webapp/config.json`** : c'est la vraie config du banc (calibration, Z dépôt 56,56). Les essais manuels qui font des `PUT /api/config` la modifient : la sauvegarder avant et la restaurer après (les tests pytest utilisent une config temporaire).
- Les polices IBM Plex sont embarquées (`front/public/fonts/`, licence OFL) ; le glyphe → n'y est pas (repli système). Pas d'emoji ni de pictogrammes (design system ViscoTec).
- Le volet navigateur de l'app affiche parfois une copie périmée d'un fichier local ; pour vérifier une page, passer par le serveur (`http://localhost:8000/app/`).

**Constats mineurs reportés de la revue du plan 1** (à traiter dans le plan indiqué) :
- Plan 2 : pas de raccourci **Échap = ARRÊT** dans le nouveau front (les anciennes pages l'ont) ; ARRÊT sans accusé visible en cas de succès ; cibles tactiles de 32 px (spec : 44 px minimum, surtout la case de sécurité et le pavé).
- Plan 7 / avant fusion de la racine : `confirm()` natif de « Supprimer la calibration » (bloque la page, ARRÊT compris, à remplacer par une confirmation à deux temps) ; « Tester le doseur » écrit AO5 = 0 V (libellé « lectures seules » faux, à refuser pendant un cordon) ; positions périmées (`perime: true`) acceptées pour « Lire Z » et les coins ; échec d'import d'une page non signalé (`front/js/main.js`) ; double envoi possible dans Mise en route si on coche pendant une action ; NaN accepté dans la config par un client forgé ; liste des appareils connectés (iPad) à faire avec un suivi des sessions côté serveur.
- Fichier vide `docs/superpowers/specs/.Rhistory` commité par erreur : à supprimer.

**Décisions déjà prises (ne pas rouvrir)** : front en JavaScript natif sans build ni framework (phase B reste à confirmer à la fin) ; ordre d'exécution des éléments = ordre du dessin ; mode démo plein écran avec Lancer protégé ; stylet = tracé continu (événements « pointer »), modes Naviguer / Dessiner avec validation ; thème clair et sombre ; l'utilisateur est présent pour tout essai qui fait bouger le robot, zone dégagée, main sur l'arrêt d'urgence.

## Objectif de l'utilisateur
Une interface pour les salons / démos ViscoTec : (1) mode **Configuration** (schéma de câblage, réseau, tests de connexion robot + doseur), (2) **pilotage manuel** du robot (JOG continu à vitesse prédéfinie + pas à pas) et du doseur **au clavier, touches paramétrables**, (3) **calibration du plateau** (orientation, limites réelles) pour que le dessin du canvas corresponde à la réalité. Les dessins sortaient parfois de la course du robot ou étaient mal orientés.

## Décisions prises
- **Phase A** (en cours) : prototype sur la webapp existante, FastAPI + JavaScript vanilla (modules ES, sans build, sans CDN). **Pas d'Astro, pas de framework.**
- **Phase B** (plus tard, après validation de A au banc) : refonte **de zéro** avec de bonnes fondations (doc `docs/09-refonte-webapp.md`), à partir de ce qui aura été prouvé. Le choix du front de B est reporté. D'où : on documente ce qu'on apprend dans `docs/02`, `03`, `06`, `10`.
- Langue du projet : français.

## Où est tout
- Conception : `docs/superpowers/specs/2026-11-25-config-jog-calibration-design.md`
- Plan d'implémentation (9 tâches) : `docs/superpowers/plans/2026-11-25-config-jog-calibration.md`
- Avancement exact : cases des tâches dans le plan, `git log` de la branche `feature/config-jog-calibration`, et la section « Avancement » ci-dessous (mise à jour à chaque push).
- Anciens docs `docs/superpowers/{specs,plans}/2026-11-08*` et `2026-11-09*` : direction antérieure (auth, produit), **non retenue**, gardés pour mémoire. L'ancien code de l'auth/PIN est dans la branche locale `backup-mac-avant-sync` du Mac d'origine (non poussée).
- `docs/11-branchements.md` : guide de câblage (Task 3).

## Faits importants (non évidents)
- JOG robot : M4 (démarrer) → M5 toutes les 100 ms → M6. Sans M5 pendant 150 ms le robot s'arrête seul. Trame M4 (ASCII) = `M4` + `00`+axe(0 X,1 Y,2 Z)+`0`+sens(`00`+/`01`−)+niveau(0 basse,1 moyenne,2 haute)+`0`+56 zéros ; checksum de l'exemple du manuel = 83 (vérifié). Le tableau du manuel dit « réservés 05/1/1 » : contradiction avec l'exemple, **à trancher au banc**. Source : NotebookLM sur les manuels — **pas une preuve** tant que non testé sur le robot.
- En Ethernet la trame est `longueur(4)+0x0303+ASCII` (pas de `$`/SUM/CR).
- Course JR3303N-BC annoncée : X 300, Y 320, Z 100 mm, **pas d'axe R**, Z+ descend vers le plateau (à vérifier). La config actuelle suppose 0-400.
- Le doseur : consigne de débit sur **AO5** dans le code (le guide de branchements dit AO1 : à confirmer physiquement).
- Mouvements robot : toujours avec l'utilisateur présent, zone dégagée, main sur l'arrêt d'urgence ; vitesse basse d'abord. Jamais de JOG niveau haute au premier essai.
- Les « portes banc » (Tasks 2 et 8 du plan) exigent l'utilisateur et le matériel (Windows, robot 192.168.200.180:10031) : s'arrêter et le demander.

## Lancer / tester
```bash
cd banc-dosage && python -m pytest -q
cd webapp && python -m pytest -q
cd webapp && python -m uvicorn main:app --port 8000   # puis POST /robot/connecter {"sim":true} et /doseur/connecter {"sim":true}
```

## Avancement

### État au 2026-11-25 (dernier push de la branche `feature/config-jog-calibration`)
Fait et poussé, **testé en simulation uniquement** (webapp 97 tests, banc-dosage 85 tests, pages vérifiées dans le navigateur en sim) :
- Task 1 JOG dans le pilote, le simulateur et la console (`jog`, `jogres`, option `--sim-eth`) ; Task 3 page Configuration + diagnostics + `docs/11-branchements.md` ;
  Task 4 `ServiceManuel` + WebSocket ; Task 5 page Pilotage manuel + touches par défaut ; Task 6 calibration (calcul, routes, application dans `executer_cordon`) ;
  Task 7 page Calibration + canvas aux dimensions du plateau + essai en L à blanc ; Task 9 éditeur de touches.
**Reste (exige l'utilisateur et le robot, Windows) :**
- ~~Task 2 — porte banc JOG~~ ✅ **faite le 2026-11-25** : M4/M5/M6 fonctionnent sur X, Y, Z (format à 2 car. par champ), résultats dans `docs/02`, `03`, `10`. Reste à vérifier au banc dans la Task 8 : butée et course réelle.
- ~~Task 8 — porte banc~~ ✅ **faite le 2026-11-25** (selon l'utilisateur : « tout est parfait ») : pilotage manuel réel OK, touches par défaut correctes sans modification, calibration des 3 coins faite (plateau 320 × 300 mm, `limites_robot` confirmées, Z dépôt 56,56 mm). L'essai en « L » et le cordon à blanc ne sont pas consignés ici.
- **Prochaine étape décidée par l'utilisateur : améliorer la webapp** (ergonomie : « pas intuitive »), les commandes fonctionnant. Puis revue finale, fusion, phase B. Côté doseur restent : délai de suck-back (≥ 150 ms + t_R) entre dosages, verrouillage CH1/CH2, détection du défaut DI2, AO au cœur de la modulation (voir `docs/04`).
- Ensuite : revue finale indépendante, puis fusion (`superpowers:finishing-a-development-branch`) ; puis phase B (refonte de zéro).
**Points mineurs connus (non corrigés)** : (a) à la fermeture d'un second client WebSocket, `arreter()` peut arrêter le JOG du premier (côté sûr) ; (b) ~~après /api/stop le thread manuel continuait~~ corrigé par la revue finale (`arreter_tous()`) ; (c) le simulateur suppose 1 mm par M5 et 150 ms de chien de garde ; (d) `limites_robot` est une valeur de config, pas lue sur le robot.
Ledger d'exécution local (non versionné) : `.superpowers/sdd/2026-11-25-config-jog-calibration/progress.md`.

### Règle suck-back (2026-11-25, poussée)
Aucun dosage n'est relancé avant 150 ms + t_R après la fin du précédent (en dur dans `ServiceDoseur`, config `suckback_t_r_s`, défaut 0,25 s). Détails et limites (manuel EC200 2.0, pas l'ancien modèle) : `docs/04-doseur.md`. **À faire au banc** : régler `suckback_t_r_s` d'après le contrôleur réel et vérifier qu'un dosage refoulé tôt ne provoque pas de défaut DI2. Restent côté doseur : verrouillage CH1/CH2 et détection du défaut DI2 (surveillance en arrière-plan).

### Défaut DI2 (2026-11-25, poussé, simulation seulement)
Surveillance de DI2 toutes les 150 ms, clignotement (≥ 2 changements en 1,5 s) = coupure du doseur + arrêt du tracé et du robot + verrouillage jusqu'à acquittement (`POST /doseur/acquitter`, bouton dans Pilotage manuel). Détails : `docs/04-doseur.md`. **À faire au banc** : provoquer un vrai défaut et vérifier. Reste côté doseur : verrouillage CH1/CH2 dans `ServiceDoseur` (le retrait CH2 n'est pas encore interdit pendant un dosage au niveau du service) ; étalonnage débit/balance.

### Verrouillage CH1/CH2 (2026-11-25, poussé, simulation seulement)
Dosage et retrait ne peuvent plus être fermés ensemble (`RelayD(..., exclusifs=((1, 2),))`, état réel lu avant chaque fermeture) ; pause minimale 70 ms avant le retrait. Détails : `docs/04-doseur.md`. Restent côté doseur : étalonnage tension ↔ débit (balance, stator monté) ; essais au banc des trois sécurités (suck-back, DI2, CH1/CH2) ; ergonomie de la webapp (différée par l'utilisateur) ; revue finale indépendante, fusion, phase B.

### Revue finale indépendante (2026-11-25, sous-agent Opus, branche entière) — corrigée et poussée
**Corrigé (constats importants, chacun avec un test d'abord en échec, `webapp/tests/test_revue_finale.py`)** :
1. `ServiceManuel.arreter()` envoie le M6 même si la coupure du doseur échoue (bus RS485 tombé).
2. Un JOG continu est coupé après **10 s** (`DUREE_MAX_JOG_S`) même si les battements continuent (filet contre un `keyup` perdu, ex. Cmd+flèche sur macOS) ; réappuyer pour continuer.
3. WebSocket `/ws/manuel` **et** toutes les requêtes d'écriture (POST/PUT/DELETE) d'une autre origine web sont refusées (`api/securite.py`, middleware) ; les clients sans en-tête Origin (curl, scripts, tests) passent. Ce n'est PAS une authentification.
4. `/api/stop` (et donc le défaut DI2) arrête aussi tous les pilotages manuels actifs (`services.manuel.arreter_tous`).
**Mineurs différés (non corrigés)** : (5) deux clients WebSocket simultanés peuvent empiler deux M4 (pas de verrou autour de `jog_demarrer`) ; (6) fenêtre de quelques µs entre le contrôle du défaut et `flash_on` : le relais peut rester fermé ≤ 0,6 s après un défaut DI2 ; (7) si un renouvellement de flash échoue > 0,6 s le cordon continue à sec sans message (refus suck-back avalé) ; (8) le diagnostic doseur écrit AO5 à 0 V même pendant un dosage ; (9) `doseur_maintenu` n'est pas refusé pendant un cordon (autre onglet) ; (10) `limites_robot` non validée (clés, longueur, min<max) ; (11) réponses non sollicitées de M5/M6 : `_requete` n'en écarte que 4 (risque de « liaison désynchronisée » sur un robot réel très bavard).
**Non jugé par le relecteur** : comportement réel du robot à un M5 après M6 ou M4 pendant un JOG ; si un arc M3 peut dépasser le plateau après lissage (seuls les points bruts sont contrôlés) ; `CHANGEMENTS_MIN = 2` (une impulsion isolée de DI2 = 2 changements déclenche un défaut : côté sûr, peut donner de faux arrêts, constante réglable dans `services/defaut.py`).
**Non corrigé aussi** : un `keyup` perdu n'est pas détecté côté navigateur (pas de preuve de vie par `keydown` répété) ; la sécurité repose sur la limite de 10 s.

### Fusion (2026-11-25)
La branche `feature/config-jog-calibration` a été fusionnée dans `master` (merge commit) après la revue finale. Reprendre depuis `master` ; la branche peut être supprimée. Restent : essais au banc des sécurités du doseur (suck-back, DI2, CH1/CH2) et des corrections de la revue, étalonnage débit/balance, ergonomie de la webapp (différée), phase B.
