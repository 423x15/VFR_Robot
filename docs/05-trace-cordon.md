# 05 — Du dessin au cordon : pipeline complet

← [Index](README.md) · précédent : [04 Doseur](04-doseur.md) · suite : [06 API](06-webapp-api.md)

Orchestration : `webapp/services/trajectoire.py::executer_cordon` (doseur) → `webapp/services/robot.py::ServiceRobot.executer_chemin` (robot).
Points d'entrée HTTP : `POST /api/execution` puis `GET /api/events` (SSE) — voir [06](06-webapp-api.md).

## Pannes du doseur pendant un cordon
Deux renouvellements de dosage ratés de suite, ou trois écritures de consigne ratées de suite : dosage coupé, suite du chemin
annulée, robot arrêté (R4), erreur affichée. Un échec du retrait ou de la remise à la consigne en fin de cordon est aussi une
erreur : le tracé n'est jamais déclaré réussi. Testé en simulation seulement (`webapp/tests/test_panne_doseur.py`).

## Étapes

| # | Étape | Où | Détail |
|---|---|---|---|
| 1 | Dessin | `front/js/pages/atelier/canvas.js` | points en mm, origine haut-gauche, Y vers le bas ; optionnellement tensions de débit par point |
| 2 | Repère et limites | `_repere` | plateau **calibré** (obligatoire pour `POST /api/execution`) : plateau → robot, tout point hors plateau ou course est **refusé**. Sans calibration (repli interne) : bornage dans `limites` |
| 3 | Miroir (sans calibration seulement) | `_repere` | `inverser_x/y` : `x' = x_min + x_max − x` (autour du centre des limites) ; **ignorés** dès que le plateau est calibré |
| 4 | Ré-échantillonnage | `reechantillonner(1 mm)` | courbe dense à pas constant, extrémités conservées |
| 5 | Lissage | `lisser(demi_fenêtre=5, coin 35°)` | moyenne glissante qui enlève le tremblement ; **les coins ne sont pas lissés** |
| 6 | Segmentation | `segmenter_chemin(tol = simplification_tolerance_mm = 0,8)` | gloutonne : à chaque point, plus long arc (≤170°, ≥4 pts, sens constant, tous les points à ≤ tol du cercle) vs plus longue ligne ; on garde le plus loin (ligne si égalité). Cercle ≈ 3 segments, rectangle = 4 lignes |
| 7 | Approche | `_deplacer_doucement` | M2 à `vitesse_approche_mm_s` (30) : XY à l'altitude courante, **puis** descente en Z. **Sans dosage.** |
| 8 | Démarrage du dosage | `_demarrer_dosage` | tension de débit (si constante), premier flash immédiat, thread de renouvellement, attente `pre_dosage_s` |
| 9 | **Tracé M7** | `_tracer_continu` | lignes = points de passage, arcs = point milieu + point d'arrivée, vitesse `vitesse_avance_mm_s`, dernier point = FIN. Tronçons de ≤249 points cibles, **coupés aux virages > 110°** (arrêt bref au coin). Repli `trace_continu_m7: false` → un M2/M3 par segment |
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

## Suivi du stylet (écran Manuel) — 2026-11-30, simulation seulement
But : attraper le point rouge (position du robot) au doigt ou au stylet et le robot suit. Le plateau du Manuel est dans le **repère du robot** (horizontal = Y, vertical = X) : la cible part en mm, sans calibration.
- **Front** (`front/js/pages/manuel.js`, logique pure dans `manuel/suivi.js`) : l'interrupteur « Stylus follow » est actif seulement si « Area clear » est cochée et le robot armé ; on n'attrape le point que de près (44 px) ; la cible est envoyée au plus toutes les 40 ms puis **renvoyée toutes les 100 ms** tant que le point est tenu ; relâcher envoie `suivi_stop`.
- **Serveur** : WebSocket `/ws/manuel`, messages `suivi {x, y}` et `suivi_stop` ; `ServiceManuel.suivre` garde la **dernière cible** (pas de file) et un fil envoie des **M2 de 12 mm au plus** (`PAS_SUIVI_MAX_MM`), à `min(vitesse de déplacement, 40 mm/s)`, **à Z constant**, cible bornée à `limites_robot`.
- **Gardes** : sans nouvelle cible pendant 0,6 s la poursuite s'arrête ; STOP / Échap / onglet masqué / liaison fermée / case décochée coupent le suivi ; JOG, tracé et suivi s'excluent (`ServiceRobot._exiger_pret`).
- **Limite assumée** : le robot s'arrête brièvement entre deux pas (mouvement par à-coups). Alternatives écartées : JOG (un seul axe à la fois), M7 (non interruptible).

