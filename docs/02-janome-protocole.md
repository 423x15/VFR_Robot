# 02 — Protocole du robot Janome JR3303N-BC (Ethernet)

← [Index](README.md) · précédent : [01 Architecture](01-architecture.md) · suite : [03 Comportements constatés](03-janome-comportements.md)

Sources : documentation constructeur « External Control II (COM) » (famille JR) et « Communication Control » (Ethernet), lues directement ou via un outil de questions-réponses sur le PDF, **toujours revérifiées
par un essai sur le robot** (voir [08](08-lecons-pieges.md)). Les mêmes commandes ASCII existent en COM1 (RS232, pas utilisé : adaptateur non détecté).

## Liaison
- IP robot `192.168.200.180`, masque `255.255.255.0`. PC en IP statique `192.168.200.250/24`
  (`netsh interface ip set address name="Ethernet" static 192.168.200.250 255.255.255.0`, invite administrateur).
- TCP port **10031** (contrôle externe). **Ne jamais utiliser 10030** (logiciel officiel Janome). **Une seule connexion à la fois.**
- Réglages pendant obligatoires, sinon le robot ne répond à rien (pas même au ping) : `MODE → External Run Mode` et
  `MODE → Administration → Administration Settings Mode → Start Channel → Ethernet`.

## Trame Ethernet ✅
```
longueur (4 octets, big-endian, trame ENTIÈRE y compris ces 4 octets) | 0x03 0x03 | ASCII : cmd + sous_cmd + données
```
Exemple R0 : `00 00 00 08 03 03 52 30`. Pas de `$`, de SUM ni de CR (ça, c'est le COM1).
Hôte → robot : majuscules. Robot → hôte : minuscules.

Réponses :
- Lecture (B0, B1, N0, K1…) : une réponse minuscule avec les données.
- **Action** (R0, R3, M*) : d'abord un accusé **temporaire** (écho de la commande en majuscules, sans données), puis la réponse **finale**
  `r…`/`m…` à la fin du mouvement : `0000` = OK, `FFFF` = −1 = erreur.
- **R1 et R4** : réponse **unique** (pas d'accusé).
- Erreurs : `e0` liaison, `e1` délai, `e2` commande inconnue / non valable dans cet état, `e4` SUM.
- Refus immédiat d'un départ : `r3FFFF` sans accusé (ex. mode ≠ External Run).

## Commandes
| Cmd | Rôle | Données | État |
|---|---|---|---|
| B0 | infos robot | — | ✅ |
| B1 | statut | — | ✅ (`decoder_b1`, voir ci-dessous) |
| N0 | position courante | — | ✅ |
| N1, F1, F2, I0 | divers lectures | — | ✅ lues |
| K0 / K1 | lecture E/S | K0 : type sur **4 hex** ; K1 : type 4 hex + numéro 8 hex | ✅ |
| R0 | servos ON / initialisation mécanique (le robot bouge) | — | ✅ |
| R1 | choisir le programme | numéro 4 hex | ✅ intermittent |
| R2 | retour origine travail | — | ❌ jamais testé |
| R3 | démarrer le programme sélectionné | — | ✅ |
| R4 | arrêt temporaire | — | ✅ (réponse tardive, voir 03) |
| M1 | PTP (vitesse du robot, non réglable) | position(56) | ✅ |
| M2 | ligne CP | vitesse(4) + position(56) | ✅ |
| M3 | arc CP | vitesse(4) + milieu(56) + vitesse(4) + fin(56) | ✅ |
| **M7** | **chemin continu sans arrêt** | N(4) + (N−1)×[vitesse(4)+type(4)+position(56)] | ✅ |
| M4 / M5 / M6 | JOG (démarrer / entretenir / arrêter) | voir section JOG | ✅ |
| K2…K9, R5/R7/R8/R9, S*, J* | divers | — | non implémentés, non testés |
| **F8** | changer l'IP du robot | — | ⛔ jamais |
| **T3** | redémarrage à distance | — | ⛔ jamais |

## B1 : statut ✅
Données : `mode(2) sous-mode(2) canal(2) extension(2) programme(4) état(8) …`
Exemple vu : `02 00 04 00 0001 00000008` = mode **02** (Run externe), canal **04** (Ethernet), programme 1, état **standby**.

| Champ | Valeurs |
|---|---|
| mode | `02` Run (externe) — **requis** (en `01`, R3 est refusé) |
| canal | `04` Ethernet |
| état | `00000002` attente d'init · `00000003` init en cours (doc) · `00000008` standby · `00000028` arrêt temporaire (pause) · `00000029` en marche (doc) · `00001100` arrêt d'urgence (doc) |

## Encodage d'une position (56 caractères hex) ✅
`00000001` (Righty) + X + Y + Z + R + MT1 + MT2, chaque champ **8 hex, entier signé 32 bits, 0,0005 mm (ou °) par compte**.
Exemple : X = 5 mm → `00002710`. MT1 = MT2 = 0 (utilisé partout ; le manuel autorise 1 aussi). **R non confirmé** (voir [10](10-points-ouverts.md)).

## Vitesse (M2, M3, M7) ✅
4 hex, **pas de 0,1 mm/s** : 10 mm/s = `0064`, 20 mm/s = `00C8`, 50 mm/s = `01F4`. Plafond logiciel de la webapp : 100 mm/s.

## M1 — PTP
`M1` + position(56). Réponse : accusé `M1`, puis `m10000`. La vitesse est celle du robot (brutale) → **à éviter** pour les approches ; la webapp
utilise M2 lent à la place.

## M2 — ligne CP
`M2` + vitesse(4) + position(56) (60 car. de données). Point de départ = position courante. (0,0,0)→(10,0,0) à 10 mm/s : 1,2 s, arrivée exacte.

## M3 — arc CP
`M3` + vitesse1(4) + milieu(56) + vitesse2(4) + fin(56) (120 car.). Le point intermédiaire doit être **vers le milieu de l'arc**, sinon
erreur 22 « CP Speed Over ». Demi-cercle R=5 à 10 mm/s : 1,8 s.

## M7 — chemin continu ✅ (validé : mouvements fluides)
```
"M7" + N(4 hex) + répétition (N−1) fois de : vitesse(4) + type(4) + position(56)      → 64 caractères par point cible
```
- **N** = nombre de points **y compris le point de départ** (= position courante du robot) : de 2 à **250** → 1 à 249 points cibles.
- **type** : `0000` passage (ligne vers ce point, on continue) · `0001` point intermédiaire d'arc (vers le milieu, suivi de son point d'arrivée) ·
  `0002` **dernier point** (un seul, tout à la fin).
- La vitesse d'un bloc s'applique au segment du point précédent vers ce point.
- Réponses : accusé `M7` puis `m70000` à l'arrêt complet au dernier point.
- Exemple constructeur (bloc P2, 50 mm/s, passage, X=100 Y=0 Z=10 R=10°) : `01F4` `0000` `00000001 00030D40 00000000 00004E20 00004E20 00000000 00000000`
  → reproduit à l'identique par `JanomeEthernet._encoder_*` (test `test_m7_bloc_conforme_a_l_exemple_constructeur`). L'exemple du manuel
  met MT1=MT2=1 ; nous utilisons 0.
- Au-delà de 249 points cibles : découper en plusieurs M7 (arrêt entre deux tronçons) — fait par `ServiceRobot._tracer_continu`.
- Pilote : `JanomeEthernet.chemin_continu(points, vitesse_mm_s)` avec `points = [(x, y, z, type), …]` et constantes `M7_PASSAGE/M7_ARC/M7_FIN`.
  Contrôles : au moins 1 point, dernier = FIN et seul FIN, un arc suivi de son point d'arrivée.

### M7 : virages et vitesse (constat du 2026-11-30)
Un tracé de stylet (vitesse **100 mm/s**, virages de 131°, 140°, 172° et 154° enchaînés, un retour en arrière de 1 mm) a été **refusé** : `m7FFFF`, état standby, mode Run, canal Ethernet, `F1` et `F2` **à zéro** (le robot refuse avant de bouger, ce n'est pas une panne en mouvement). Le test suivant a désigné la **vitesse trop élevée** comme cause principale ; l'effet des virages serrés reste à caractériser.
- Le pilote coupe donc le chemin en plusieurs M7 aux virages de plus de `ANGLE_COIN_M7_MAX_DEG` = **110°** (`ServiceRobot._tracer_continu`) : le robot s'arrête brièvement au coin, comme avec M2/M3. Les angles droits restent enchaînés.
- Un M7 à **un seul point cible** (déplacement de 1 mm) peut en résulter : jamais essayé sur le robot.
- Vitesse maximale logicielle : 100 mm/s (`VITESSE_MAX_MM_S`) ; **validé seulement à vitesse basse** (10 à ~50 mm/s). Commencer bas.

## Conditions pour les actions (R0, R3, M*)
Robot en **mode Run externe**, **canal de départ = Ethernet**, départ non inhibé, robot initialisé (état standby `00000008`). Sinon : `r3FFFF`
(ou `FFFF`). Après un redémarrage du robot : B1 repasse en `00000002`, refaire R0 après avoir remis External Run Mode + Start Channel.

## Garde-fous du pilote
Toute action exige `mouvements_autorises = True` (« armer »). `arret_temporaire` (R4) est toujours permis. Jamais d'action au démarrage ;
jamais de boucle qui renvoie R3 automatiquement.


## JOG (M4 / M5 / M6) — ✅ validé sur le robot réel (2026-11-25)
Source du format : manuel « Communication Control » §7.4 via NotebookLM, **confirmé par essai**. Code : `JanomeEthernet.jog_demarrer/entretenir/arreter`, simulateur `FauxJanome`.
- `M4` démarre : données (64 car.) = `00` (réservé) + **axe sur 2 car.** (`00` X, `01` Y, `02` Z ; pas d'axe R sur le JR3303N-BC) + **sens sur 2 car.** (`00` +, `01` −)
  + **niveau sur 2 car.** (`00` basse, `01` moyenne, `02` haute) + 56 zéros (outil). Réponse `m4` + `0000` = OK.
  **Piège (corrigé)** : l'ancien format du pilote (axe sur 1 car. + réservé + niveau sur 1 car.) fonctionnait pour X seulement (octets identiques) ; Y et Z répondaient `m4FFFE`
  (axe `10` invalide). Le doute « réservés `05/1/1` » est **sans objet**, `JOG_RESERVES` et la commande `jogres` sont supprimés. Le pilote lève maintenant une erreur pour toute réponse `m4` ≠ `0000`.
- `M5` (données `02`, **sans réponse**) toutes les 100 ms ; sans M5 le robot s'arrête seul (mesuré : arrêt complet 260-360 ms après le dernier M5, ≈ 0,5 mm de plus en niveau 0). `M5` sans `M4` → `m5 FFFF` (non retesté).
- `M6` arrête → `m6 0000`. **Constaté : M6 sans JOG actif répond aussi `0000`** (inoffensif), pas `FFFF`.
- **N0 est lisible pendant un JOG** (lectures toutes les 100 ms sans problème) : la position en direct est possible.
- Vitesses mesurées (arrêt compris) : niveau 0 ≈ 5-6 mm/s sur 1 s (il accélère vers « moyenne » si les M5 continuent : 7,5 mm/s moyens sur 2 s), niveau 1 ≈ 7 mm/s sur 1 s, **niveau 2 ≈ 47 mm/s** (24 mm en 0,5 s) : ne jamais l'utiliser sans zone dégagée.
- Axes (essais 2026-11-25, 1 s niveau 0, N0 avant/après, ±5,3 à 5,4 mm) : les 6 sens fonctionnent, pas de dérive sur les autres axes, R reste à 0.
