# Voir l'aiguille passer en 3D avant de le faire en vrai : conception

Date : 2026-12-04. Statut : **proposée, à valider par Alexis**. Suite du [dessin sur relief](2026-12-03-relief-dessin-design.md).

## Intention
Mots d'Alexis : « pouvoir voir en simulation en 3D comment l'aiguille du doseur va passer », « régler la longueur, largeur du haut, largeur du bas », « que le cône soit
visible avant qu'on le fasse en vrai ». Et : « pour le Go home il faut toujours monter (Z tout en haut) et après voyager ».

## Objectifs
- La forme de l'aiguille se règle (longueurs et diamètres) et se voit en 3D.
- La même forme sert au **dessin** et aux **refus de collision** : ce qu'on voit est ce qui est contrôlé.
- La vue 3D anime tout le trajet prévu sur la pièce : déplacements à vide, descentes, dosage, remontées.

**Réussi si**, en simulation : changer un diamètre change le dessin et les refus ; une paroi qui passe sous un corps large est refusée et montrée en rouge avec la partie en cause ;
l'animation passe par les mêmes points et dans le même ordre que ce qui est envoyé au robot.

## Non-objectifs
- Animation sans pièce (dessin à plat) · aiguille inclinée · formes non rondes (support, câbles) · plusieurs profils d'aiguille enregistrés.
- Mémoire serveur « une pièce est posée », contrôle du JOG et du suivi du stylet : failles connues, chantier suivant.
- Retour après STOP (voir « Go home »).

## Anti-objectifs
- Une animation qui montre autre chose que ce que le robot fera.
- Un feu vert avec une aiguille différente de celle qui a servi au réglage de hauteur.

## Approches
| | Principe | Compromis |
|---|---|---|
| **A. Animation** (choisie par Alexis) | le serveur fournit le trajet complet, le navigateur l'anime | plus de travail serveur ; on voit les trajets entre éléments |
| B. Aiguille fixe | l'aiguille s'affiche à l'endroit touché | plus rapide ; ne montre pas les trajets |
| (écartée) collision calculée dans le navigateur | sur le maillage | deux calculs qui peuvent se contredire |

## Forme de l'aiguille (découpage proposé par Claude)
De bas en haut, tout rond et centré sur la pointe :

| Partie | Réglages | Défaut (= modèle actuel) |
|---|---|---|
| Aiguille | diamètre, longueur | 1 mm, 10 mm |
| Cône | diamètre bas, diamètre haut, longueur | 10 mm, 10 mm, 0 mm |
| Corps du doseur (et tout ce qui est au-dessus) | diamètre ; hauteur infinie | 10 mm |

- Réglage dans **Bench › Needle** (nouvelle sous-page), avec un aperçu de profil coté. Stocké dans `config.json` (`aiguille`), validé par le serveur
  (diamètres 0,1 à 150 mm, longueurs 0 à 150 mm, diamètre haut du cône ≥ diamètre bas).
- Les valeurs par défaut sont fictives. **Tant que l'aiguille n'a pas été enregistrée une fois, aucun lancement sur pièce** (même à blanc) ; l'animation reste visible,
  marquée « Default needle: set yours in Bench ».
- Un support ou un câble se déclare en élargissant le corps (cylindre englobant).

## Collisions
- Le diamètre de l'aiguille remplace le rayon de pointe fixe (0,5 mm) pour le calcul des hauteurs de dosage.
- Au-dessus : en tout point contrôlé, aucune matière dans le rayon d'une partie à partir de la hauteur où elle commence, avec **0,5 mm de jeu radial**.
  Le cône est découpé en tranches d'au plus 1 mm, chacune prise à son plus grand rayon et à sa plus petite hauteur (prudent).
- Le message nomme la partie : « the needle / cone / dispenser body would hit the part ».
- Pente maximale suivie : 60°, inchangée.
- Une partie qui commence plus haut que la pièce n'est pas calculée.

## Changement d'aiguille
Une autre aiguille déplace la pointe : à l'enregistrement d'une forme différente, le serveur efface le réglage de hauteur par défaut (`z_plateau_aiguille`) et
l'essai à blanc ; le projet garde l'aiguille de sa confirmation de hauteur, et une différence annule la confirmation (le serveur refuse aussi, 422).

## Animation
- Le serveur construit le trajet à partir des **mêmes fonctions** que l'exécution (densification, profil, hauteurs) : liste de tronçons
  `{type: travel | descend | dose | dwell | lift, element, points [u, v, h], duree_s}`, `h` = hauteur de la pointe au-dessus du plateau, déplacements à `H_max + marge`.
  Disponible **avant** le réglage de hauteur (extension de `POST /api/piece/{id}/apercu`). Un test compare ce trajet aux mouvements reçus par le robot simulé.
- Vue 3D : aiguille dessinée à l'échelle, boutons Play / Pause, vitesse ×1, ×4, ×16, curseur ; tracé de dosage et déplacements à vide de couleurs différentes ;
  liste des refus, un appui amène l'aiguille à l'endroit ; elle devient rouge dans une zone refusée.
- L'animation reste disponible quand il y a des refus (c'est là qu'elle sert).
- Durées indicatives (accélérations non modélisées). Toucher : iPad compris.

## Go home
En fonctionnement normal il monte déjà en Z avant tout X/Y (`retour_position_initiale`) : aucun changement. **Après un STOP**, le robot est en pause et le code envoie R3,
qui le fait revenir seul avant la montée. On ne sait pas s'il accepte une montée en Z pendant la pause : à essayer au robot, à vide (`BANC-A-TESTER`), avant de coder quoi que ce soit.

## Limites à dire à l'écran ou dans la doc
- L'animation montre le trajet **prévu**, valable seulement si la pièce réelle est à la pose affichée et l'aiguille conforme aux cotes.
- Le trajet depuis et vers 0/0/0 (tout en haut) n'est pas dessiné : l'animation commence et finit à la hauteur de déplacement.
- Aucun essai au robot réel.

## Choix laissés à la réalisation
Style exact des contrôles ; format interne du profil de rayons ; mise en cache. Cible : aperçu d'un dessin courant (1 m, pièce réelle) en moins de 2 s ;
si elle n'est pas tenue avec un corps large, le dire avant d'assouplir un contrôle.

## Tests
pytest : collisions par partie sur pièces générées (paroi à distance connue du tracé, de part et d'autre du jeu), hauteur de dosage selon le diamètre, validation des
cotes, effacement des réglages, refus sans aiguille enregistrée, trajet d'aperçu égal aux mouvements simulés. `node --test` : profil 3D, position à l'instant t,
annulation de la confirmation. Navigateur : réglage, animation, refus montrés.
