# 12 — Journal du projet : étapes, décisions, cas d'étude

← [Index](README.md) · précédent : [11 Branchements](11-branchements.md)

Ce document raconte **comment le projet s'est construit** : la chronologie, les décisions et leurs raisons, quelques problèmes réels et la façon dont ils ont été résolus, et
ce qui n'est pas fini. Il sert de support pour **présenter le projet** (portfolio, entretien, démo). Les détails techniques sont dans les autres fichiers de `docs/` ; les
chiffres viennent de `git log` et des suites de tests.

## En deux minutes

> « J'ai construit une application web qui permet de **dessiner au stylet sur un iPad** des points et des cordons de colle, puis de les faire **déposer par un robot de table
> Janome** avec un **doseur ViscoTec** dont le débit varie le long du trajet. J'ai implémenté le pilotage Ethernet du robot à partir du manuel constructeur, puis je l'ai validé commande par
> commande sur le matériel ; le doseur par Modbus RTU. Le plus important pour moi : la **sécurité** (arrêt d'urgence, armement, verrouillages, chiens de garde) et la
> **testabilité** : tous les pilotes ont un simulateur, donc les ~630 tests tournent sans matériel. Le projet sert aux démos clients de ViscoTec France. »

Chiffres : **29 jours** (2 → 30 novembre 2026), **plus de 130 commits**, ~**6 700 lignes** de Python applicatif + ~**3 500** de JavaScript, ~**4 000** lignes de tests Python et
~**1 900** de tests JavaScript, **633 tests** (92 pilotes + 298 webapp + 243 front), 7 pull requests, 4 écrans, 2 thèmes, interface en anglais (code et docs en français).

## Chronologie

| Date | Étape | Ce qui a été fait | Preuve |
|---|---|---|---|
| 2 nov | Départ | Pilotes Modbus (relais, module 0-10 V), console, simulateurs ; squelette FastAPI | 1er commit |
| 5 nov | **Robot par Ethernet** | Implémentation du protocole du Janome d'après le manuel, confirmée en envoyant un vrai `R0` (initialisation mécanique observée) | `docs/02`, `docs/08` |
| 8 nov | Première webapp | Services robot / doseur / configuration, simplification de tracé (Douglas-Peucker) et formes, exécution d'un cordon avec retour d'événements (SSE), pages de test / démo, profils de débit (constant, rampe, sinus, personnalisé) | 15 commits |
| 14 nov | Essais réels | R1, R3, **R4** (arrêt en plein mouvement), M1 ; constat : après un arrêt, le robot **ne reprend pas**, il retourne au départ | `docs/03` |
| 18 nov | **Tracé fluide** | M2 / M3 validés, puis **M7 (chemin continu)** : fini les à-coups entre segments ; page de démarrage, retour 0/0/0, dosage synchronisé et arrêté à l'arrivée estimée | `docs/05` |
| 25 nov | Sécurité et banc | JOG (M4/M5/M6), pilotage manuel par WebSocket avec **chien de garde**, calibration du plateau par 3 coins, suck-back, **détection de défaut du doseur**, verrouillage dosage/retrait, **PIN d'accès** ; spécification et maquette du **nouveau front** ; socle (thèmes, routeur, état global) ; écrans Banc et Manuel (PR 1 à 3) | 50 commits |
| 26 nov | **Atelier** | Modèle d'éléments, saisie au stylet (modes Naviguer / Dessiner), profils de débit **en graphique**, tracé coloré, **exécution multi-éléments** (PR 4 et 5) | 27 commits |
| 27 nov | Recettes et démo | Recettes enregistrables avec statut « testé en réel » posé par le serveur (PR 6) ; **mode démo salon** : plateau seul pour l'iPad, lancer en deux temps, sortie protégée (PR 7) | 20 commits |
| 30 nov | **Usage réel et finitions** | Lanceur Windows et accès iPad, mise en page (plus aucun élément qui recouvre le plateau), panneaux repliables, erreurs lisibles, enquête sur un refus du robot au stylet, **Go home**, vitesse de déplacement et Z calibré repris par l'Atelier, **suivi du stylet**, interface en anglais, hygiène du dépôt et documentation | voir « cas d'étude » |
| 8 déc | **Démo à l'équipe ViscoTec France** | Retours de l'équipe livrés le soir même (simulation) : calibration « Needle height » (le robot va seul aux coins enregistrés, on ne règle que Z) et outil **Text** (message écrit en capitales à un trait, police faite pour le dosage) | `docs/superpowers/REPRISE.md` |

## Décisions d'architecture (et pourquoi)

| Décision | Raison |
|---|---|
| Pilotes matériel **séparés** de la webapp (`banc-dosage/`) | Les réutiliser en console, les tester seuls, ne rien coupler à FastAPI |
| **Un simulateur par pilote**, au niveau du port série / du socket | Les simulateurs décodent les **vraies trames** : on teste l'encodage, pas un mock. Développer et tester sans matériel (et une CI possible) |
| **Un seul propriétaire** de chaque connexion | Le robot n'accepte qu'**une** connexion TCP, le bus RS485 n'a qu'un maître : service unique + verrou, jamais de 2ᵉ client |
| Front en **JavaScript natif, sans build** | Zéro outillage à installer sur le PC du banc, modules ES testables avec `node --test`, rien à compiler |
| Logique **pure** séparée du DOM | Presque toute la logique du front est testable sans navigateur (243 tests) ; le DOM n'assemble que |
| Position du robot **estimée** pendant un tracé | La liaison est occupée par la commande en cours : on ne peut pas lire `N0`. Temps écoulé × vitesse, recalé à chaque fin de tronçon |
| Le **serveur** décide du statut « testé en réel » | Un client ne doit pas pouvoir se déclarer « validé » ; le statut n'est posé qu'après un Lancer réel réussi d'un dessin non modifié |
| Les arrêts sont des **annulations** | Constaté : après R4 le robot ne reprend pas. On ne promet pas de reprise ; « Go home » ramène au départ |
| `config.json` **hors dépôt** | Réglages propres à chaque banc (calibration, Z) ; les défauts sont dans le code. Évite de commiter par erreur un réglage d'essai |
| Interface en **anglais**, docs en français | Demande du client / de l'utilisateur ; les messages des pilotes remontent dans l'interface, donc eux aussi |

## Cas d'étude 1 — Passer du manuel constructeur à un pilotage qui marche

**Problème.** Aucun pilote ni exemple public pour piloter ce robot par Ethernet : la référence est le manuel constructeur. Les premières réponses d'IA généralistes étaient fausses ou invérifiables.

**Méthode.** (1) Considérer toute réponse d'IA comme une **hypothèse**, jamais une preuve. (2) Utiliser un outil qui interroge le **vrai manuel** (NotebookLM), mais **recalculer**
chaque longueur et chaque somme de contrôle de ses exemples. (3) Tester d'abord en **lecture seule**, puis par une action minimale (`R0`), puis par un petit mouvement, **avec
l'opérateur présent** et la main sur l'arrêt d'urgence. (4) Consigner le niveau de confiance de chaque fait (✅ matériel / 🔶 simulation / ❓ hypothèse).

**Résultat.** La longueur de la trame est celle de la trame **entière** (pas des données) : détail faux dans la source, trouvé par l'essai. Le robot a aussi des comportements
qu'aucune source n'annonçait : une seule connexion TCP, réponse tardive (~6 s) à l'arrêt R4, pas de reprise après un arrêt, `R1` intermittent. Tout est dans `docs/03` et `docs/08`.

## Cas d'étude 2 — Un refus du robot qui ne dit pas pourquoi (`m7 FFFF`)

**Symptôme.** Un tracé fait au **stylet sur l'iPad** échouait au 2ᵉ élément avec « le robot a retourné FFFF », alors que le même test à la souris passait.

**Enquête.**
1. `FFFF` est une réponse générique. Le message conseillait de vérifier le mode et le canal, ce qui était **trompeur** : le robot était bien en standby, mode Run, canal Ethernet.
   → le pilote relit maintenant l'état (`B1`) et les codes d'erreur (`F1` système, `F2` cycle) **au moment du refus** et les ajoute au message.
2. Résultat : `F1` et `F2` **à zéro**. Donc pas une panne en cours de mouvement : le robot a **refusé la commande avant de bouger**.
3. Le serveur enregistre désormais le tronçon refusé (fichier JSON dans `webapp/logs/`). Analyse du fichier réel : vitesse **100 mm/s** (le maximum logiciel, jamais validé
   au-delà de ~10-50 mm/s) et une succession de **virages de 131°, 140°, 172° et 154°**, dont un retour en arrière de 1 mm : un tracé de stylet avec des demi-tours, enchaîné
   *sans arrêt* par M7.
4. Deux hypothèses : les virages, ou la vitesse. Correction **de précaution** : le tracé continu est coupé en plusieurs commandes aux virages de plus de 110° (le robot
   s'arrête brièvement au coin, comme avant avec M2/M3 ; les angles droits restent fluides). Rejoué en simulation, le tracé refusé devient 5 commandes.
5. Test suivant au banc : la cause principale était **la vitesse trop élevée**.

**Ce que ça montre.** Rendre un diagnostic *possible* (état + codes + tracé rejouable) avant de corriger ; formuler des hypothèses distinctes ; ne pas conclure sans essai réel ; garder la
correction de précaution tout en reconnaissant qu'elle n'était pas la cause principale. Le comportement exact du M7 aux virages à haute vitesse reste un **point ouvert** (`docs/10`).

## Cas d'étude 3 — « Le PC n'est pas sur le bon réseau » (mais si)

**Symptôme.** L'étape « Réseau du PC » de la mise en route affichait que le PC n'utilisait pas le réseau 192.168.200.x (adresse utilisée : celle du Wi-Fi).

**Enquête.** L'IP statique était bien réglée, le câble détecté, la route présente. Mais l'ARP du robot restait **« Incomplete »** et la carte Ethernet n'avait **aucune trame** reçue :
le robot ne répondait pas du tout. Windows retombait alors sur la route du Wi-Fi, d'où le message de l'application. La cause était côté robot (mode External Run et Start Channel à
remettre au pendant, câble / port LAN).

**Leçon.** Un message qui désigne le symptôme (route) plutôt que la cause (le robot ne répond pas) fait perdre du temps. Piste : distinguer « pas de route » de « route présente
mais voisin muet » dans la check-list.

## Cas d'étude 4 — La sécurité en couches

Le logiciel n'est **jamais** la seule protection : l'arrêt d'urgence matériel coupe le +24 V des relais et n'est jamais contourné. Autour :

| Couche | Mécanisme |
|---|---|
| Matériel | Arrêt d'urgence ; alimentation des COM des relais derrière l'arrêt |
| Pilote | Verrouillage dosage (CH1) / retrait (CH2) **dans le pilote** ; dosage toujours en **flash court** (un plantage du PC ne laisse jamais le doseur tourner) ; consigne à 0 V au démarrage et à la sortie |
| Service | Armement explicite du robot ; refus des actions concurrentes (JOG / tracé / suivi) ; aucun dosage pendant le suck-back ; détection de défaut du doseur, arrêt de tout et verrouillage |
| Temps | Chiens de garde : battement du JOG (< 150 ms), durée maximale d'un JOG et d'un dosage maintenu, garde de 0,6 s du suivi du stylet |
| Interface | Case « zone dégagée, main sur l'arrêt d'urgence » avant tout mouvement ; **STOP** et Échap toujours actifs ; confirmations en deux appuis (jamais de `confirm()` natif qui bloquerait la page, STOP compris) |
| Accès | PIN, cookie de session, protection inter-sites, anti force brute |

## Cas d'étude 5 — Le suivi du stylet : contraindre avant de coder

**Besoin.** « Attraper le point rouge et déplacer le robot au doigt ou au stylet. »

**Contraintes.** Une seule connexion au robot ; chaque commande de mouvement **bloque** jusqu'à l'arrivée ; seules des commandes **validées** sont acceptables ; le robot ne doit
jamais continuer seul si le navigateur disparaît.

**Options.** JOG (continu, mais un seul axe à la fois : escalier) ; M7 (continu, mais non interruptible et jamais validé pour ça) ; **petits M2 successifs** (validés, mais le robot
s'arrête brièvement entre deux pas).

**Choix.** Petits M2 : pas de 12 mm au plus, vitesse ≤ 40 mm/s, **Z constant**, cibles bornées à la course, « dernière cible gagne » (pas de file d'attente), arrêt si le navigateur
n'envoie plus rien pendant 0,6 s. Le mouvement est donc par à-coups : limite assumée, à améliorer après essais réels.

## Autres problèmes résolus (liste courte)

- **Éléments flottants qui masquaient le plateau** (barre des modes, zoom, infos) → grille dédiée ; sur écran large ils passent *sur les côtés* du plateau, qui prend toute la hauteur ;
  panneaux latéraux repliables avec des languettes visibles.
- **Z calibré non pris en compte** : l'Atelier gardait sa recette en mémoire locale et ne relisait la config qu'à l'ouverture → comparaison avec la dernière valeur vue + relecture
  toutes les 4 s (utile quand l'iPad reste ouvert pendant la calibration sur le PC).
- **Erreurs illisibles** : message tronqué dans une barre de 56 px → bandeau pleine largeur, fermable ; diagnostic du doseur : un relais muet ne répète plus trois fois la même erreur
  et ne parle plus de fluide quand c'est le bus qui ne répond pas.
- **Journal du serveur noyé** par le sondage d'état (1 requête/s) → filtre du journal d'accès.
- **Traduction de l'interface** : ~7 000 lignes parcourues, textes remplacés par un outil qui **vérifie chaque remplacement**, glossaire fixé (Atelier = Workshop, Banc = Bench, Cordon =
  Bead…) ; pièges : un message utilisé comme **condition** dans le code (« erreur robot »), la virgule décimale, les tests qui assertaient du français.
- **L'IA qui trace à côté (2026-12-11)** : demandé à Claude de contourner un chat importé, le tracé était nettement à côté (l'IA lisait des coordonnées sur une vue du plateau entier, l'image en tout petit). Mesure plutôt qu'intuition : la détection de contours de l'Atelier collait à l'image, et sur une photo de carte électronique, un zoom avec grille fine donnait quelques dixièmes de mm. D'où le zoom (`apercu_recette(zone)`) et le redressage de la photo à ses vraies dimensions, et pas de YOLO (annotation lourde, classes figées). Piège de CI : un test de parité JS/Python en égalité exacte échouait sur Linux (sinus et cosinus) → tolérance.
- **Hygiène du dépôt** : voir la section suivante.

## Hygiène du dépôt (audit du 2026-11-30)
Constat : aucun secret ni gros fichier suivi, `.gitignore` correct, 600+ tests. Points faibles et corrections :

| Constat | Correction |
|---|---|
| Aucun **README** à la racine (la page GitHub était vide) | `README.md` : présentation, captures, architecture, démarrage, état honnête |
| `webapp/config.json` suivi alors qu'il est réécrit par l'interface (calibration, Z du banc) : bruit à chaque commit, risque d'écraser un réglage | sorti du suivi (`.gitignore`) ; défauts dans le code ; vérifié qu'un clone neuf passe tous les tests sans lui |
| Pas de **CI** | `.github/workflows/tests.yml` : pilotes, webapp, front (tout en simulation) ; vérifié localement dans un environnement vierge |
| Avertissements CRLF / LF permanents (Windows) | `.gitattributes` (`* text=auto`, `.bat` en CRLF) |
| Trois identités d'auteur pour la même personne (`423x15`, `Alexis`, `Alexis Lalanne`) | `.mailmap` |
| `webapp/requirements.txt` sans `pytest` | ajouté |
| `banc-dosage/CLAUDE.md` périmé (chemin macOS, « 44 tests ») | réécrit |
| Documentation datée du 27 nov. | mise à jour de `docs/` et ajout de ce journal |

Reste à décider : **licence**, suppression des **branches fusionnées** sur GitHub, retrait des anciennes pages `webapp/static/`, éventuel déplacement de l'historique chronologique des essais robot (long, dans `CLAUDE.md`) vers `docs/`.

## Qualité et méthode

- **Tests d'abord** pour la logique, **essais dans le navigateur** avant de conclure (des erreurs invisibles aux tests purs, comme une boucle de rappels, n'apparaissent qu'à l'écran).
- **Revue indépendante** après chaque grande étape, puis une seule passe de corrections ; tableaux de conformité dans `docs/superpowers/conformite/`.
- **Tout en simulation d'abord**, les essais robot sont regroupés dans une liste unique ([`BANC-A-TESTER.md`](superpowers/BANC-A-TESTER.md)) et déroulés avec l'opérateur présent.
- **Transparence** : chaque fait porte son niveau de confiance (✅ / 🔶 / ❓) ; ce qui n'a pas été essayé sur le robot est dit.
- **Outils** : développement en binôme avec Claude Code. L'humain décide, fait les essais matériels et arbitre la sécurité ; l'assistant propose, code et teste.

## Limites et dette connue (à dire franchement)

- Le **nouveau front** a été essayé sur le robot en décembre 2026 (déclaré par Alexis le 2026-12-12, puis le 2026-12-15), à 30-40 mm/s : fonctions principales, dessin sur pièce STL, outil Text, calibration de la hauteur d'aiguille, et serveur MCP (recette créée par une IA puis dosée sur le robot). **Reste à faire : les volumes** (étalonnage à la balance) (`BANC-A-TESTER.md`).
- **M7** : comportement aux virages et à haute vitesse non caractérisé ; vitesse maximale sûre à établir.
- **Détection de défaut** : écrite pour l'ancien contrôleur (signal qui clignote) ; l'EC200 2.0 coupe lui-même le dosage en cas de défaut ; la façon dont le logiciel en est informé n'est pas caractérisée (Alexis dit l'avoir testé le 2026-12-15, sans détail).
- **Suivi du stylet** par à-coups ; essayé sur le robot (décembre 2026).
- ~~Anciennes pages (`webapp/static/`)~~ : retirées le 2026-12-02.
- **Licence** provisoire (voir `LICENSE`) ; pas de capture sur le banc réel dans le dépôt (captures faites en simulation).

## Compétences démontrées

| Domaine | Où le voir |
|---|---|
| Implémentation d'un protocole d'après un manuel, validation expérimentale | `docs/02`, `docs/03`, `docs/08` ; cas d'étude 1 |
| Systèmes embarqués / temps réel léger (chiens de garde, verrous, threads) | `webapp/services/manuel.py`, `robot.py`, `doseur.py` ; cas d'étude 4 et 5 |
| Conception orientée sécurité | cas d'étude 4 ; règles dans `CLAUDE.md` |
| Backend Python (FastAPI, SSE, WebSocket) et architecture en couches | `webapp/api`, `webapp/services`, `docs/01` |
| Front sans framework, modules testés, accessibilité et tactile | `webapp/front/` (243 tests) |
| Traitement de trajectoires (échantillonnage, lissage, segmentation, arcs) | `webapp/services/trajectoire.py`, `docs/05` |
| Qualité : tests, simulateurs, CI, revue, documentation | `banc-dosage/tests`, `webapp/tests`, `.github/workflows`, `docs/superpowers/conformite` |
| Diagnostic méthodique | cas d'étude 2 et 3 |

## Comment présenter le projet (démo de 5 minutes)

1. **Contexte** (30 s) : démos ViscoTec France, robot + doseur, besoin de dessiner et de déposer.
2. **Démo** (2 min) : Workshop → dessiner un cordon et trois points, montrer le débit en couleur, faire un **essai à blanc**, puis le **mode démo** (plateau seul). Montrer **STOP** et
   « Area clear ».
3. **Sous le capot** (1 min 30) : schéma d'architecture du README ; le protocole implémenté d'après le manuel ; le simulateur qui décode les vraies trames.
4. **Un cas d'étude** (1 min) : le refus `FFFF` (cas d'étude 2) — de l'idée trompeuse au fichier rejouable.
5. **Limites et suite** (30 s) : ce qui est validé sur le robot, ce qui reste à essayer.

**Questions probables.**
- *Pourquoi pas un framework JavaScript ?* Rien à installer ni compiler sur le PC du banc ; la logique pure est testée sans navigateur.
- *Comment testez-vous du code qui pilote un robot ?* Simulateurs au niveau du socket / port série qui décodent les vraies trames, plus une liste d'essais réels déroulés avec l'opérateur.
- *Que se passe-t-il si le PC plante en plein dosage ?* Le dosage est toujours en flash court géré par le module de relais : il s'arrête seul ; l'arrêt d'urgence matériel reste indépendant.
- *Quelle part a été faite avec l'IA ?* Voir « Méthode » : l'IA code et teste, l'humain décide, fait tous les essais matériels et valide la sécurité.
- *Qu'est-ce qui n'est pas fini ?* Voir « Limites » : volumes (balance), détection du défaut EC200 2.0 à caractériser, vitesses élevées (100 mm/s accepté seulement pour certains mouvements).

## 2026-12-11 — Recettes : un seul bouton, des vidéos, des dossiers
Les trois boutons Open / Simulate / Run des cartes chargeaient tous la recette dans l'Atelier : ils sont remplacés par un seul Open, et les actions rares (Export, Delete) par un menu ⋯. Piège relevé avant de coder : enregistrer une recette (`PUT`) incrémente la version et efface « testé sur le robot réel » ; ranger ou ajouter une vidéo passe donc par une route `PATCH …/meta` qui n'y touche pas. Le nom d'un dossier pouvant être un client, le MCP ne le voit jamais.
