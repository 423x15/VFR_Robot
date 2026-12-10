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

## Suite validée le 2026-12-10 : rampe réglable et assistant

- Réglage global au Banc, `config.jonction = {longueur_mm: 30, courbure: 0}`. `longueur_mm` (5 à 100) est la longueur
  automatique (toujours plafonnée au quart du tour). `courbure` (entier -4 à +4) déforme la rampe :
  poids = t^(2^(-courbure × 0,3)) ; positif = bombée, plus de matière à la jonction ; 0 = droite. La descente est le miroir.
  Comme les hauteurs et vitesses, la recette ouverte est réalignée sur le Banc (`jonction_mm`, `jonction_courbure`).
- Atelier, onglet Flow : rampes grisées et non modifiables de part et d'autre du graphe.
- Banc › Seam ramp : lancer un cercle d'essai (essai à blanc ou dosage, case « Area clear », confirmation), chaque
  essai à côté du précédent ; puis dire ce qu'on voit : manque (courbure +1), bourrelet (courbure -1), transition
  visible (longueur +10 mm), propre (rien à changer). Chaque réponse est enregistrée aussitôt.
- MCP : `recouvrement_mm` sur `ajouter_element` et `modifier_element`.
- Hors périmètre : compensation d'un retard dû à la viscosité (à voir au banc).
