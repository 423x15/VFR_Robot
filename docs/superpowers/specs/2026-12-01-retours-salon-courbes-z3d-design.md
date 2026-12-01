# Retours utilisateurs du 2026-12-01 : nettoyage du Bench, courbes, Z par points (conception)

> Statut : **à valider par Alexis** avant tout code. Rédigé après les premiers retours du banc réel (nouveau front testé sur le PC Windows du salon, iPad connecté).
> Règle de langue : tout texte visible par l'utilisateur est en **anglais** (voir `CLAUDE.md`, « Règle permanente »). Les libellés proposés ci-dessous le sont déjà.

## 1. Intention

Le front fonctionne au banc (connexion robot, iPad). Les retours montrent deux manques :

1. **Le Bench est peu clair** : la calibration oblige à faire des allers-retours entre deux pages, « Work area » ne correspond à rien de mesurable, « Heights and speeds » mélange des notions sans dire que ce sont des valeurs par défaut.
2. **Le Workshop ne sait travailler que sur un plan 2D, à un seul Z.** Or les collaborateurs doivent préparer, parfois devant le client, des dépôts sur de vraies pièces (exemple type : le contour d'un téléphone posé « de travers » sur le plateau, avec une bosse à l'endroit de la caméra). Sans caméra, **le robot lui-même sert d'instrument de mesure** : on le conduit aux points, on lit sa position, on en fait un cordon.

## 2. Trois chantiers, dans cet ordre

| # | Chantier | Taille | Dépend de |
|---|---|---|---|
| 1 | Nettoyage du Bench (+ pavé de déplacement réutilisable) | petit | — |
| 2 | Courbes dans le Workshop (courbe par points, rayons de coin, sinusoïde réglable) | moyen | — (2D seulement) |
| 3 | Z par points et mode apprentissage (« Teach by robot ») | gros | 1 (pavé de déplacement), 2 (points clés) |

Chaque chantier aura son plan d'implémentation et peut être livré seul.

## 3. Objectifs, hors-objectifs, anti-objectifs

**Objectifs**
- Calibrer un coin sans quitter la page de calibration.
- Un opérateur prépare en quelques minutes un cordon fermé ou ouvert, à Z variable, sur une pièce réelle posée n'importe comment.
- Le dessin à la souris/au doigt en 2D (démos de salon) reste exactement comme aujourd'hui.
- Les recettes déjà enregistrées continuent de fonctionner sans modification.

**Hors-objectifs (pour cette série)**
- Caméra, scan, détection de pièce.
- Déduction automatique du 4ᵉ coin d'un rectangle (petit plus possible plus tard).
- Importation de fichiers (déjà « out of scope »).
- Réglage de l'orientation de l'outil (axe R).

**Anti-objectifs (un échec même si « ça marche »)**
- Un déplacement robot déclenché sans « Area clear » cochée, ou sans que STOP soit visible.
- Un cordon à Z variable qui plante ou rate silencieusement au robot réel au lieu de refuser clairement.
- Casser les recettes ou le mode démo existants.

## 4. Contraintes

- Sécurité inchangée : robot armé obligatoire, `Area clear` pour tout mouvement, STOP toujours disponible, aucun contournement de l'arrêt d'urgence (règles de `CLAUDE.md`).
- **Z+ fait descendre la pointe** : le Z de déplacement (haut) est plus petit que tout Z de dépôt. Course Z : 0 à 100 mm.
- Tout nouveau code tourne en simulation et est testé sans matériel ; les essais robot sont ajoutés à `BANC-A-TESTER.md`.
- Pas de nouvelle dépendance, pas de framework JS, pas de build.
- **M7 n'a jamais été validé avec un Z qui change le long du tracé.** Les cibles M7 contiennent bien un Z, mais le comportement réel est inconnu.

## 5. Approches considérées

