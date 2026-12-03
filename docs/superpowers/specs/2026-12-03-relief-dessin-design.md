# Dessiner sur une pièce en relief (Z variable calculé depuis le STL) : conception

Date : 2026-12-03. Statut : **validée par Alexis le 2026-12-03** ; plan : [`../plans/2026-12-03-relief-dessin.md`](../plans/2026-12-03-relief-dessin.md). Seul le correctif du Z variable est codé. Remplace, pour l'usage, le « cordon de pièce » à face plate de
[`2026-12-03-stl-trajectoire-design.md`](2026-12-03-stl-trajectoire-design.md) (même branche `feature/stl-trajectoire`, non fusionnée).

## Intention
Mots d'Alexis : « gérer un Z variable » ; en important la pièce en 3D, « savoir quelle est sa hauteur en tout point », « que le robot puisse passer à cette hauteur +
marge de sécurité », et « dessiner sur la pièce qu'on voit en 3D et ou 2D ». Exemple : une face plane inclinée, le robot passe au-dessus et dose un cordon.
Constat sur ses pièces importées : l'une n'a aucune surface horizontale, la version actuelle ne propose donc rien.

## Objectifs
- La pièce est un **objet du projet** (une seule à la fois), posée sur le plateau (position, angle), visible en relief sous la grille et en 3D.
- On dessine avec les outils habituels ; le Z de chaque point vient de la surface du STL. L'aiguille suit le relief à écart constant.
- Le tracé obtenu est visible en 3D, posé sur la pièce. En 3D, toucher la pièce ajoute un point à une courbe.
- Les déplacements à vide passent au-dessus du point le plus haut, avec une marge.

**Réussi si**, en simulation : sur un plan incliné de test, tout point envoyé au robot est à l'écart voulu (± 0,2 mm au sommet de l'aiguille, voir « Largeur de l'aiguille ») ;
sur un dôme de test, un trait droit passe par-dessus sans jamais descendre sous la surface ; une paroi ou une pente trop raide est refusée avec un message.

## Non-objectifs
Aiguille inclinée (robot 3 axes) · parois verticales, dessous, contre-dépouilles · STEP · plusieurs pièces · détection de la pose par caméra · potting · agent texte.

## Anti-objectifs
- Un mouvement qui fait entrer l'aiguille dans la pièce, y compris **entre** deux points calculés.
- Une hauteur devinée : sans pièce lisible ou sans référence enseignée, rien ne part.

