# Import d'image et détection de contours — conception courte (2026-12-07)

## Intention (mots d'Alexis)
« Importer une image sur le plateau et pouvoir auto-détecter les contours, par exemple d'un logo, d'une image, d'une personne […] sélectionner le logo et que ça fasse le tracé pour le dosage à plat. » « Normalement assez simple puisqu'on a fait les pièces 3D. »
Usage : démos clients et salons (logo du client dosé en direct), essais de dosage à plat.

## Objectifs
- Ouvrir une image (PNG, JPEG, WebP, SVG rendu par le navigateur) depuis l'Atelier, la poser sur le plateau (position, largeur en mm, proportions gardées), la voir en transparence sous le dessin.
- Détecter les contours automatiquement (seuil automatique, réglable : « Detail », « Invert », « Ignore shapes under … mm »).
- Choisir les contours (tous choisis par défaut, un appui en retire / remet un) et créer un **cordon fermé par contour**, modifiable ensuite comme tout cordon (débit, hauteur, ordre, Check with robot, vue 3D).

## Non-objectifs
- Pas de remplissage (hachures) des formes, pas de squelette (ligne médiane) d'un trait épais, pas de vectorisation fidèle d'une photo : une photo de personne donne ses grandes taches (silhouette), pas un portrait.
- L'image n'est pas enregistrée dans la recette (seulement les cordons créés) ; pas de dosage sur pièce STL depuis une image (les cordons créés restent utilisables sur une pièce, comme un dessin à la main).

## Anti-objectifs
- Des centaines de petits cordons parasites (bruit, texte minuscule) lancés par erreur : filtre de taille, plafond de 60 contours, aperçu avant création.
- Un tracé qui sort du plateau sans le dire : mêmes refus que le dessin à la main.

## Approches
- **A. Tout dans le navigateur (retenue, choix de Claude)** : le navigateur décode l'image (canvas), niveaux de gris, seuil d'Otsu, contours par « marching squares », simplification de Ramer-Douglas-Peucker. Aucune dépendance, aucun changement serveur, réactif quand on bouge le curseur.
- B. Sur le serveur en Python : il faudrait Pillow ou OpenCV pour lire les images (nouvelle dépendance, à demander), aller-retour réseau à chaque réglage.
- C. Contours par détection de bords (Canny) : donne deux traits par bord d'un logo plein ; le seuil donne un seul contour par forme, mieux adapté au cordon.

## Conception
- Module pur `atelier/image-contours.js` : `niveauxDeGris(rgba)`, `seuilOtsu(gris)`, `masque(gris, seuil, inverser)`, `contours(masque, l, h)` (boucles fermées, trous compris), `simplifier(points, tol)`, `versPlateau(contour, pose)` (pixels → mm), `filtrer(contours, tailleMinMm)`. Image réduite à 400 px de côté au plus pour le calcul.
- Panneau « Image » (`atelier/image-panneau.js`) à la place du panneau de droite, comme « Import part » : nom, U, V, largeur (mm), Detail, Invert, Ignore shapes under, nombre de contours choisis, « Create N beads », « Remove image ». L'image et les contours s'affichent sur le plateau (contours choisis en couleur, les autres en gris).
- Valeurs de départ : image centrée, largeur 100 mm (bornée au plateau), seuil d'Otsu, formes de moins de 2 mm ignorées, tolérance de simplification 0,3 mm.
- Tout texte visible en anglais.

## Laissé au constructeur
Découpage, rendu exact sur le plateau, gestion des erreurs de décodage. Tests `node --test` sur des images synthétiques (carré, anneau, deux taches, bruit).