### 5.1 Où ranger le Z (décidé : A)
- **A — profil Z le long du cordon (choisi).** Le chemin reste 2D ; un cordon porte une liste `profil_z = [{s_mm, z_mm}]` (distance depuis le départ, Z à cet endroit), interpolée au moment de l'exécution comme le profil de débit (`interpoler_tensions`). Absent ou `null` → Z de la recette, donc comportement actuel. Risque faible, recettes compatibles.
- **B — un Z dans chaque point `[u, v, z]` partout.** Écartée : mêmes résultats pour l'utilisateur, mais touche tous les maillons (rééchantillonnage, lissage, segmentation, canvas, recettes), avec migration du format.

### 5.2 Où mettre le déplacement manuel du robot (décidé : composant partagé)
- **Composant « jog pad » réutilisable (choisi)** : extrait de la page Manuel (`pilote.js`, `touches.js`, `liaison.js` existent déjà et sont testés), monté dans Bench › Calibration, dans le Workshop (mode apprentissage) et dans Manuel. Une seule logique de sécurité (un axe à la fois, chien de garde, arrêt sur perte de focus).
- Liens vers la page Manuel (état actuel) : écartés, c'est la cause du retour.
- Dupliquer le code dans chaque page : écarté, la logique de sécurité serait copiée trois fois.

## 6. Chantier 1 — Nettoyage du Bench

**Calibration** (`banc/calibration.js`)
- Cliquer sur « Rear-left corner » ouvre une étape guidée dans la même carte : « Move the tip to the rear-left corner with the arrows, then press Record », avec le pavé de déplacement, la position XYZ en direct, un bouton « Record corner » et un bouton « Cancel ». Idem pour les deux autres coins. Même garde-fous que Manuel (robot armé, case `Area clear`).
- Le résultat d'un coin enregistré reste affiché. « Apply calibration » inchangé.

**Work area** (`banc/zone.js`) : **supprimée**. Vérifié : `limites` n'est lu que comme repli dans `_repere` (`trajectoire.py`) quand il n'y a pas de calibration ; la valeur par défaut de la config reste, la carte et ses champs disparaissent. La calibration est la seule référence de la zone.

**Heights and speeds** (`banc/hauteurs.js`) : réorganisée en deux blocs, avec un en-tête qui dit que ce sont des **valeurs par défaut**, modifiables par recette et par élément dans le Workshop.
- *Travel (between elements)* : « Travel Z » (hauteur de la pointe pendant les déplacements), « Travel speed ».
- *Dispensing (defaults for new drawings)* : « Dispense Z » (hauteur de la pointe pendant le dépôt), « Default work speed », « Dispense lead time ».
- Une ligne d'aide courte par champ, avec le sens Z+ (descend).
- « Read Z from the robot » reste, utilisable pour chacun des deux Z.
- Le sélecteur grisé « Single plane / By object / Variable » est **retiré** : le Z variable se règle dans le Workshop (chantier 3), pas dans le Bench.

**Manuel** : le pavé de déplacement est le même composant ; aucun changement de comportement. *(Hypothèse : le retour « faudrait pouvoir bouger le robot » visait la calibration. À confirmer.)*

**Start-up** : le libellé de l'adresse IP affichée sera précisé (« PC address on the robot network »). Petit, optionnel, ton retour disait que ce n'était pas bloquant.

## 7. Chantier 2 — Courbes dans le Workshop (2D)

**Outil « Curve »** (nouveau bouton, raccourci à choisir) : un clic ajoute un point clé ; la courbe passe par tous les points, lissée. Boutons « Close curve » / « Open curve » (basculable à tout moment).

**Points clés** : chaque point a un type.
- *Smooth* (par défaut) : la courbe passe par le point sans cassure.
- *Corner* : cassure ; un champ « Corner radius (mm) », 0 = angle vif, > 0 = angle arrondi comme en CAO (la courbe ne passe alors plus exactement par le sommet). Une poignée visuelle sur le canvas permet de régler le rayon en tirant ; le champ numérique fait foi.
- Sélection d'un point clé = déplacement à la souris/au doigt, suppression, bascule Smooth/Corner. Insertion d'un point en cliquant sur la courbe.

