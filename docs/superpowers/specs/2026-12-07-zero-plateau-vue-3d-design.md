# Zéro du plateau, hauteurs en mm et vue 3D de l'Atelier — conception (2026-12-07)

## Intention (mots d'Alexis)
- « Pouvoir régler à quelle hauteur est réellement le plateau par rapport à l'aiguille […] une fois que tu as le 0, si on rajoute une pièce dessus, tu sais comment faire. »
- « Le régler une seule fois au début […] et on nous demande juste à quelle hauteur tu veux doser : 4 mm, 5 mm ou 2 cm. Et le robot vient direct. » Pareil sur une pièce STL.
- « Une fois qu'il est enregistré, on peut pas descendre en dessous. » Contexte : une aiguille cassée en JOG continu rapide (le robot a continué sa course après le relâchement, ~260-360 ms de chien de garde à ~47 mm/s ≈ 15 mm).
- En 3D « on a du mal à se représenter » ce qui va se passer ; voir en 3D « même quand c'est un truc 2D », avec le plateau, « comme si on était dans un logiciel de slicing » (effet waouh en démo aussi). Sans refaire un logiciel de tranchage.

## Objectifs
1. **Zéro du plateau** : Z où la pointe touche le plateau, mesuré aux trois coins pendant la calibration (plan, inclinaison visible), gardé entre les sessions, effacé quand l'aiguille change (comme `z_plateau_aiguille` aujourd'hui).
2. **Plancher** : aucun mouvement commandé par le logiciel ne descend sous le zéro du plateau ; le JOG continu est interdit près du plancher.
3. **Hauteurs en mm** : hauteur de dosage (écart pointe-surface) et hauteur de déplacement saisies en mm ; le Z robot est calculé. À plat : `Z = Z0 − écart`. Sur pièce : `Z = Z0 − (H(u,v) + écart)` (Z+ fait descendre).
4. **Vue 3D de l'Atelier** façon logiciel de tranchage, disponible **avec ou sans pièce**.

