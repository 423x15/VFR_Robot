# 03 — Comportements du robot constatés sur le matériel

← [Index](README.md) · précédent : [02 Protocole](02-janome-protocole.md) · suite : [04 Doseur](04-doseur.md)

Tout ce qui suit a été **observé** (sessions des 2026-11-14 et 2026-11-18). Détail chronologique et trames exactes : [`../CLAUDE.md`](../CLAUDE.md).

## Connexion
- Une seule connexion TCP à la fois. Pas de suivi parallèle B1/N0 depuis un 2ᵉ client pendant qu'un R3/M7 bloque la 1ʳᵉ.
  → un seul propriétaire (`ServiceRobot`), statut/position **périmés** pendant une action.
- Si le robot ne répond plus (ping KO, adaptateur Ethernet « câble débranché ») : robot éteint ou en démarrage, câble, ou pendant sorti d'External
  Run Mode. Un redémarrage du robot a plusieurs fois réglé la panne ; ensuite refaire Start Channel = Ethernet et R0.

## Mode de fonctionnement
- B1 doit afficher **mode 02**. En mode 01, R3 renvoie immédiatement `r3FFFF` (le pilote le traite comme réponse finale, sinon attente infinie).

## R0 — initialisation
`r00000`, état `00000002` → `00000008`. Le robot bouge vers ses butées. Position après init = **0/0/0**, c'est la position de dégagement utilisée par la
webapp (`POSITION_INITIALE`).

## R1 — changer de programme
Réponse unique `r1`+programme, **intermittente** (parfois aucune réponse, même en 15 s). Le programme 100 n'a jamais répondu, mais B1 l'a affiché
ensuite. La webapp vérifie toujours avec B1 (`selectionner_programme`). Cause non élucidée.

## R3 — démarrer un programme
Écho `R3` puis `r30000` après la durée du programme (programme 12 : 11,2 s). Bloquant → thread. La webapp pilote surtout par M-commandes ; R3 sert
à **sortir d'une pause** (voir R4).

## R4 — arrêt temporaire
- Accepté pendant un mouvement ; réponse unique `r40000` **tardive (~6 s)** ; le robot s'arrête (constaté visuellement) et reste en pause `00000028`.
- La réponse finale de l'action interrompue n'est **jamais envoyée** → le pilote déclare l'action interrompue 2 s après le `r40000`
  (`DELAI_APRES_R4`, `derniere_action_interrompue = True`).