**Modèle** : un cordon de forme `courbe` porte `params = { points_cles: [{u, v, type, rayon_mm}], ferme }` ; `chemin` est **dérivé** (échantillonné) de ces paramètres, exactement comme `cercle` ou `spirale` dérivent de leurs `params`. Le reste de la chaîne (ré-échantillonnage, lissage, segmentation, exécution, débit) ne change pas.

**Sinusoïde** : le panneau de l'élément gagne « Amplitude (mm) » et « Periods » (nombre de périodes). Valeurs par défaut = comportement actuel (amplitude = longueur/10, 4 périodes). Modifiables après le tracé : le chemin est régénéré.

**Choix de moi (à relire)** : algorithme de courbe = spline de Catmull-Rom centripète entre points *Smooth* ; arrondi des coins par raccord circulaire/clothoïde simple. Le constructeur peut choisir un autre algorithme équivalent.

## 8. Chantier 3 — Z par points et mode apprentissage

**Modèle** : `profil_z` (voir 5.1) sur les cordons ; par défaut absent. Un point (dot) a déjà un seul Z (`z_depot_mm`), inchangé, sauf qu'on peut aussi l'apprendre par le robot. Interpolation **linéaire** entre repères, Z constant avant le premier et après le dernier (choix de moi). Validation à l'exécution : chaque Z dans la course, strictement supérieur au Z de déplacement ; sinon refus clair avant tout mouvement (comme `valider_projet`).

**« Teach by robot »** (panneau du Workshop, visible seulement si robot armé et `Area clear` cochée) :
1. Le pavé de déplacement (flèches X/Y/Z, niveau lent) pilote le robot. La position XYZ réelle est affichée en direct.
2. **Nouveau cordon / nouveau point** : « Mark point » enregistre X, Y **et** Z lus sur le robot → un point clé (courbe) avec son repère Z. Le premier point d'une courbe démarre à la hauteur de déplacement (Z = 0), on descend, on marque.
3. « Close loop » ferme la courbe sur le point 1. Les coins se règlent ensuite comme au chantier 2.
4. **Cordon existant (ou tracé à la main)** : « Teach Z » parcourt les points clés (ou des stations ajoutées en cliquant sur le cordon). Pour chacune : « Go here » (le robot va au-dessus à la hauteur de déplacement, XY seulement), on descend avec les flèches, « Set Z ». Seuls les repères marqués comptent ; les autres Z sont interpolés.
5. Un graphique « Height profile » (même composant que le profil de débit) montre le Z le long du cordon, repères éditables.

**Exécution** : le serveur calcule un Z par point du chemin dense (comme `interpoler_tensions`). Pour un cordon avec `profil_z` : **petits segments droits uniquement, pas d'arcs M3**, Z passé dans les cibles M7 ; repli M2 par segment si `trace_continu_m7` est faux. Vitesse et dosage inchangés.

**Sécurité** : pas de mouvement sans robot armé et `Area clear` ; le mode se ferme (JOG arrêté) à la perte de focus, à STOP, à la perte de liaison ; « Go here » refusé si le robot est occupé ; Z borné à la course par le serveur ; pas de dosage pendant l'apprentissage.

**Essai réel obligatoire** (à ajouter à `BANC-A-TESTER.md`) : M7 avec Z variable, sur une pente douce d'abord, vitesse lente, main sur l'arrêt d'urgence. Si le robot refuse (`FFFF`), repli documenté : M2 par segment.

## 9. Ce qui est laissé au constructeur

Algorithme exact de courbe et d'arrondi de coin ; ergonomie précise des poignées sur canvas et sur iPad (tactile) ; nom exact des raccourcis ; forme du format de recette (champs `profil_z`, `params.points_cles` ajoutés en option, sans bump de version tant que l'absence = comportement actuel) ; si l'essai à blanc suit le Z appris ; découpage en commits.

## 10. Hypothèses à confirmer

- Le retour sur Manuel concernait la calibration (section 6).
- Le Z interpolé est linéaire, Z constant hors des repères.
- Les arcs M3 sont évités pour les cordons à Z variable tant que le robot ne les a pas validés.
- « Work area » disparaît sans remplacement.
