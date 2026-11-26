# 05 — Du dessin au cordon : pipeline complet

← [Index](README.md) · précédent : [04 Doseur](04-doseur.md) · suite : [06 API](06-webapp-api.md)

Orchestration : `webapp/services/trajectoire.py::executer_cordon` (doseur) → `webapp/services/robot.py::ServiceRobot.executer_chemin` (robot).
Points d'entrée HTTP : `POST /api/trajectoire` puis `GET /api/events` (SSE) — voir [06](06-webapp-api.md).

## Étapes

| # | Étape | Où | Détail |
|---|---|---|---|
| 1 | Dessin | `static/canvas.js` | points en mm, origine haut-gauche, Y vers le bas ; optionnellement tensions de débit par point |
| 2 | Limites | `clamp_points` | bornage dans `limites` (x/y min/max) |
| 3 | **Miroir canvas → robot** | `executer_cordon` | `inverser_x/y` : `x' = x_min + x_max − x` (autour du centre des limites). **Y inversé par défaut** ([03](03-janome-comportements.md)) |
| 4 | Ré-échantillonnage | `reechantillonner(1 mm)` | courbe dense à pas constant, extrémités conservées |
| 5 | Lissage | `lisser(demi_fenêtre=5, coin 35°)` | moyenne glissante qui enlève le tremblement ; **les coins ne sont pas lissés** |
| 6 | Segmentation | `segmenter_chemin(tol = simplification_tolerance_mm = 0,8)` | gloutonne : à chaque point, plus long arc (≤170°, ≥4 pts, sens constant, tous les points à ≤ tol du cercle) vs plus longue ligne ; on garde le plus loin (ligne si égalité). Cercle ≈ 3 segments, rectangle = 4 lignes |
| 7 | Approche | `_deplacer_doucement` | M2 à `vitesse_approche_mm_s` (30) : XY à l'altitude courante, **puis** descente en Z. **Sans dosage.** |
| 8 | Démarrage du dosage | `_demarrer_dosage` | tension de débit (si constante), premier flash immédiat, thread de renouvellement, attente `pre_dosage_s` |
| 9 | **Tracé M7** | `_tracer_continu` | lignes = points de passage, arcs = point milieu + point d'arrivée, vitesse `vitesse_avance_mm_s`, dernier point = FIN. Tronçons de ≤249 points cibles. Repli `trace_continu_m7: false` → un M2/M3 par segment |
| 10 | Suivi | `_suivre_position` | thread 100 ms : position **estimée** (temps × vitesse, plafonnée à 97 % du tronçon) → événement SSE `pos` ; recalée à chaque fin de tronçon |
| 11 | Arrêt du dosage | `_arreter_dosage` | à l'arrivée estimée (+ `decalage_arret_dosage_s`), puis filet de sécurité à la fin/erreur |
| 12 | Retrait | `executer_cordon` | relais dosage ouvert, pause, `retraire(duree_retrait)`, tension de repos |
| 13 | **Retour 0/0/0** | `retour_position_initiale` | M2 lent : **Z d'abord** (0), puis XY (0/0) — dégage la pièce sans traîner la pointe |
| 14 | Fin | SSE `fin` | |

## Liste d'éléments (Atelier) — `executer_projet`
Pour chaque élément, dans l'ordre : **montée au Z de déplacement puis XY à ce Z** (`ServiceRobot.deplacer_a(..., z_en_dernier=False)`), puis
- **cordon** : `executer_cordon` avec la vitesse et le Z de l'élément, `retour_origine=False` (ni retour 0/0/0 ni `fin` intermédiaires) ; le débit suit les tensions par point envoyées par l'interface ;
- **point** (`executer_point`) : descente au Z de dépôt, `attendre_suckback`, débit, `doser(duree_s)` attendu en entier (réveillé par ARRÊT), coupure, pause + retrait, débit de repos, remontée.
Un seul retour en position initiale (Z d'abord) après le dernier élément. Essai à blanc : mêmes mouvements, aucun dosage. Un arrêt ou une erreur (liaison, défaut DI2, suck-back) coupe le dosage et interrompt tout (`erreur` une seule fois, jamais de `fin`). **Validé en simulation seulement** ; essais robot réel : `docs/superpowers/BANC-A-TESTER.md`.

## Arrêt (bouton ARRÊT, `POST /api/stop`)
1. `stop_event` positionné, état « cordon en cours » remis à faux.
2. **Doseur coupé en premier** (`arret_urgence` : relais ouverts, AO à 0).
3. **R4** envoyé dans un thread (le robot répond en ~6 s ; il s'arrête, reste en pause `00000028`).
4. Événement SSE `erreur: arrêt d'urgence`.
5. Ensuite : bouton **« ↩ 0/0/0 »** → `POST /robot/retour-origine` : R3 (sort de la pause, le robot retourne à son point de départ) puis déplacement lent Z puis XY ✅.

Un arrêt est interprété comme une **annulation** : pas de reprise de trajectoire (constaté, [03](03-janome-comportements.md)).

## Progression affichée = estimation
La liaison robot est occupée pendant un M7 : on ne peut pas lire N0. Le serveur calcule donc la position par `point_sur_segment(début, segment, s)` avec
`s = temps écoulé × vitesse` et l'envoie ~10×/s ; le canvas colore le tracé jusqu'au point le plus proche (`markPosition`, recherche vers l'avant seulement)
et place le marqueur. Les accélérations ne sont pas modélisées → petit décalage possible en début/fin de tronçon.
*Ancien bug :* les index envoyés étaient ceux de la trajectoire simplifiée alors que le canvas les appliquait à ses propres points ([08](08-lecons-pieges.md)).

## Paramètres qui comptent (voir [06](06-webapp-api.md) pour la liste complète)
`vitesse_avance_mm_s`, `vitesse_approche_mm_s`, `z_depot_mm`, `simplification_tolerance_mm`, `pre_dosage_s`, `decalage_arret_dosage_s`,
`inverser_x/y`, `trace_continu_m7`, `materiau.*`, `limites`.

## Tests
`webapp/tests/test_chemin.py` (segmentation, géométrie), `test_trajectoire.py` (orchestration avec robot/doseur factices), `test_service_robot.py`
(simulation), `banc-dosage/tests/test_janome_ethernet.py` (M1/M2/M3/M7).
