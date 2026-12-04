# Plan : vérifier au robot, refactorer, nettoyer, puis défendre l'architecture

> **À lire au début de la prochaine session : ce fichier fixe la prochaine étape.** Créé le 2026-12-03 après l'audit de publication (voir `docs/13-guide-de-lecture.md` pour les constats détaillés).
> **But final** : un dépôt **propre, sans partie non vérifiée, avec des fonctions claires**, dont Alexis sait justifier chaque choix devant un recruteur.
> Le dépôt reste **privé** et tous les « dossiers de travail » (`docs/superpowers/`, `CLAUDE.md`) sont **gardés** tant qu'Alexis n'a pas décidé autrement.

## Règles pour toutes les phases
- **Une seule tâche à la fois, un commit par tâche, tests verts avant et après.** Base de référence au 2026-12-03, après la PR 12 : `banc-dosage` **92**, `webapp` **426** (`python -m pytest -q`), front **406** (`node --test "front/tests/*.test.mjs"` depuis `webapp/`).
- **Aucun changement de comportement** pendant un refactoring. Si un test manque pour une fonction à découper, écrire d'abord un test qui fige son comportement actuel, puis découper.
- **Sécurité robot inchangée** (règles de `CLAUDE.md`) ; essais réels : opérateur présent, zone dégagée, **main sur l'arrêt d'urgence**, vitesse basse, essai à blanc avant tout dosage.
- Tout texte visible par l'utilisateur en **anglais** ; docs et commentaires en français.
- Cocher ici au fur et à mesure et noter les écarts dans `docs/03` (robot), `docs/04` (doseur), `docs/10` (points ouverts).

## Mis de côté jusqu'à la fin de la phase A
> 2026-12-04 : la simulation de l'aiguille a été avancée à la demande d'Alexis (voir `conformite/simulation-aiguille.md`) ; le reste attend.
Simulation de l'aiguille et sécurité autour de la pointe (demande du 2026-12-03) : contexte dans [`REPRISE.md`](REPRISE.md), à commencer par un brainstorming.

## Phase A : vérifier au robot ce qui ne l'est pas (EN PREMIER)
**Pourquoi d'abord** : un essai peut révéler un bug qui change le code. Mieux vaut le savoir avant de refactorer, pour ne pas refaire le travail. La liste exacte, avec les protocoles d'essai, est dans [`BANC-A-TESTER.md`](BANC-A-TESTER.md) (cases `[ ]` restantes). Ordre proposé :

- [ ] **A0. Refaire les sections 1 à 3 et 6** de `BANC-A-TESTER.md` (front sur le vrai robot, exécution multi-éléments, iPad et stylet, ajouts du 30/11), décochées le 2026-12-03 car cochées en bloc. Commencer par la section 1 et l'essai à blanc : les autres essais en dépendent.
- [ ] **A1. M7 à Z variable** (le plus important, jamais essayé) : cordon à pente douce, ≤ 20 mm/s. Le robot accepte-t-il le tracé ? (`BANC-A-TESTER` §« Z par points »)
- [ ] **A2. Go here** et **assistant de hauteur** (scénario du téléphone, arrêt au milieu d'un arc, STOP pendant Go / Next, JOG Z).
- [ ] **A3. Banc** : calibration aux flèches, arrêt du pavé au changement de page / STOP, « Read from the robot » pour les Z.
- [ ] **A4. Courbes** : coins vifs (M7 coupé à 110°, aucun `FFFF`), coins arrondis, courbe à 5 points, sinusoïde modifiée.
- [ ] **A5. Pinceau de débit** et durée étirée d'un point.
- [ ] **A6. Doseur** : suck-back, **défaut DI2 réel**, verrouillage CH1/CH2, latence `doser` → écoulement, étalonnage à la balance (1 à 10 V), fil rose bien sur DI2.
- [ ] **A7. DB37** (optionnel) : brochage, sortie robot → DI3, CH4 → entrée robot.
- [ ] **A8. Décider du pilote COM1** (`janome.py`) : jamais validé sur le JR3303N-BC. Soit l'essayer (adaptateur non détecté jusqu'ici), soit le retirer et le dire dans la doc.
- [ ] **A9. Corriger** ce que A1 à A8 révèlent, avec un test par bug ; mettre à jour `docs/02`, `03`, `04`, `10`.

**Fini quand** : plus aucune case `[ ]` dans `BANC-A-TESTER.md` (sauf « ~~retiré~~ »), et `docs/10-points-ouverts.md` ne liste plus que des idées, plus de « non vérifié ».

## Phase B : refactoring pour la lisibilité
Détail des constats : `docs/13-guide-de-lecture.md`. Chaque tâche garde les **mêmes noms exportés** (ré-exports) pour que les tests existants ne changent pas.

