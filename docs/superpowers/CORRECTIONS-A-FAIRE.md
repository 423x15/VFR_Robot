# Corrections à faire avant la PR (retours d'Alexis après essai, 2026-12-01)

> **ARCHIVE (2026-12-03)** : traité et fusionné dans `master` (PR 8). Les consignes ci-dessous ne s'appliquent plus ; la prochaine étape est dans [`PLAN-REFONTE-ET-VERIFICATION.md`](PLAN-REFONTE-ET-VERIFICATION.md).

> **✅ Traité en simulation le 2026-12-01** (branche `feature/retours-z`) : conception `specs/2026-12-01-atelier-simplifie-design.md`, plan `plans/2026-12-01-atelier-simplifie.md`. Les points 1 à 4, Ctrl+Z global, les textes en infobulles, l'alignement du pinceau, le rayon normalisé au chargement et les `aria-label` sont faits. Faits ensuite : taille du cercle, taille et tours de la spirale (champ + poignée), curseur du pinceau qui montre la dureté. **Reste** : toucher iPad, essais au robot réel (`BANC-A-TESTER.md`, dernière section). Montrer à Alexis avant la PR.

> **Pour la session qui reprend (Opus) :** lire d'abord `REPRISE.md`, puis ce fichier. Alexis a **testé tout** : les fonctionnalités marchent, mais l'**ergonomie est trop chargée**. Le but n'est plus d'ajouter des fonctions : c'est de **simplifier et guider**. Utiliser `superpowers:brainstorming` avant de coder (la refonte d'interface est un vrai choix de conception : proposer 2-3 approches avec maquettes, laisser Alexis choisir). Aucune PR tant que ces corrections ne sont pas faites.

## État du code (au moment de la rédaction)
- Branche `feature/retours-z` (= `feature/retours-bench` + `feature/retours-courbes` empilées), **rien de poussé**, tout commité. Suites : `cd webapp && node --test "front/tests/*.test.mjs"` (349) et `python3 -m pytest -q` (324).
- Livré en **simulation seulement** : Bench (calibration guidée, Heights and speeds), courbes (outil Curve, rayons de coin à la poignée, rectangle à 4 coins, sinusoïde à poignées, durée du point à la poignée), **pinceau de débit** (profil `peinture`), **Z par points** (outil Height, panneau Robot, `POST /api/aller-a`, `z_mm` par point). Plans et conceptions : `plans/2026-12-01-*.md`, `specs/2026-12-01-*.md`. Essais réels à faire : `BANC-A-TESTER.md` (M7 à Z variable jamais essayé).
- Serveur de simulation : `cd <dossier du projet> && VFR_PIN=none python3 -m uvicorn main:app --app-dir webapp --port 8000` puis connecter robot et doseur simulés (`POST /robot/connecter {"sim":true}`, `POST /doseur/connecter {"sim":true}`), page <http://localhost:8000/app/>. « Go here » exige un plateau **calibré** (Bench › Calibration) ; la calibration locale est dans `webapp/config.json` (non suivi par git).
- Règles du projet à respecter : `CLAUDE.md` (racine) — **tout texte visible en anglais**, tests d'abord, sécurité robot inchangée.

## Les retours, à traiter (dans l'esprit d'Alexis : visuel, peu de boutons, guidé)

### 1. Trop d'outils à gauche : le fignolage doit être dans le panneau de droite, et « natif »
- La barre d'outils de gauche compte **8 outils de dessin** (Dot, Freehand bead, Curve, Line, Rectangle, Circle, Spiral, Sine wave) + Flow brush + Height : « un capharnaüm », « trop de boutons, trop de trucs à gérer ».
- Ce qui relève du **détail / fignolage** (pinceau de débit, hauteur Z, etc.) ne doit **pas** être un outil à choisir : ça doit apparaître **dans le panneau de droite, selon l'élément sélectionné**, automatiquement (« natif à chaque fois »). On ne choisit pas un outil « Height » : on sélectionne un cordon et les réglages utiles (débit peint, hauteurs) sont là.
- À décider avec Alexis : quels outils de création garder à gauche (peut-être 4 à 5 : point, cordon libre, courbe, ligne, formes…), où mettre les autres, comment présenter débit / hauteur dans le panneau de l'élément.

### 2. Panneau « Robot » : ne tient pas, et inutilement complexe
- Les boutons de vitesse **Slow / Medium / Fast** sont illisibles (le texte du dessous est coupé, tout est écrasé). Le panneau « Robot » (pavé de flèches, position, Go here, Set Z, Clear Z, Add point at robot…) **ne passe pas** dans la largeur du panneau.
- **Le pavé XY est inutile** pour régler la hauteur : « on s'en fiche de faire bouger en X ou en Y ». Pour la hauteur, il faut seulement **monter / descendre en Z** (le robot reste au-dessus du point).
- Revoir la taille des boutons (cibles tactiles iPad conservées) et ne garder que le nécessaire.