- R4 à l'arrêt (standby) → `e2` (normal).
- **Sortie de pause : R3** → le robot retourne à sa position de départ en ~1 s (pas de reprise de trajectoire). Utilisé par `annuler_cycle` et
  `retour_origine` ✅ (retour en 0/0/0 après arrêt d'urgence validé le 2026-11-18, aussi après un tracé M7).
- Le dosage doit être coupé **côté PC tout de suite** (la webapp coupe le doseur avant d'envoyer R4).

## N0 — position
Échelle 0,0005 mm/compte (signé 32 bits) validée pour X, Y, Z. **R** : R=5° demandé en M1, N0 renvoie R=0 (axe inactif ou autre unité).

## M1, M2, M3, M7
Voir [02](02-janome-protocole.md). Résumé des observations :
- M1 : exact, accusé puis `m10000` en ~0,3 s ; vitesse non réglable et trop vive → remplacé par M2 lent pour l'approche.
- M2/M3 : vitesse respectée (durées cohérentes) ; **le robot s'arrête brièvement à la fin de chaque commande** → mouvements saccadés pour des courbes
  découpées en nombreux segments.
- **M7 : suppression de l'arrêt entre segments, tracé fluide** (retour d'Alexis). La réponse finale `m7` peut arriver **après** l'arrêt réel : la webapp
  coupe donc le dosage à l'arrivée **estimée** (longueur ÷ vitesse) au lieu d'attendre la réponse, et journalise `M7 : durée estimée X s, réponse du robot après Y s`.
- Approche M2 qui change Z (descente) et retour en 0/0/0 en M2 : ✅ fonctionnent.

## Repères et orientation
- L'axe **Y du robot est inversé** par rapport au canvas (origine haut-gauche, Y vers le bas) : `inverser_y = true` (confirmé au banc, 2026-11-18).
  L'axe X n'est pas inversé. Axes non permutés (pas de rotation de 90° constatée).
- Z : 0 après initialisation ; Z de dépôt réglé dans Setup (`z_depot_mm`, bouton « Lire Z » qui relit N0).
- **Sens physiques observés en JOG (2026-11-25)** : **X+ = le plateau recule** (l'outil, relativement au plateau, avance vers l'opérateur : un trait dosé en X+ avance vers soi) ;
  **Y+ = vers la droite** (vu de l'opérateur) ; **Z+ = descend** (vers le plateau). X−, Y−, Z− : sens opposés. Les touches par défaut (`services/config.py`) sont **validées au banc** via la page Pilotage manuel (2026-11-25) : flèches ↑↓ = X−/X+, ←→ = Y−/Y+, Page ↑↓ = Z−/Z+, sans correction.
- Position après essais JOG du 2026-11-25 : X = 8,87 mm, Y ≈ 0, Z = 0 (le robot n'avait pas été ramené à 0/0/0).

## JOG (M4/M5/M6) — constaté
Détail des trames dans [02](02-janome-protocole.md). Niveau 0 ≈ 5-6 mm/s (accélère si l'appui dure), niveau 1 ≈ 7 mm/s, **niveau 2 ≈ 47 mm/s**. N0 lisible pendant le JOG. Arrêt par
chien de garde 260-360 ms après le dernier M5 (≈ 0,5 mm de plus en niveau 0). M6 sans JOG actif répond `0000`. Comportement à la butée : non mesuré.

## Calibration du plateau (2026-11-25, page Calibration de la webapp)
Trois coins relevés par N0 : arrière-gauche (0, 0), arrière-droit (0, 320), avant-gauche (300, 0) → plateau **320 mm (Y) × 300 mm (X)**, origine (0, 0), axes du plateau : u = Y robot, v = X robot.
Cela correspond à la course annoncée (X 300, Y 320, Z 100) : `limites_robot` de `config.json` confirmées. Z de dépôt (pointe au contact du plateau) = **56,56 mm** (ancienne valeur 94,2 mm).
Le fichier `webapp/config.json` contient maintenant `calibration`, `limites_robot` et `touches`.

## Refus `FFFF` sans code d'erreur (2026-11-30)
`FFFF` est la réponse générique d'un refus ou d'une interruption. Le pilote relit désormais, **au moment du refus**, `B1` (état, mode, canal) et les codes `F1` (système) / `F2` (cycle), et les met dans le message (`JanomeEthernet._message_ffff`). Constaté : un refus de `M7` avec `F1` = `F2` = 0 et le robot en standby = **commande refusée avant tout mouvement** (paramètres), pas une panne. Voir [02](02-janome-protocole.md) (« M7 : virages et vitesse ») et le cas d'étude de [12](12-journal-du-projet.md). Le tronçon refusé est enregistré dans `webapp/logs/m7-refuse-*.json` (ignoré par git) : on peut le rejouer en simulation.

## Petits M2 successifs (suivi du stylet)
Chaque `M2` bloque jusqu'à l'arrivée et le robot s'arrête brièvement après : un suivi fait de pas courts (≤ 12 mm, ≤ 40 mm/s) est **saccadé** par construction. Mouvement à Z constant uniquement. Non essayé sur le robot réel.

## Ce qui n'est pas connu
Voir [10](10-points-ouverts.md) (axe R, R2, R1/programme 100, délai de R4, vitesse de M1, comportement aux coins en M7…).