- [ ] **B1. Découper `executer_cordon`** (205 lignes, `webapp/services/trajectoire.py`) en phases nommées : préparer le repère et les Z · interpoler les tensions · approche sans dosage · tracé avec dosage · retrait et retour. Chaque phase ≤ 40 lignes, un docstring d'une phrase. Écrire d'abord un test de caractérisation si la couverture est faible.
- [ ] **B2. Éclater `trajectoire.py`** (820 lignes) en `geometrie.py` (pur : simplification, arcs, segmentation, formes), `cordon.py` (`executer_cordon`, `executer_point`), `projet.py` (`valider_projet`, `executer_projet`). `trajectoire.py` ré-exporte pendant la transition.
- [ ] **B3. Alléger `ServiceRobot`** (605 lignes, `services/robot.py`) : sortir le JOG, le suivi du stylet et le tracé continu M7 en classes ou modules dédiés, la connexion et l'armement restant dans `ServiceRobot`.
- [ ] **B4. Simulateur sans bloc de `if`** : `FauxJanomeEthernet._traiter` (149 lignes) devient une table `commande -> méthode` (`_cmd_b1`, `_cmd_m7`…). Mêmes trames en sortie (les tests de trames le prouvent).
- [ ] **B5. `construire_etapes`** (121 lignes, `services/preparation.py`) : une fonction par étape de la check-list (`_etape_reseau`, `_etape_ping`…).
- [ ] **B6. Un seul chemin d'import des pilotes** : remplacer les 3 `sys.path.insert` (`main.py`, `services/robot.py`, `api/robot.py`) par un point d'entrée unique (`pyproject.toml` ou module d'initialisation), et adapter la CI et `Lancer-VFR-Robot.bat`.
- [ ] **B7. Front** : relire les fichiers > 300 lignes (`atelier.js` 493, `panneau.js` 407, `manuel.js` 369, `projet.js` 361) ; sortir la logique pure restante du DOM.
- [ ] **B8. Outil de contrôle** : ajouter un petit test (ou script CI) qui échoue si une fonction dépasse ~80 lignes, pour ne pas y retomber.

**Fini quand** : aucune fonction de plus de ~60 lignes hors cas justifié (écrit en commentaire), aucun fichier de plus de ~400 lignes qui mélange plusieurs métiers, les 3 suites toujours vertes, et `docs/01-architecture.md` reflète les nouveaux fichiers.

## Phase C : tout en anglais côté utilisateur
- [ ] **C1.** `banc-dosage/banc/janome_ethernet.py:55` (« identifiant inattendu ») et toute autre chaîne visible restante dans `banc/`, `webapp/api`, `webapp/services` : chercher avec `git grep -n -P "[àâéèêëîïôùûç]"` hors commentaires et docstrings, puis lire chaque résultat.
- [ ] **C2.** Consoles `*_console.py` : **traduire** `relay_console.py` et `robot_console.py` (utiles au diagnostic) ou les **retirer** ; retirer `robot_sonde.py`, `robot_sonde_ethernet.py`, `trouver_robot.py` (scripts de mise au point, le dernier modifie le réseau Windows). Décision à prendre avec Alexis ; adapter `banc-dosage/GUIDE.md`, `CLAUDE.md`, docs.
- [ ] **C3.** Mettre à jour les tests qui assertent un texte en même temps que le texte (piège noté dans `CLAUDE.md`).

## Phase D : nettoyage avant publication
- [ ] **D1.** Tri des dossiers de travail avec Alexis (`docs/superpowers/`, 3 `CLAUDE.md`, `.claude/launch.json`) : garder, ranger dans `docs/process/` ou retirer du public. **Ne rien supprimer sans son accord.**
- [ ] **D2.** Alléger le `CLAUDE.md` racine (historique chronologique des essais robot, ~32 Ko) : le déplacer dans `docs/` et garder un fichier court.
- [ ] **D3.** README à jour (front validé au robot, captures), `docs/12` complété.
- [ ] **D4.** Licence : provisoire « source-available, tous droits réservés » ; piste **PolyForm Noncommercial 1.0.0** (texte officiel sur polyformproject.org) + licence commerciale. Clarifier avec son père qui possède le code et qui vend ; demander à Janome si la vente d'un logiciel de pilotage est permise ; accord écrit ViscoTec pour logo et noms.
- [ ] **D5.** Réécrire l'e-mail des commits (`gmail` → adresse noreply GitHub) avec `git filter-repo` et pousser en force : **seulement avec l'accord explicite d'Alexis, juste avant le passage en public**. Rescanner ensuite l'historique.
- [ ] **D6.** Vidéo YouTube (cible 11 décembre), passage en public, lien dans le README de profil.

## Phase E : défendre l'architecture
Quand A à D sont faits :
- [ ] **E1.** Mettre à jour `docs/13-guide-de-lecture.md` : plus de section « faiblesses » obsolète, ordre de lecture et tailles à jour.
- [ ] **E2.** Un schéma d'architecture d'une page (couches, threads, propriétaires de connexion) et un **pitch de 5 minutes**.
- [ ] **E3.** Entraînement aux questions (voir `qui-suis-je`, commande « system design » et « value talk ») : pourquoi ces choix, quelles alternatives, ce qu'on referait, ce qui est prouvé et ce qui ne l'est pas.
- [ ] **E4.** Pour chaque décision importante, une note de 5 lignes : contexte, choix, alternatives rejetées, conséquence (format ADR), dans `docs/decisions/`.

## Définition de « fini »
Plus de case `[ ]` en phase A · fonctions et fichiers lisibles (B) · aucune chaîne française visible (C) · dépôt trié et publiable (D) · Alexis répond sans notes aux 12 questions de `docs/13` (E).

## Pour démarrer la prochaine session
Dire à Claude : « Lis `CLAUDE.md` puis `docs/superpowers/PLAN-REFONTE-ET-VERIFICATION.md`, et commence par la phase A : prépare la séance d'essais au robot (ordre, protocole, ce qu'il faut noter). » Rappel : brancher le PC en `192.168.200.250/24`, robot en External Run Mode + Start Channel Ethernet, **fermer toute console avant la webapp**.
