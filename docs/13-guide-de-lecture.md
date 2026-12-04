# 13 — Guide de lecture du code (et des choix à pouvoir justifier)

← [Index](README.md)

Ce guide dit **dans quel ordre lire le code**, **pourquoi** il est organisé ainsi, et **ce qui est faible** (à savoir avant qu'on vous le demande).
Il ne remplace pas [01 Architecture](01-architecture.md) ni les décisions de [12 Journal](12-journal-du-projet.md) : il les relie au code.

## Ordre de lecture conseillé (environ 2 h)

| # | Fichier | Pourquoi le lire à ce moment | Taille |
|---|---|---|---|
| 1 | `banc-dosage/banc/modbus_rtu.py` | Le plus petit pilote : CRC, trames. Montre le style du projet (fonctions courtes, erreurs qui disent quoi vérifier) | 138 |
| 2 | `banc-dosage/banc/relay_d.py` | Règles de sécurité **dans le pilote** : verrou dosage/retrait (`InterlockRelais`), dosage en `flash_on` | 130 |
| 3 | `banc-dosage/banc/janome_ethernet.py` | Le protocole robot : trame, accusé puis réponse finale, armement (`mouvements_autorises`), M1/M2/M3/M7, JOG | 473 |
| 4 | `banc-dosage/banc/simulation.py` | Les faux matériels : ils décodent les **vraies trames** (voir la décision « un simulateur par pilote ») | 468 |
| 5 | `webapp/services/doseur.py`, `defaut.py` | Dosage en service, détection du défaut clignotant (DI2), acquittement verrouillé | 205 / 106 |
| 6 | `webapp/services/robot.py` | `ServiceRobot` : **propriétaire unique** de la connexion, actions de fond, arrêt, tracé continu M7 | 605 |
| 7 | `webapp/services/trajectoire.py` | Du dessin à la trajectoire : simplification, segmentation lignes/arcs, puis `executer_cordon` | 820 |
| 8 | `webapp/api/*.py`, `webapp/main.py` | Routes minces, PIN (`auth.py`), anti-CSRF (`securite.py`) | ~1 600 |
| 9 | `webapp/front/js/` : `main.js`, `etat.js`, puis `pages/atelier/modele.js` | Le front : routeur, store, modèle des éléments (logique pure) | ~5 500 |
| 10 | `docs/superpowers/conformite/` | Ce qui a été vérifié, et ce qui ne l'a pas été | |

Les tests se lisent avec le code : `banc-dosage/tests/` (trames de référence, CRC, SUM), `webapp/tests/`, `webapp/front/tests/` (JS pur, `node --test`).

## Les choix, et la réponse courte quand on vous les demande

| Question probable | Réponse | Où le voir |
|---|---|---|
| Pourquoi des pilotes **hors** de la webapp ? | Les tester et les utiliser en console sans FastAPI ; rien n'est couplé au web | `banc-dosage/` |
| Pourquoi un client Modbus maison et pas `minimalmodbus` ? | Le Relay (D) utilise des valeurs FC05 non standard (`0x5500`, durées de flash) | `modbus_rtu.py`, `relay_d.py` |
| Pourquoi des simulateurs au niveau du port ? | On teste l'**encodage réel** des trames, pas un mock ; toute la pile (~800 tests) tourne sans matériel, en CI | `simulation.py`, `.github/workflows/tests.yml` |
| Pourquoi un seul propriétaire de la connexion robot ? | Le robot n'accepte **qu'une** connexion TCP ; deux clients = refus | `ServiceRobot`, [03](03-janome-comportements.md) |
| Pourquoi la position est **estimée** pendant un tracé ? | La liaison est occupée par M7 : impossible de lire `N0` en même temps (sauf pendant un JOG) | [05](05-trace-cordon.md) |
| Pourquoi M7 coupé aux virages de plus de 110° ? | Un tracé à 100 mm/s avec virages serrés a été refusé (`FFFF`) ; cause principale constatée : vitesse trop haute, effet des virages **non caractérisé** : on a choisi la prudence | `ANGLE_COIN_M7_MAX_DEG`, [02](02-janome-protocole.md) |
| Pourquoi l'arrêt est une **annulation** ? | Constaté : après R4, R3 renvoie le robot au départ, il ne reprend pas | [03](03-janome-comportements.md) |
| Pourquoi le dosage en flashs courts ? | Un plantage du PC ne doit jamais laisser le doseur tourner : la durée est gérée par le module | règle n°3, `relay_d.py` |
| Pourquoi un PIN et un contrôle d'origine ? | Le robot est pilotable depuis tout appareil du réseau (iPad). Ce n'est **pas** du chiffrement : réseau privé obligatoire | `api/auth.py`, `api/securite.py` |
| Pourquoi du JS natif sans build ? | Rien à installer sur le PC du banc ; modules ES testables par `node --test` | `webapp/front/` |
| Pourquoi le **serveur** décide du statut « testé en réel » ? | Un client ne doit pas pouvoir se déclarer validé | `services/recettes.py` |
| Pourquoi `config.json` hors dépôt ? | Réglages propres à chaque banc ; défauts dans le code | `.gitignore`, `services/config.py` |

## Ce qui est faible (à dire franchement)

Constats du 2026-12-03 (plan de correction : [PLAN-REFONTE-ET-VERIFICATION](superpowers/PLAN-REFONTE-ET-VERIFICATION.md)), par lecture et mesure, **sans modification** du code concerné (vous y travaillez encore) :

1. **Fonctions longues** : `executer_cordon` (205 lignes, `trajectoire.py`), `FauxJanomeEthernet._traiter` (149 lignes, une longue suite de `if` par commande), `construire_etapes` (121 lignes, `preparation.py`). Elles marchent et sont testées, mais se lisent mal ; `executer_cordon` mélange repère, Z, tensions, approche, dosage, tracé et retrait.
2. **Fichiers qui font plusieurs métiers** : `trajectoire.py` (820 lignes) réunit géométrie pure, exécution d'un cordon et exécution d'un projet ; `ServiceRobot` (605 lignes) réunit JOG, suivi du stylet et tracé.
3. **Chemin d'import bricolé** : `sys.path.insert(…, "banc-dosage")` dans `main.py`, `services/robot.py` et `api/robot.py`. Fonctionne, mais fragile ; un `pyproject.toml` ou un seul point d'entrée serait plus propre.
4. **Deux pilotes robot** : `janome.py` (COM1, en pause : jamais validé sur le JR3303N-BC) et `janome_ethernet.py` (validé). Garder le premier se justifie par le même protocole ASCII, mais il est **non éprouvé** : à dire.
5. **Consoles** `*_console.py` et sondes (`robot_sonde*.py`, `trouver_robot.py`) en français, restes de la phase de mise au point.
6. **Validation matérielle partielle** : le robot par Ethernet (dont M7 et JOG), le doseur et la modulation du débit, et la webapp historique sont validés au banc. Le front actuel (Banc, Manuel, Atelier, Recettes, mode démo, suivi du stylet), les chantiers du 2026-12-01 (dont **M7 à Z variable**) et une partie du doseur (suck-back, défaut DI2 réel, latence, étalonnage) **restent à vérifier**, essai par essai ([BANC-A-TESTER](superpowers/BANC-A-TESTER.md)). Plan : [PLAN-REFONTE-ET-VERIFICATION](superpowers/PLAN-REFONTE-ET-VERIFICATION.md).
7. **Langue** : les messages des pilotes sont presque tous en anglais ; reste au moins `janome_ethernet.py:55` (« identifiant inattendu ») et les consoles `*_console.py` (français).

## Refontes possibles (non faites, à décider après vos corrections)

- Découper `trajectoire.py` en `geometrie.py` (pur), `cordon.py`, `projet.py` en gardant les noms exportés (les tests ne changent pas) ; découper `executer_cordon` en phases nommées.
- Remplacer la suite de `if` du simulateur par une table `commande -> méthode`.
- Un seul point d'entrée pour le chemin d'import des pilotes.
- Supprimer ou traduire les consoles et sondes.

Chaque refonte se fait **à tests verts** (`pytest` + `node --test`) et une seule à la fois, pour pouvoir revenir en arrière.