## Défaut existant : corrigé le 2026-12-03
`segmenter_chemin` découpait en XY seulement et chaque segment prenait le Z de son **point d'arrivée** : les hauteurs intermédiaires d'un trait droit étaient perdues
(présent dans `master` tant que la branche n'est pas fusionnée). Corrigé : à Z variable, un segment n'est accepté que si toutes les hauteurs demandées restent à moins de
0,1 mm de la droite parcourue ; jamais d'arc (`tests/test_z_variable.py`). Reste : le rééchantillonnage à 1 mm peut émousser un pic aigu (constaté : 0,16 mm).

## Approche
Retenue (Alexis, « en 3D et ou 2D ») : **la pièce en relief sur le plateau**, dessin avec les outils existants, aperçu et ajout de points en 3D.
Écartées : dessin uniquement en 3D (outils à refaire) ; Z constant au-dessus du sommet (écart variable, mauvais dosage).

## Hauteur et référence (décision d'Alexis : vérification visuelle, pas de mesures d'aiguille à saisir)
- `H(u, v)` : plus haute surface du STL à la verticale du point, après la pose ; 0 hors de la pièce (plateau). Calculée **par le serveur**, qui fait foi.
- **Réglage de hauteur** : le robot vient au-dessus du **point le plus haut** de la pièce ; l'opérateur descend la pointe à la main jusqu'à l'écart voulu, vérifie à
  l'œil, puis enregistre (`z0`). Ensuite `Z = z0 + (H_max − H)` partout (Z+ fait descendre).
- **Valeur par défaut** : on enregistre aussi `z0 + H_max` (la hauteur « plateau » de cette aiguille) dans le Banc. Elle pré-remplit la pièce suivante, qui doit quand
  même être confirmée à l'œil. À refaire à chaque changement d'aiguille.
- Tant que la hauteur n'est pas confirmée : aucun lancement. Déplacer ou pivoter la pièce annule la confirmation.
- **Essai à blanc obligatoire** : le dosage reste grisé tant qu'un essai à blanc n'a pas réussi depuis le dernier changement (dessin, pose, hauteur).

## Largeur de l'aiguille
Une hauteur enregistrée donne la position de la pointe, **pas** la largeur de l'aiguille ni de son embout : cela ne peut pas s'en déduire. Aucun champ à saisir ;
le serveur applique des valeurs fixes prudentes (pointe de rayon 0,5 mm ; corps de rayon 5 mm à partir de 10 mm au-dessus de la pointe ; pente suivie ≤ 60°) et
refuse ce qui les dépasse. L'essai à blanc, regardé par l'opérateur, reste la validation.

## Exécution
- Chemin rééchantillonné tous les 0,5 mm en XY, sans lissage, Z calculé à chaque point, découpé en droites 3D (pas d'arc), tolérance 0,1 mm, envoyé en M7.
  Les tronçons dépassant la limite du M7 sont enchaînés avec un arrêt bref (comportement existant).
- Z de déplacement imposé : `z0 − marge` (**marge 5 mm** au-dessus du point le plus haut, réglable). Négatif : pièce trop haute, refus.
- La même règle s'applique à « Check with robot ». « Go home » monte en Z avant tout XY (existant). JOG et suivi du stylet restent non contrôlés.
- Tant qu'une pièce est dans le projet : tout élément (dessiné à la main compris) suit le relief ; mode démo refusé.

## Interface (tout en anglais)
- **Import part** : la 3D s'ouvre ; « Place on table » ajoute la pièce au projet.
- Plateau : image du relief (teinte selon la hauteur) et contour ; panneau **Part** : nom, U, V, Angle, référence Z, écart de sécurité, « Remove part ».
- Bascule **Table | 3D**. En 3D : tracés posés sur la pièce ; avec l'outil Curve, un appui ajoute un point.
- Zones refusées surlignées en rouge sur le tracé, avec la raison.
- Cliquer une face (région lisse) la surligne dans les deux vues et propose **Trace border** : crée une courbe ordinaire le long de son bord, que l'on retouche.

## Données et API
- Projet et recette : `piece = {id, nom, pose, z0, marge, confirmee}` ; le STL reste dans `webapp/data/pieces/`. Fichier absent : message et lancement refusé.
- `GET /api/piece/{id}/relief` (grille de hauteurs pour l'affichage) · `POST /api/piece/{id}/hauteurs` (hauteurs d'une liste de points, pour l'aperçu et les refus).
- `POST /api/execution` accepte `piece` ; le serveur calcule les Z lui-même et ignore ceux du client.
- Le calcul reste refusé pendant un tracé ; la grille spatiale des triangles est mise en cache par pièce.
- Anciens cordons de forme `piece` (non diffusés) : retirés.

## Découpage proposé
1. ✅ Correction du Z variable existant (fait).
2. Relief, référence, sécurité, exécution (serveur, testable sans interface).
3. Pièce sur le plateau et dessin en 2D, tracé visible en 3D.
4. Ajout de points en 3D et « Trace border ».

## Tests
Pièces générées : plan incliné 30°, dôme, marche verticale, paroi, creux étroit. pytest : hauteurs théoriques, disque de pointe, collision du corps, pente,
**distance de chaque segment envoyé à la surface**, référence manquante, fichier absent. `node --test` : pièce dans le projet, pose efface la référence, recette.
Navigateur : import d'une pièce inclinée d'Alexis (locale, jamais commitée), dessin, essai à blanc simulé.

## Limites à dire
Le résultat n'est juste que si la pièce réelle est à la pose affichée : la vérification avec le robot reste obligatoire. Un tracé continu **M7 à Z variable n'a jamais
été essayé sur le robot réel** (essai A1 du plan de vérification) : à faire avant tout dosage sur une pièce.