## Non-objectifs
- Pas de logiciel de tranchage (pas de couches, pas de G-code, pas de simulation de matière qui s'étale).
- Pas d'import d'image ni de détection de contours (projet suivant, conçu à part).
- Pas de mesure en plus de trois points (Alexis : « normalement c'est bon », le plateau est de niveau).
- Pas de zéro par aiguille (un seul zéro, décision d'Alexis : « souvent c'est la même aiguille »).
- Pas de correction automatique de pièce mal posée (option C écartée pour l'instant ; à reconsidérer après les essais réels).

## Anti-objectifs (échec même si « ça marche »)
- Un Z calculé sans zéro du plateau enregistré (deviner) : sans zéro, rien ne part en dosage, comme aujourd'hui sans hauteur confirmée.
- Un JOG ou un pas qui peut finir sous le plateau.
- Une recette existante qui change de hauteur réelle sans que l'opérateur le voie.
- Une vue 3D qui montre une hauteur différente de celle que le serveur enverra.

## Contraintes
- Z+ fait descendre ; course Z 0-100. Le zéro du plateau est donc la **plus grande** valeur de Z permise.
- Le serveur fait foi pour les Z (comme `trajectoire_relief.preparer`) ; le front affiche ce que le serveur calcule.
- Tout texte visible en anglais (glossaire `CLAUDE.md`) ; docs et commentaires en français.
- JS natif sans build, Three.js déjà copié dans `js/vendor` ; dépendances Python inchangées.
- Tout en simulation d'abord ; essais réels ajoutés à `BANC-A-TESTER.md`.

## Approches envisagées
- **A. Le zéro du plateau devient la seule référence** (retenue par Alexis) : hauteurs en mm, Z calculé partout ; « Check with robot » et le réglage point par point restent.
- B. Garder le réglage actuel (Z de dépôt absolu, `z0` enseigné au point haut) et ajouter le zéro comme plancher et valeur proposée : peu de changements mais on ne tape toujours pas « 5 mm ». Écartée.
- C. A + correction par pièce (l'écart constaté au point haut corrige toute la pièce) : plus juste si le STL ou la pose sont imprécis, un réglage de plus. Reportée après essais réels.

## Ce qu'Alexis a décidé
- Option A, ordre en trois livraisons (une PR chacune) : 1. zéro + plancher + sécurité du pavé ; 2. hauteurs en mm partout ; 3. vue 3D.
- Un seul zéro dans le Banc, persistant ; à refaire au changement d'aiguille.
- **Garder « Check with robot »** tel qu'il est (le robot vient au-dessus des points de dépose pour valider que la pièce est au bon endroit) et **le réglage point par point** pour les pièces complexes.
- Changer l'aspect de l'Atelier pour une vraie vue 3D type tranchage.

## Conception

### Livraison 1 — Zéro du plateau et plancher
**Mesure (décision d'Alexis : pendant la calibration, aux trois coins)** : à chacun des trois coins de la calibration XY (arrière-gauche = origine, arrière-droit, avant-gauche), l'opérateur amène la pointe **au contact du plateau** ; « Save corner » enregistre X, Y **et Z**. Le plateau devient un **plan** `Z0(u, v)` (trois points), qui donne aussi l'inclinaison : affichée après la calibration (« Table tilt: 0.3 mm over the table », avertissement au-delà de 1 mm).
- Pavé **en pas seulement** près du plateau (10 / 1 / 0,1 mm), méthode de la feuille de papier en une ligne ; case « Area clear » comme ailleurs.
- Stockage : `calibration.coins_robot` gagne le Z de chaque coin, `calibration.plan_z` = plan calculé. Une calibration sans Z (ancienne) reste valable pour XY ; le zéro est alors « non mesuré ».
- « Measure table zero again » : refait seulement les trois Z (le robot va au-dessus de chaque coin à hauteur sûre, l'opérateur descend en pas, enregistre), sans toucher au XY.
- Le Z du plan (pas le XY) est effacé quand l'aiguille enregistrée change (même mécanisme que `z_plateau_aiguille`, `api/config.py`).
- Dans ce document, `Z0` désigne la valeur du plan à l'endroit considéré.

**Plancher (serveur, une seule règle)** : quand le zéro existe, le Z maximum de toute cible = `Z0` du plan à l'XY de cette cible (plan prolongé hors du plateau). S'applique à : pas (`deplacer_relatif`), suivi du stylet, aller-à, Go home, exécution (refus à la validation), JOG.
- **JOG continu vers le bas** : refusé côté serveur si la pointe est à moins de **20 mm** au-dessus du plancher (pas seulement en rapide : au lent ~2 mm de dépassement) ; pendant un JOG vers le bas, le serveur suit `N0` et coupe (M6) en entrant dans cette bande. Le front grise la descente continue et affiche « Near the table: steps only ».
- **Pas** : un pas qui dépasserait le plancher est raboté au plancher (message « Stopped at the table »).
- Sans zéro enregistré (dont juste après un changement d'aiguille) : course 0-100, **JOG continu vers le bas limité à la vitesse lente** + rappel « Table zero not set » dans le Banc et l'Atelier. *(Choix de Claude : le moment le plus risqué est juste après le montage d'une aiguille.)*

### Livraison 2 — Hauteurs en mm partout
**Modèle** : un élément porte `hauteur_mm` (écart pointe-surface) au lieu de `z_depot_mm` ; les Z par point deviennent des écarts par point (`hauteur_par_point`). Le projet porte `hauteur_deplacement_mm` (au-dessus du plateau, ou au-dessus du point haut de la pièce s'il y en a une) au lieu de `z_deplacement_mm`. Défauts dans le Banc (« Dispense height », « Travel height », en mm).

**Calcul (serveur)** : à l'exécution, l'aperçu et l'essai à blanc, le serveur convertit :
- à plat : `Z = Z0 − hauteur` ;
- sur pièce : `Z = Z0 − (H(u,v) + hauteur)`, avec `H` de `services/relief.py` (inchangé) et les mêmes refus (pente, paroi, course) ;
- déplacement : `Z = Z0 − (H_max + hauteur_deplacement)` (H_max = 0 sans pièce).
`trajectoire_relief.preparer` prend `Z0` et l'écart au lieu de `z0` enseigné ; le refus « too tall » devient « travel height above the robot travel ».
- **Hauteur de déplacement par défaut** : 20 mm au-dessus du plateau (ou du point haut de la pièce) ; « haut de course » (Z = 0) reste possible et c'est ce que deviennent les anciens `z_deplacement_mm = 0`. *(Choix de Claude : brides et cales non dessinées.)*
- La `marge` de la pièce est **remplacée** par `hauteur_deplacement_mm` (même sens : au-dessus du point haut) ; les pièces enregistrées sont converties telles quelles. *(Choix de Claude.)*

**Pièce plate sans STL (décision d'Alexis)** : boîte, cale, feuilles de papier. Champ « Part thickness » (mm, 0 par défaut) au niveau du projet : `Z = Z0 − (épaisseur + hauteur)` pour tout élément ; déplacement au-dessus de l'épaisseur. Une pièce STL et une épaisseur ne se cumulent pas (la pièce STL prime ; le champ est masqué). Le plancher reste le plateau. L'épaisseur est enregistrée dans la recette.

**Pièce** : « Set height » (descendre à la main au point haut) disparaît comme réglage obligatoire. La confirmation de hauteur (`piece.confirmee`) n'est plus exigée ; l'**essai à blanc obligatoire** avant dosage sur pièce reste.

**Check with robot (gardé)** : il amène le robot au-dessus de chaque arrêt, à la hauteur calculée ; « Save Z here » enregistre l'**écart** en ce point (`Z0 − Z_robot − H(u,v)`), donc reste juste si l'on déplace la pièce ou si l'on remesure le zéro.

**Anciens réglages et recettes** (conversion visible) :
- Config : `z_depot_mm` → `hauteur_depot_mm = Z0 − z_depot_mm` à la mesure du zéro (proposé à l'écran, pas imposé) ; `z_plateau_aiguille` est abandonné (il contenait l'écart).
- Recettes et projet du navigateur à Z absolus : convertis à l'ouverture **si un zéro existe**, avec un bandeau « Heights converted from the old absolute Z: check before running » et le statut « testé en réel » retiré ; sans zéro, ouverture refusée au lancement (simulation permise) avec « Measure the table zero first ».

### Livraison 3 — Vue 3D de l'Atelier
- Bascule « Table | 3D » **toujours disponible**, pièce ou non.
- **Une seule scène 3D** : on étend `vue-piece.js` / `vue-traces.js` (sélection de faces et ajout de points gardés) plutôt que d'en créer une seconde. *(Choix de Claude.)*
- Scène : plateau calibré (plaque grise avec la grille 10/50 mm et le repère u/v), pièce si présente, **cordons en tubes** de la largeur estimée du cordon (réglage d'affichage, défaut 1,5 mm), **colorés selon le débit** (même échelle que le tracé 2D), points en petites gouttes, déplacements à vide en pointillés, aiguille et silhouette simple du doseur.
- **Écart visible** : au survol ou à la sélection d'un élément, cote « 5.0 mm » entre la pointe et la surface ; Z0 du plateau indiqué.
- **Lecture** : le lecteur existant (`lecteur.js`) avec une barre de progression qu'on peut tirer ; le cordon apparaît au fur et à mesure (« effet tranchage ») ; vitesse ×1 / ×4.
- La 3D affiche les Z **renvoyés par le serveur** (même aperçu que le lancement), jamais un calcul propre au front.

## Laissé au constructeur
- Découpage en tâches, noms exacts des clés et des routes, migrations (en respectant la conversion visible ci-dessus).
- Bande de 20 mm et pas 10/1/0,1 : valeurs de départ, ajustables après essais.
- Rendu 3D (matériaux, lumière, caméra par défaut), tant que la lecture reste fluide sur le PC du banc et l'iPad.
- Tests : TDD côté serveur (plancher sur chaque chemin de mouvement, conversions, calculs à plat et sur pièce) et `node --test` pour la logique pure du front.

## Essais réels à ajouter (BANC-A-TESTER)
Mesure du zéro aux trois coins (feuille de papier) et inclinaison affichée, dosage sur une boîte d'épaisseur connue, refus du JOG près du plateau, pas raboté, dosage à 2 / 5 / 20 mm à plat, sur une pièce simple, conversion d'une recette existante.