### 3. Rectangle : tous les coins arrondis ensemble
- Après avoir dessiné un rectangle, arrondir **un coin devrait arrondir les 4 en même temps** (même rayon). Aujourd'hui chaque coin se règle seul : Alexis obtient 16, 13, 14 mm, « c'est pas pratique », surtout qu'on vise la précision.
- Pour une **courbe** libre : pas obligé de lier les coins. Pour **rectangle / carré** : rayon commun (garder la possibilité d'un réglage individuel éventuellement, mais le défaut = lié). Penser à l'affichage d'un seul champ de rayon pour le rectangle.

### 4. Réglage de la hauteur : un parcours guidé, point par point (le cas d'usage : le contour d'un téléphone)
Scénario d'Alexis, à reproduire fidèlement :
1. Il pose le **téléphone** sur le plateau. Il dessine son **rectangle**, confirme, règle ses arrondis (cf. point 3).
2. Il veut **régler la hauteur** : « un endroit pour me dire : là, je règle la hauteur ».
3. Le robot **vient au-dessus du premier point dessiné** (Z de déplacement). Si le point n'est pas bon, **Alexis bouge le téléphone** (ou le point) pour que ce soit juste.
4. Il demande d'aller au **deuxième angle** : le robot y va ; si le téléphone était mal orienté, il le réoriente, etc.
5. À chaque point : « là, tu viens là. Ok. Ensuite je te **descends en Z** » (**sans bouger en X/Y**), il s'arrête quand la pointe est au bon niveau, « ok, c'est bon, **maintenant tu enregistres** », puis **on passe au suivant** (point 2, 3, 4…).
- Donc : **un assistant pas à pas** (point 1/4 → « Go » → « descendre / remonter en Z » → « Enregistrer ce Z » → « Suivant »), qui parcourt automatiquement les **points clés du rectangle ou de la courbe**, sans que l'utilisateur ait à placer lui-même des repères ni à choisir un outil. Le pavé XY, les repères posés au clic, « Add point at robot » ne sont pas ce qu'il attend ici.
- Prévoir : bouton « précédent / suivant », indication du point courant sur le plateau, possibilité de refaire un point, fin de l'assistant avec le profil de Z résultant visible. S'appuie sur `points_cles[i].z_mm`, `POST /api/aller-a` et le JOG Z du pavé existant (`manuel/pave.js`), à ne pas réécrire inutilement.

## Finitions déjà notées plus tôt (toujours valables)
- **Pinceau** : aligner proprement tous les réglages de la palette ; **curseur** qui montre la **dureté** (anneau à dégradé : plateau plein + fondu) pour voir ce qu'on va peindre sans appuyer.
- **Cercle et spirale** : modifier après coup la **taille du cercle** et le **nombre de tours de la spirale** (poignées, comme la sinusoïde).
- **Lisibilité** : « ça part dans tous les sens », gros textes explicatifs (notamment dans « Flow brush ») à passer en **infobulles au survol** ; réarranger les panneaux.
- **Ctrl+Z / Ctrl+Maj+Z** pour tout le dessin (y compris un « tout effacer » par erreur). Aujourd'hui seule l'annulation des traits de pinceau existe.

## Défauts connus relevés par l'assistant (non signalés par Alexis)
- Le champ « Radius » d'un coin peut afficher une valeur plus grande que le plafond géométrique d'un ancien dessin (113,6 vu) ; normaliser au chargement.
- Non testés : « Add point at robot », « Mark robot position », le toucher à l'iPad (en mode Draw un doigt navigue au lieu de dessiner, comme avant ; les poignées se tirent au doigt en mode Navigate).
- Les boutons du panneau Robot portent une infobulle `title` : le nom accessible affiché par certains outils est l'infobulle et non le libellé (à reprendre avec `aria-label`).
- Pas de relecture indépendante des 30 commits.

## Idée de méthode
1. `superpowers:brainstorming` : relire ce fichier + `REPRISE.md`, regarder l'interface actuelle (serveur de simulation), proposer à Alexis **une maquette simplifiée** de l'Atelier (barre d'outils réduite, panneau d'élément contextuel, assistant de hauteur) avant tout code.
2. Plan court (`superpowers:writing-plans`), exécution en simulation, essais navigateur, **montrer à Alexis avant la PR**.