## Valeurs par défaut de l'Atelier
La recette de l'Atelier est mémorisée dans le navigateur (`vfr.atelier.projet`) ; ses Z viennent de `config.json` (Banc › Heights and speeds). Quand le Z calibré change, `zCalibresChanges` (`pages/atelier/modele.js`) le détecte (comparaison avec `vfr.atelier.zcalibres`) et l'Atelier le reprend, même pour un projet issu d'une recette enregistrée (il devient « non enregistré »). Les éléments qui ont leur propre Z de dépôt le gardent. La **vitesse de déplacement** (`vitesse_approche_mm_s`) s'applique à l'approche, aux montées / descentes en Z, au retour 0/0/0 et à Go home.


## Z variable le long d'un cordon — 2026-12-01, simulation seulement
- **Modèle (front)** : des *repères* `[fraction de la longueur, Z mm]`. Courbe : `points_cles[i].z_mm` (le Z suit le point) ; autres cordons : `profil_z.reperes`. `reperesZ` / `zA` / `zParPoint` (`atelier/hauteur.js`) : interpolation linéaire, constant avant le premier et après le dernier, sans repère = Z de dépôt de la recette (comportement d'avant).
- **Requête** : `POST /api/execution` accepte, pour un cordon, `z_mm` (un Z par point de `points`) en plus de `z_depot_mm`. Le serveur refuse (422, avant tout mouvement) une longueur différente, une valeur non finie, hors course Z, ou **≤ Z de déplacement** (Z+ fait descendre la pointe).
- **Tracé** : le Z est interpolé sur le chemin ré-échantillonné comme les tensions ; **lignes seulement, aucun arc M3** (`segmenter_chemin(arcs=False)`), un Z par cible M7 / par `ligne_a`. L'approche se fait à Z de déplacement puis descend à `z[0]`.
- **Jamais essayé au robot réel** : M7 avec un Z qui change. Voir `superpowers/BANC-A-TESTER.md`.
- **Aller au-dessus d'un point** (« Go here ») : `POST /api/aller-a` `{u, v, z_deplacement_mm?}` (plateau calibré obligatoire) ; Z d'abord puis XY, lentement ; 403 non armé, 409 occupé / pas en standby, 422 cible refusée, 503 robot absent.

## Aiguille et trajet animé (pièce STL) — 2026-12-04, simulation seulement
- Forme (`services/aiguille.py`, `config.json` › `aiguille`) : aiguille (diamètre, longueur), cône (diamètres bas et haut, longueur), corps du doseur (diamètre, sans limite de hauteur). Rayon de pointe = diamètre / 2 pour la hauteur de dosage ; cône et corps contrôlés avec 0,5 mm de jeu, cône en tranches d'au plus 1 mm.
- Lancement sur pièce : aiguille enregistrée obligatoire et identique à celle du réglage de hauteur (empreinte `piece.aiguille`). Changer de forme efface `z_plateau_aiguille` et l'essai à blanc.
- Trajet (`services/trajet.py`) : `travel` · `descend` · `dose` / `dwell` · `lift` par élément, hauteurs au-dessus du plateau, calculé par les mêmes fonctions que l'exécution (`test_trajet_egal_aux_mouvements_du_robot`). Le trajet depuis et vers 0/0/0 n'y figure pas.
- Vue 3D (`atelier/lecteur.js`) : lecture ×1 / ×4 / ×16, curseur, refus touchables ; durées indicatives. Le navigateur ne calcule aucune collision.
- Coût mesuré (1 m de dessin, corps de 40 mm) : ≤ 0,15 s pour des pièces de 9 000 triangles, 4,5 s pour une pièce de 188 000 triangles (au-dessus de la cible de 2 s).

## Recouvrement de jonction des formes fermées (2026-12-10, simulation seulement)
Calculé côté front (`atelier/recouvrement.js`, appliqué par `execution.js`) : le robot part L/2 avant la jonction, fait
le tour et s'arrête L/2 après ; le débit monte de 0 au profil sur les L premiers mm et redescend sur les L derniers.
`recouvrement_mm` par élément (absent = 30 mm, au plus le quart du tour ; 0 = désactivé ; maximum = un tour).
Jonction au milieu du plus long côté droit, sinon au départ du tracé (cercle).
Serveur : le point courant n'est cherché que vers l'avant et à proximité (`FENETRE_SUIVI_MM`), et la position est
estimée à ~30 Hz quand la tension change (`PERIODE_RAMPE_S`).
