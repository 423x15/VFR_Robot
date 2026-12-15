# 10 — Points ouverts et à valider

← [Index](README.md) · précédent : [09 Refonte](09-refonte-webapp.md)

> Ce fichier liste les **questions techniques** ouvertes. Les **essais à faire au banc** (cases à cocher) sont dans [`superpowers/BANC-A-TESTER.md`](superpowers/BANC-A-TESTER.md), la seule liste d'essais.

## Robot
| Sujet | État | À faire |
|---|---|---|
| Axe **R** | R=5° demandé en M1, N0 renvoie R=0 | vérifier si l'outil tourne, sinon R inactif sur ce montage |
| **R2** (retour origine travail) | jamais testé | tester, position exacte ? |
| **R4** : délai de ~6 s | non élucidé : arrêt instantané ou fin de segment ? | mesurer au chronomètre / vidéo ; en attendant le doseur est coupé côté PC |
| **R1** / programme 100 | jamais de réponse (B1 l'affiche parfois ensuite) | plage de numéros ? délai ? (la webapp contourne avec B1) |
| **M7 : réponse finale en retard** ? | hypothèse : `m7` arrive après l'arrêt réel | lire dans la console serveur `durée estimée` vs `réponse du robot après` ; caler `decalage_arret_dosage_s` |
| **M7 : coins et vitesse** | un tracé à 100 mm/s avec des virages de 131-172° a été refusé (`F1`=`F2`=0) ; la vitesse a été désignée cause principale ; effet des virages non isolé ; M7 à 1 point (1 mm) jamais essayé | rejouer des tracés à vitesse croissante (30, 50, 70, 100 mm/s) avec et sans virages serrés ; fixer la vitesse maximale sûre ; ajuster `ANGLE_COIN_M7_MAX_DEG` |
| **Suivi du stylet** | petits M2 : mouvement par à-coups, jamais essayé sur le robot | essai à vide, Z haut, vitesse lente ; ajuster `PAS_SUIVI_MAX_MM` ; envisager une autre approche si trop saccadé |
| Vitesse de **M1** | non réglable par la trame | inutile pour la webapp (M2 lent à la place) |
| **MT1/MT2** | toujours 0 (l'exemple constructeur met 1) | confirmer l'effet si besoin |
| Repère | Y inversé confirmé ; X non inversé ; pas de rotation | valider sur un tracé en « L » asymétrique après tout changement mécanique |
| Limites mécaniques | course X 0-300, Y 0-320 et plateau 320 × 300 mm confirmés le 2026-11-25 ; `limites` (0-400) n'est que le repli sans calibration | comportement à la butée |
| DB37 (E/S) | brochage, NPN/PNP non relevés | manuel « External Control I (I/O-SYS) » ; 0 V de l'alim 24 V sur la masse E/S, jamais le +24 V |

## MCP : photo, texte, motifs (2026-12-11 ; branché à Claude et ChatGPT, recette créée par IA dosée sur le robot réel, déclaré par Alexis le 2026-12-15)
| Sujet | État | À faire |
|---|---|---|
| **Précision d'un tracé tiré d'une photo** | quelques dixièmes de mm sur une photo de carte, jugé à l'œil sur zoom, jamais mesuré sur une pièce posée | poser la pièce, « Check position with robot », mesurer l'écart ; redresser la photo (`redresser_image`) avec les vraies dimensions |
| Images PNG 16 bits | rendues presque blanches sans erreur | convertir avant l'import |
| Image très fine (rapport > 1:1000) | message d'erreur peu clair | refuser avec un message dédié |
| Image dans la vue Live 3D (recette avec pièce) | absente (vue plate seulement) | la dessiner dans la scène 3D si utile |
| **Ctrl+Z après « New drawing »** | ramène les cordons mais pas l'image de fond | ajouter `image_fond` à l'historique |
| **Verrou des recettes** | local à chaque processus : le MCP et l'app web sont deux processus, une sauvegarde simultanée peut écraser l'autre | verrou de fichier si les deux écrivent en même temps |
| `repeter` | copies dosées rangée par rangée (pas de serpentin) | option de parcours en serpentin pour gagner du temps |
| Détection automatique de contours côté MCP | non faite (l'Atelier l'a : « Outlines from the image ») | utile pour logos nets ; cordon au milieu d'un trait épais non fait |

## Doseur
| Sujet | État | À faire |
|---|---|---|
| **Défaut de l'EC200 2.0** | la détection attend un signal qui **clignote** (ancien plug'n'dose) ; le 2.0 signale un défaut par un **niveau** fixe ; le vert « pas de défaut » n'est donc pas une preuve | lire DI2 sur l'EC200 2.0 en défaut provoqué et adapter `services/defaut.py` ; couleurs de fils du 2.0 à reporter dans `docs/11` |
| Défaut clignotant (DI2) | ✅ implémenté en simulation (lecture 150 ms, arrêt auto, verrouillage + Acquitter) ; jamais provoqué en vrai | provoquer un vrai défaut (`BANC-A-TESTER` § 4) |
| Étalonnage débit ↔ tension ↔ masse | non fait (balance) | courbe `tension_debit_V` → g/s par matériau |
| Latence démarrage / arrêt du doseur | `pre_dosage_s = 0.2` et décalage 0 = valeurs de départ | mesurer par matériau, intégrer à la recette |
| Fin du flash à l'ouverture du relais | non vérifié directement (le port COM était tenu par la webapp) | test relais seul : flash 5 s puis OFF, relire |
| Fil rose (défaut) | DI2 dans la webapp, la console `dosage_console.py` et les docs | vérifier le câblage physique (`BANC-A-TESTER` § 4) |
| Adresse AO | 2 (changée par `changer_adresse_ao.py`) | ne pas modifier |
| Port COM RS485 | COM5 (CH343) ; peut changer de prise | lister avant chaque session |

## Webapp
- Débit variable : appliqué d'après la position **estimée** (10 Hz), ✅ validé au banc le 2026-11-18 (variations marquées visibles) ; latence tension → débit non compensée (idée : `avance_debit_s`).
- Un seul client SSE supporté ; flux non permanent (voir [09](09-refonte-webapp.md)).
- `trace_continu_m7` absent de `PUT /api/config` (à éditer dans `config.json`).
- La position pendant un tracé est estimée (pas lue) ; accélérations non modélisées.
- Z variable (Z par point, relief STL) : essayé au robot (déclaré par Alexis le 2026-12-07, puis le 2026-12-12, sans mesures).

## Idées / pistes
- Lire N0 entre les tronçons M7 (liaison libre) pour recaler la position réelle.
- Reprise après arrêt : impossible par R3 (retour au départ) ; envisager de recalculer un M7 depuis le point d'arrêt estimé (nécessite de lire N0 en pause).
- COM1 (RS232) : en pause (adaptateur non détecté) ; Ethernet suffit.


## À valider au banc (ajout 2026-11-25) — voir `docs/superpowers/REPRISE.md`
- **JOG M4/M5/M6** : ✅ validé le 2026-11-25 (format, chien de garde, N0 pendant JOG, vitesses ; voir `docs/02`). Reste : comportement à la butée (`m6` non sollicité ?), course réelle des axes.
- **Course et axes** annoncés par le manuel : X 300, Y 320, Z 100 mm, pas d'axe R, Z+ vers le bas, X = avant/arrière, Y = gauche/droite → **course confirmée au banc le 2026-11-25** par la calibration des 3 coins (X 0-300, Y 0-320 ; plateau 320 × 300 mm), Z de dépôt 56,56 mm ; pas d'axe R (R reste à 0 en JOG), Z+ descend, X+ = plateau qui recule, Y+ = droite. Les limites ne sont **pas** dans `B1` (80 car., pas de champs 100-171) ; `SI`/`SH-5` non décodés.
- **Calibration** : faite sur le robot réel le 2026-11-25 avec l'ancienne page ([03](03-janome-comportements.md)) ; celle du nouveau front (Bench) et l'essai en « L » restent à faire.

## Projet / dépôt (ajout 2026-11-30)
- **Licence** : source-available, tous droits réservés (fichier `LICENSE`, provisoire ; piste : PolyForm Noncommercial 1.0.0 + licence commerciale), marques et logo exclus (voir `NOTICE.md`) ; accord écrit ViscoTec France à joindre avant le passage en public.
- ~~Anciennes pages `webapp/static/`~~ : retirées le 2026-12-02.
- **Appareils connectés** (iPad) : liste prévue, non faite. **Accès guidé iOS** à activer avant un salon (voir `BANC-A-TESTER.md`).
- **Message de la check-list réseau** : distinguer « pas de route » de « robot muet » (cas d'étude 3 de `docs/12`).
- **Branches** `feature/config-jog-calibration` et `feature/front-demo` : fusionnées, à supprimer sur GitHub si on veut un dépôt net.
- **Captures sur le banc réel** pour le portfolio (celles du dépôt sont faites en simulation).

## Aiguille et trajet animé (ajout 2026-12-04)
- **Retour après STOP** : le code envoie R3 avant toute montée en Z. Un M2 pur Z est-il accepté en pause ? (`BANC-A-TESTER`).
- Le serveur ne mémorise pas qu'une pièce est posée ; JOG, suivi du stylet et « Go home » l'ignorent.
- Aperçu d'une pièce très maillée avec un corps large : 4,5 s (188 000 triangles).
