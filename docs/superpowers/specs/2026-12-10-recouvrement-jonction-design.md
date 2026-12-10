# Recouvrement de jonction des trajectoires fermées — design

Validé par Alexis le 2026-12-10.

## But
Sur un cordon fermé (cercle, rectangle, courbe fermée, contour d'une forme remplie), obtenir une jonction propre :
le débit monte progressivement, fait le tour, et redescend sur la même zone. En chaque point de la zone,
montée + descente = débit de croisière.

## Comportement
- Automatique sur toute forme fermée (`estFerme`). Les passes de remplissage ne sont pas concernées.
- Un seul réglage par élément, `recouvrement_mm` : longueur L de la zone, en mm. Absent ou `null` = automatique
  (30 mm, au plus le quart du tour). `0` = désactivé. Maximum = le tour complet (le robot fait alors deux tours).
- Trajet : départ L/2 avant la jonction, un tour, arrêt L/2 après. Longueur parcourue = tour + L.
- Rampes linéaires et symétriques, qui multiplient le profil de débit évalué au même endroit de la pièce
  (la somme des deux passages vaut donc toujours le profil).
- Jonction : au milieu du plus long côté droit s'il y en a un (au moins 5 mm) ; sinon (cercle) au point de départ du tracé.
- Atelier : réglage en mm dans l'onglet Flow ; zone surlignée sur le plateau. Enregistré avec la recette.

## Serveur
- Le suivi de débit cherche le point le plus proche seulement dans les 20 mm qui suivent : sinon, sur un tracé qui
  repasse sur lui-même, il peut sauter au second passage.
- Position estimée à ~30 Hz quand la tension est en train de changer, 10 Hz sinon.

## Approches écartées
Calculer le recouvrement côté serveur : il faudrait y redéfinir ce qu'est une forme fermée, et le dessin ne pourrait
pas montrer le trajet réel sans refaire le même calcul en JavaScript.

## Hors périmètre / à vérifier au banc
- Proportionnalité débit / tension (et zone morte à bas voltage) : non étalonnée, à corriger après essais.
- Fréquence réellement atteinte sur le bus Modbus à 9600 bauds.
- Latence du doseur et accélération du robot aux extrémités.
