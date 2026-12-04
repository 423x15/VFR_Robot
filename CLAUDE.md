> **Prochaine étape et plan : `docs/superpowers/PLAN-REFONTE-ET-VERIFICATION.md`** (essais robot → refactoring → anglais → nettoyage → architecture).
> **Contexte pour reprendre (acquis, décisions, pièges) : `docs/superpowers/REPRISE.md`.**

# Banc de dosage plug'n'dose — contexte pour Claude Code

## Projet
Logiciel Python qui pilote depuis un PC Windows :
- un doseur **preeflow eco-PEN** via son contrôleur **plug'n'dose (ancien modèle)** : dosage, retrait, débit 0-10 V ;
- un **robot de table Janome JR3303N-BC** (trajectoires), par Ethernet.

Usage : démos clients ViscoTec France et essais de dosage (points, cordons, suivi de forme).
Langue du projet : **français** (commentaires, documentation, noms métier) ; **l'interface et les messages affichés à l'utilisateur sont en anglais** (depuis le 2026-11-30, décision d'Alexis : app webapp, erreurs serveur, diagnostics, `Lancer-VFR-Robot.bat`). Les anciennes pages `webapp/static/` et les consoles `*_console.py` restent en français (legacy). Glossaire : Atelier=Workshop, Banc=Bench, Cordon=Bead, Plateau=Table, Doseur=Dispenser, Retrait=Suck-back, Essai à blanc=Dry run. Identifiants Python en français quand c'est du vocabulaire métier (`allumer`, `entrees`, `debit`), en anglais pour le reste si plus clair.

## Process de travail (validé par Alexis le 2026-12-04)
Alexis travaille seul sur le dépôt ; ce process s'applique à chaque fonctionnalité ou correction de code.

1. **Branche** depuis un `master` à jour.
2. **Cadrage** : court pour un petit changement ; conception et plan pour une vraie fonctionnalité.
3. **Travail** : test d'abord, un commit par tâche.
4. **Essai** par Alexis en simulation.
5. **Relecture du diff** par un sous-agent pour tout changement de code qui touche le robot, le doseur ou plusieurs fichiers, puis **une seule passe** de corrections. Petit changement sans risque : relecture par Claude lui-même.
6. **PR** (gardée même en solo : la CI y tourne avant que le code n'atteigne `master`, que le lanceur télécharge sur le PC du banc), avec ce qui est vérifié et ce qui ne l'est pas.
7. **Fusion** quand la CI est verte **et qu'Alexis a dit oui**.
8. **Nettoyage** : branche supprimée sur GitHub et en local, `master` mis à jour.

**Exception** : une correction de documentation ou une faute de frappe va directement sur `master`, sans branche ni PR.
Ce process vaut accord pour les commits sur la branche de travail ; **la fusion attend toujours le oui d'Alexis**.

## Règle permanente : tout texte visible par l'utilisateur est en ANGLAIS
Le produit s'adresse à un public **anglophone et international** (démos de salon, clients ViscoTec). Alexis échange en français avec Claude, mais **tout ce qui sera lu par un utilisateur final s'écrit en anglais, pour chaque nouvelle fonctionnalité ou modification**, sans attendre une demande :
- **Anglais** : libellés, boutons, titres, infobulles (`title`, `aria-label`, `placeholder`), messages d'erreur / d'avertissement / de confirmation, textes d'aide, messages renvoyés par l'API (`detail`, `msg`), diagnostics, `Lancer-VFR-Robot.bat`, noms de recettes d'exemple, texte des captures du README.
- **Français** (inchangé) : commentaires, docstrings, documentation `docs/`, messages de commit, identifiants métier.
- Utiliser le glossaire ci-dessus (Atelier=Workshop, Banc=Bench, Cordon=Bead…) pour rester cohérent.
- **Piège** : certains messages servent de condition dans le code (ex. « erreur robot ») : changer le texte ET le test/la condition ensemble.
- **Avant de conclure une tâche** : relire le diff à la recherche de chaînes françaises visibles par l'utilisateur (accents, « le/la/pas/avec/hors… » dans des chaînes entre guillemets, hors commentaires et docstrings). Les tests qui assertent un texte sont à mettre à jour avec lui.
- Reste en français (legacy, à retirer plutôt qu'à traduire) : consoles `*_console.py` (`webapp/static/` retiré le 2026-12-02).
- Dernier reste corrigé le 2026-12-01 : messages de `services/trajectoire.py` (« Z+ fait descendre… ») et `services/robot.py` (vitesse hors limite). À la date, aucune autre chaîne française visible repérée dans `webapp/front/`, `webapp/api/`, `webapp/services/` (contrôle par analyse du code, pas par lecture de chaque écran : un texte dynamique ou rendu côté navigateur peut y échapper).

## Documentation détaillée
**Présentation du projet : [`README.md`](README.md) ; journal et cas d'étude : [`docs/12-journal-du-projet.md`](docs/12-journal-du-projet.md). Voir [`docs/README.md`](docs/README.md)** (architecture, protocole Janome incl. M7, comportements constatés, doseur, pipeline de tracé, API, démarrage,
leçons, recommandations de refonte, points ouverts). Ce fichier garde l'historique chronologique des essais robot.
**Refonte du front : avancement, feuille de route, comment reprendre → [`docs/superpowers/REPRISE.md`](docs/superpowers/REPRISE.md) ; essais à faire avec le robot réel → [`docs/superpowers/BANC-A-TESTER.md`](docs/superpowers/BANC-A-TESTER.md).**

## État d'avancement
- ✅ **30 nov 2026 — usage réel et finitions (simulation ; essais robot partiels)** : lanceur `.bat` + accès iPad ; mise en page sans recouvrement et panneaux repliables ; erreurs lisibles ; **Go home** ; vitesse de déplacement dans le Banc ; Z calibré repris par l'Atelier ; **suivi du stylet** (Manuel) ; **M7 coupé aux virages > 110°** après un refus `FFFF` (cause principale constatée : vitesse trop haute) ; **interface et messages en anglais** ; dépôt assaini (README, CI, `config.json` hors suivi). Détails et cas d'étude : `docs/12-journal-du-projet.md` ; reprise : `docs/superpowers/REPRISE.md`.
- ✅ **Mode démo salon (plan 6) livré en simulation (2026-11-27)** : l'Atelier en plateau seul (trait = cordon, appui bref = point, Lancer en deux temps, « Zone dégagée » cochée à l'entrée, sortie par appui long). Reste : finitions iPad ; idée suivante : débit selon la pression du stylet. Essais réels : `docs/superpowers/BANC-A-TESTER.md`.
- ✅ **Recettes (plan 5) livrées en simulation (2026-11-27)** : stockage JSON, page Recettes (cartes, Ouvrir/Simuler/Lancer via l'Atelier), enregistrement depuis l'Atelier, statut « testé en réel » automatique. Reste : Mode démo salon, finitions iPad.
- ✅ **Nouveau front (plans 0 à 4) livré en simulation (2026-11-26)** : Banc, Manuel, Atelier (dessin, profils de débit en graphique, tracé coloré), **exécution multi-éléments** (Lancer / Essai à blanc). Reste : **Mode démo salon**, finitions iPad. **Aucun essai avec le robot réel pour ce front** → `docs/superpowers/BANC-A-TESTER.md`.
- ✅ **Webapp complète validée au banc (2026-11-18)** : tracé continu **M7** fluide, approche/retour 0/0/0 lents, arrêt d'urgence + retour 0/0/0, dosage synchronisé
  (flashs courts, arrêt à l'arrivée estimée), Y inversé (`inverser_y`), page de démarrage. Détails : `docs/`.
- ✅ **Validé sur le matériel réel** : Relay (D) (adresse 1), AO 8CH (B) (adresse 2), plug'n'dose + eco-PEN : dosage, retrait, modulation du débit 0-10 V.
- ✅ **Robot Janome JR3303N-BC par Ethernet** : lecture (B0/B1/N0/N1/F1/F2/I0/K0/K1) et action R0
  (initialisation mécanique) confirmées sur le robot réel. Voir section Ethernet plus bas.
- 🔶 **COM1 (RS232) laissé en pause** : l'adaptateur USB-RS232 n'était pas détecté par Windows
  (aucun pilote FTDI/CH340/CP210/Prolific visible). On est passés par Ethernet à la place, qui
  fonctionne. À reprendre seulement si besoin du COM1 spécifiquement.

## Robot Janome par COM1 (en pause, gardé pour référence)

> La liaison utilisée est **Ethernet** (section plus bas), où les déplacements M1/M2/M3/M7 et le JOG sont implémentés. Cette section ne concerne que le COM1.

### Source et niveau de confiance
Protocole tiré du manuel **« JR2000N External Control II (COM) »** (famille JR, même principe que la JR3000N). **Pas encore confirmé pour le JR3303N-BC.** Si une commande répond `e2` (commande inconnue), c'est probablement une différence de modèle : demander à Alexis le manuel JR3000N « External Control II (COM) » et ne rien deviner. L'annexe A (format de position 24 octets), les annexes B et C, les réponses N0/N1/N2, F1/F2, M6/M7 ne sont **pas connus** : les déplacements `M*` ne sont donc **pas implémentés**.

### Liaison série
- Réglages d'usine du COM1 : **9600 bauds, 8 bits, 1 stop, sans parité**. Réglables dans le robot : Mode Administration > [COM Setting] > [COM 1 Communication Setting] (9600/19200/38400/57600/115200).
- Le manuel parle de câble droit avec RTS/CTS (broches 7/8) ; notre COM1 n'a que 3 fils (2, 3, 5). **Si « Pas de réponse »** : essayer d'abord d'inverser TxD/RxD (câble droit vs null-modem), puis `--rtscts`, puis une autre vitesse. Ne rien modifier sur le robot sans l'accord d'Alexis.
- Terminateur **CR (0x0D)**. Plus de **2 s** entre deux caractères = erreur de réception côté robot.

### Trame
`$` + commande + sous-commande + données (hexa ASCII **majuscules**, largeur fixe) + `SUM` (2 car.) + `CR`
- `SUM` = octet de poids faible de la somme des codes ASCII, de la commande jusqu'à la fin des données.
- Hôte → robot : lettres **majuscules**. Robot → hôte : **minuscules**.
- Les commandes d'action (R0, R2, R3, R8, R9, M*) reçoivent d'abord une **réponse temporaire** (même lettre majuscule, sans données), puis la réponse finale `r…`/`m…` quand l'action est terminée.
- Réponse `r` : 4 car. de résultat, `0000` = OK, `FFFF` = erreur (−1).
- Réponse `e` : sous-code 0 erreur de liaison (parité, débordement…), 1 délai dépassé, 2 commande inconnue, 4 erreur de SUM.
- Trames de référence (testées) : `$B072`+CR (infos robot), `$B173`+CR (statut), `$R1000C56`+CR (programme 12), `$R1004C5A`+CR (programme 76), `$R385`+CR (départ).

### Commandes connues (manuel JR2000N)
| Cmd | Rôle | Données | Statut dans le code |
|---|---|---|---|
| B0 | Infos robot (matériel, version logiciel) | — | ✅ `info()` |
| B1 | Statut : mode (2 car.: 0 Teaching, 2 Run, 4 Test Run, 5 Point Run, 6 Admin), sous-mode (2), **canal de départ** (2: 0 I/O-SYS, **1 COM1**, 2 utilisateur), extension (2), programme (4), code d'état (8), temps sous tension (8), temps de marche (8) | — | ✅ `statut()` |
| code d'état B1 | 0004 apprentissage, 000A Run prêt, 0088 attente de départ, 0069 en marche, 00C8 arrêt temporaire, 05C8 arrêt sur erreur d'opération, 0908 arrêt sur erreur système, **110A arrêt d'urgence** | | |
| K0 / K1 | Lire les E/S par type (0 sysIn, 1 genIn, 2 handIn, 3 sysOut, 4 genOut, 5 handOut, 6 mv, 7 mkv, 8 sysFlag…) ; K0 : **4 car. type** (confirmé sur matériel réel via Ethernet, 2 car. donne `e2`) ; K1 : 4 car. type + 8 car. numéro ; état 0 = ON, 1 = OFF | | ✅ lecture, largeurs confirmées |
| K2…K9 | Mettre à 1/0 une sortie, avec délai/impulsion | | ❌ non implémenté |
| R0 | Servos ON | — | ✅ (armé) |
| R1 | Changer de programme | numéro 4 car. | ✅ (armé) |
| R2 | Retour origine travail | — | ❌ |
| R3 | **Démarrer** le programme | — | ✅ (armé) |
| R4 | Arrêt temporaire | — | ✅ toujours permis |
| R8 / R9 | Démarrer un programme désigné / point unique | | ❌ |
| M1 / M2 / M3 | PTP / ligne CP (vitesse en 0,1 mm/s) / arc CP : position = 56 car. (Righty+XYZR+MT1+MT2, 0,0005 mm/compte) | | ✅ validés sur le robot réel via Ethernet (voir résultats), `aller_a`/`ligne_a`/`arc_par` |
| M4 / M5 / M6 | JOG : M4 démarre (axe/sens/niveau sur 2 car.), M5 toutes les 100 ms, le robot annule le JOG sans M5 (~150 ms), M6 arrête | | ✅ validés sur le robot réel le 2026-11-25 (voir `docs/02`) |
| N0-N2, I, Q, F, S, T | Positions, infos, niveaux de rapport, erreurs, données | | ❌ à documenter |
Conditions pour **R2/R3/R8/R9 et M\*** : robot en mode **Run (externe)**, canal de départ = **COM1**, départ non inhibé, et sorties externes [Ready for Start] / [Robot Stopping] pilotées. Si le résultat est `FFFF`, vérifier d'abord ça avec `statut`.

### Code déjà écrit (étape robot)
- `banc/janome.py` : `construire_trame`, `analyser_trame` (vérifie la SUM), classe `Janome` (`info`, `statut`, `lire_entree`, `lire_es`, `brut` en liste blanche lecture seule, `servos_on`, `changer_programme`, `demarrer`, `arret_temporaire`). **Les actions exigent `mouvements_autorises = True`** (commande « armer » dans la console) ; `arret_temporaire` est toujours permis.
- `banc/simulation.py` : `FauxJanome` (B0, B1, K1, R0/R1/R3/R4, erreurs `e`), même principe que `FauxRelayD`.
- `robot_console.py` : console (`info`, `statut`, `entree`, `es`, `brut`, `armer`, `servos`, `programme`, `demarrer`, `stop`), options `--port --vitesse --rtscts --ip --port-tcp --sim --debug --lister`. `--ip` utilise le transport Ethernet (`JanomeEthernet`) à la place du COM1.
- `banc/janome_ethernet.py` : `construire_trame_eth`, `analyser_trame_eth`, classe `JanomeEthernet` — même interface publique que `Janome`, transport TCP (port 10031) au lieu du port série. Voir section Ethernet plus bas pour le détail du protocole.
- `tests/test_janome.py`, `tests/test_janome_ethernet.py` : trames du manuel/matériel, SUM, simulateurs, refus sans armement.

### Plan prudent pour le robot réel
1. `python robot_console.py --lister` puis `--port COMx --debug`. Taper `info` (`$B072`). **Rien d'autre tant que ça ne répond pas.**
2. Si pas de réponse : câble (TxD/RxD), `--rtscts`, vitesse, réglages COM1 du robot, robot allumé en mode Run.
3. `statut` : relever mode, canal de départ, état. Noter les valeurs réelles dans ce fichier (les largeurs des champs sont celles du JR2000N).
4. `entree` / `es` en lecture sur les E/S génériques pour valider le décodage.
5. Seulement ensuite, avec Alexis présent, robot dégagé et main sur l'arrêt d'urgence : `armer`, `programme N`, `demarrer` sur un **petit programme de test** enregistré au pendant (sans dosage, sans pointe).
6. Mouvements pilotés par le PC (M1/M2/M3) : seulement après avoir obtenu le format de position (annexe A du manuel JR3000N). Stratégie par défaut : **le robot garde les trajectoires** (programmes sur son pendant), le PC choisit et lance les programmes ; la synchronisation fine des cordons passe par l'E/S DB37 (sortie robot → DI3 du Relay, CH4 → entrée robot).

### Règles de sécurité supplémentaires (robot)
- Aucune commande d'action sans « armer » explicite ; jamais d'action au démarrage ; jamais de boucle qui renvoie R3 automatiquement.
- Dosage et déplacement : le doseur n'est **jamais** lancé pendant un mouvement non maîtrisé ; en cas d'erreur de liaison, de réponse `FFFF` ou de code d'état d'arrêt (05C8, 0908, 110A) : relais ouverts + `arret_temporaire`.
- Arrêt d'urgence du robot : on ne le contourne jamais depuis le logiciel.
- Ne **jamais inventer** une commande ou un format absents du manuel ; `e2` = on s'arrête et on demande.
- 0 V de l'alimentation 24 V relié à la masse E/S du robot (jamais le +24 V) pour le DB37.

## Robot Janome par Ethernet (LAN) — ✅ fonctionne, confirmé sur matériel réel
Utilisé parce que l'adaptateur USB-RS232 (COM1) n'était pas détecté par Windows (aucun périphérique
FTDI/CH340/CP210/Prolific dans le Gestionnaire de périphériques). Robot relié directement au PC par
câble Ethernet (port LAN du robot). Protocole confirmé en envoyant `R0` pour de vrai (initialisation
mécanique observée sur le robot réel) — pas une déduction, un essai réussi.

### Configuration réseau (vérifiée)
- IP du robot : **192.168.200.180**, masque **255.255.255.0** (lue sur le pendant).
- PC en IP statique dans le même sous-réseau avant de parler au robot :
  `netsh interface ip set address name="Ethernet" static 192.168.200.250 255.255.255.0`
  (invite **administrateur** ; revenir en DHCP avec `... dhcp` après usage).
- Réglages obligatoires sur le pendant (sinon le robot ne répond à rien, même pas au ping) :
  1. `MODE` → **External Run Mode**
  2. `MODE` → Administration → Administration Settings Mode → **Start Channel** → **Ethernet**

### Trame Ethernet (différente du COM1, confirmée sur matériel)
Pas de `$` / SUM / CR comme en RS232. À la place :
`longueur (4 octets, big-endian, trame ENTIÈRE y compris ces 4 octets)` + `identifiant fixe 0x03 0x03`
+ `données ASCII (cmd + sous_cmd + données, comme en COM1)`.
Exemple vérifié : `R0` → requête `00 00 00 08 03 03 52 30` (= longueur 8, id, "R0") ; réponse tempo
`...03 03 52 30` (écho "R0") puis réponse finale `...03 03 72 30 30 30 30 30` (= "r0" + "0000" = OK).
Même jeu de commandes ASCII, mêmes codes d'erreur `e0/e1/e2/e4`, même principe tempo+finale pour les
actions que le COM1 — seul l'encadrement change. Implémenté dans `banc/janome_ethernet.py`
(`construire_trame_eth`, `analyser_trame_eth`, classe `JanomeEthernet`, même interface publique que
`Janome`). Simulateur : `FauxJanomeEthernet` dans `banc/simulation.py`.

### Ports TCP
- **10031** : port de contrôle externe, à utiliser (`PORT_CONTROLE` dans `banc/janome_ethernet.py`).
- **10030** : vu ouvert au scan mais **à ne jamais utiliser** — probablement réservé au logiciel
  officiel Janome (JR C-Points II) d'après une source non vérifiée ; `JanomeEthernet` lève une
  exception si on essaie de s'y connecter.

### Commandes confirmées fonctionnelles via Ethernet (testées en lecture, + R0 en action)
`B0`, `B1`, `N0`, `N1`, `F1`, `F2`, `I0`, `K0` (type sur **4 car. hex**, pas 2 — corrigé aussi dans
le pilote COM1 puisque c'est le même protocole ASCII), `K1` (4 car. type + 8 car. numéro), `R0`.
`R1` aussi (voir résultats 2026-11-14). `R4` renvoie `e2`.
R3 et M1/M2/M3/M7 validés ensuite (voir résultats plus bas). Pas testée : R2 (mêmes garde-fous
`mouvements_autorises` que COM1 ; Alexis présent, robot dégagé, main sur l'arrêt d'urgence).

### B1 : disposition confirmée (point ouvert « mode 04 » résolu)
Données B1 : `mode(2) sous-mode(2) canal(2) extension(2) programme(4) état(8) …`. Observé :
`02 00 04 00 0001 00000008` = mode **02 Run (externe)**, canal **04 = Ethernet**, programme **1**,
état **00000008 = standby**. Avant `R0` : état `00000002` (attente init). Le « mode 04 » vu avant
était en fait le canal (ancien décodage décalé, corrigé dans `decoder_b1`). Les autres codes d'état
(00000028 arrêt temporaire, 00000029 en marche, 00001100 arrêt d'urgence…) viennent de la doc,
pas encore vus sur le robot.

### Résultats de la session du 2026-11-14 (matériel réel)
- `R0` → `r00000` : OK, état 2 → 8.
- **`R1`** : réponse **unique** `r1` + programme (4 hex), **sans réponse temporaire** (`R10001` → `r10001`).
  `changer_programme` utilise donc `_requete`. `R10064` (programme 100 « 2 points ») : **aucune
  réponse** (ni `r1` ni `e_`) ; programme 1 actuellement sélectionné. Cause non élucidée.
- **R4 ✅ confirmé pendant un mouvement** (programme 12, envoyé 4,5 s après R3) : réponse unique
  `r40000` (sans tempo), état `00000028` (arrêt temporaire), position figée à mi-trajectoire
  (X 82,44 / Y 175,03 / Z 36,06). La réponse finale de R3 n'est **pas** envoyée pendant la pause
  (pas de `FFFF` reçu en 30 s). À l'arrêt, R4 renvoie `e2` (normal : valide seulement en
  mouvement). Géré dans `JanomeEthernet.arret_temporaire()` (envoi sans verrou pendant une action).
- **Reprise par R3 après R4** : le robot répond **deux fois `r30000`** (pas d'écho `R3` majuscule
  comme au départ à froid), l'état repasse à `00000008` en ~1 s et `N0` revient à 0.
  Interprétation prudente : `demarrer()` accepte l'ensemble (le contrôle « tempo » ne regarde que
  la lettre `R/r`). **Constaté visuellement : le robot n'a PAS repris sa trajectoire, il est
  reparti directement à sa position initiale.** Donc après un R4, `R3` = abandon du cycle et
  retour au départ (contrairement à ce que disait NotebookLM : « reprise là où interrompu »).
  Pour la webapp : R4 = arrêt qui annule le cordon ; ne pas promettre de reprise.
- **`N0` ✅ confirmé** : 0 partout juste après init, puis après un mouvement
  `…00039062 0002F12A 0001 3E8E…` = X 116,785 / Y 96,405 / Z 40,775 mm, pendant : +117/+96/+41.
  Échelle **0,0005 mm/compte** (signé 32 bits) validée pour X, Y, Z. R non vérifié (resté à 0).
- **Une seule connexion TCP à la fois** sur le port 10031 : une 2e connexion est refusée
  (WinError 10061). Pas de suivi B1/N0 depuis un 2e client pendant qu'un `R3` bloque la 1re.
  Le suivi pendant un mouvement doit se faire sur la même connexion (thread + verrou, ou
  R3 non bloquant).
- **R1 est intermittent / lent** : `R10001` a répondu `r10001` immédiatement une fois, puis est resté
  muet à d'autres essais (timeout 5 s et 15 s). `R10064` jamais de réponse, mais B1 a ensuite
  affiché programme 100 (0064) : la sélection a peut-être été appliquée avec retard, ou faite au
  pendant — non élucidé.
- **R3 ✅ confirmé** sur le programme 12 (standby, programme sélectionné au pendant) : `R3` → écho
  temporaire `R3`, puis `r30000` (OK) après **11,2 s** (= durée du programme) ; état revenu à
  `00000008`. `N0` = 0 avant et après (le programme revient à son point de départ ; N0 était non
  nul seulement pendant une pause à mi-trajectoire). Un essai précédent (programme 100) s'était
  arrêté en `00000028` (arrêt temporaire), cause non élucidée.

- **Refus de R3 = `r3FFFF` immédiat** (sans accusé `R3`) quand les conditions ne sont pas remplies.
  Constaté avec B1 mode `01` (au lieu de `02` jusque-là), standby, programme 12, canal Ethernet.
  Le pilote traite maintenant ce cas tout de suite (avant : attente infinie). Cause du mode `01` à
  élucider au pendant ; tant que B1 ne redonne pas mode `02`, R3 est refusé.

- **R4 : réponse tardive.** Sur R3 du programme 12, R4 envoyé à t=4,5 s → `r40000` reçu à t=10,4 s
  (≈ 6 s plus tard) ; le robot reste ensuite en pause (`00000028`) et n'envoie PAS la réponse
  finale de R3. Le pilote déclare l'action interrompue 2 s après le `r40000` (`DELAI_APRES_R4`).
  Arrêt constaté visuellement (« il s'est arrêté ») ; à valider plus tard : R4 n'est peut-être pas
  instantané (le robot pourrait finir un segment) → le doseur doit être coupé tout de suite côté PC,
  sans attendre le robot. Sortie de pause : R3 → le robot retourne à son point de départ (~1 s).
- **M1 ✅ validé** (2026-11-14, robot standby, mode 02, départ N0 = 0/0/0) : trame
  `M1` + `00000001`(Righty) + X + Y + Z + R + MT1 + MT2, chaque coordonnée en 8 hex signés,
  **0,0005 mm/compte** (ex. X=5 mm → `00002710`). Réponse : accusé `M1` puis `m10000` en ~0,3 s.
  `N0` relu = position demandée : (5,0,0), (5,5,0), (5,5,5) et retour (0,0,0) exacts.
  **R non confirmé** : R=5° demandé, `N0` renvoie R=0 (axe R inactif sur ce montage, ou champ/unité
  différents) → ne pas s'appuyer sur R tant que ce n'est pas vérifié. Vitesse de M1 : non réglable
  par cette trame (vitesse du robot). **M2/M3 : voir ci-dessous (validés le 2026-11-18).**

- **M2 ✅ et M3 ✅ validés** (2026-11-18, après redémarrage du robot + `R0`, standby, mode 02).
  Format fourni par NotebookLM, vérifié (longueurs 66/126, SUM de ses exemples recalculées) puis testé :
  - **M2** (ligne CP) : `M2` + vitesse(4 hex, pas de 0,1 mm/s : 10 mm/s = `0064`) + position(56 car.,
    même encodage que M1, MT1=MT2=0). Réponse : accusé `M2` puis `m20000`.
    (0,0,0)→(10,0,0) à 10 mm/s : **1,2 s**, position exacte ; retour idem.
  - **M3** (arc CP) : `M3` + vitesse1(4) + position du point intermédiaire(56) + vitesse2(4) +
    position d'arrivée(56). Point de départ = position courante. Réponse : accusé `M3` puis `m30000`.
    Demi-cercle (0,0)→par (5,5)→(10,0) à 10 mm/s : **1,8 s** (≈ longueur d'arc 15,7 mm ; une ligne
    de 10 mm aurait pris 1,0 s), arrivée exacte. Le point intermédiaire doit être vers le milieu de l'arc
    (sinon erreur 22 « CP Speed Over » côté robot, non rencontrée).
  - La vitesse est donc bien respectée (durées cohérentes). Mouvements testés seulement en petit,
    dans le plan XY à Z=0, R=0. Pilote : `JanomeEthernet.ligne_a(x,y,z,vitesse_mm_s)` et
    `arc_par(milieu, fin, vitesse_mm_s)`.
  - Après un **redémarrage du robot** : le ping peut mettre un moment à revenir, B1 repasse en
    `00000002` (attente init) ; refaire `R0` après avoir remis External Run Mode + Start Channel.

### JOG M4/M5/M6 ✅ validé (2026-11-25, branche `feature/config-jog-calibration`)
Trame M4 : `M4` + `00` + axe(2: 00 X, 01 Y, 02 Z) + sens(2: 00 +, 01 −) + niveau(2: 00/01/02) + 56 zéros ; réponse `m40000`. Un ancien format (axe sur 1 car.) marchait pour X seulement
(Y/Z → `m4FFFE`). Chien de garde : arrêt 260-360 ms après le dernier M5 ; N0 lisible pendant le JOG ; M6 sans JOG répond `0000`. Niveaux 0/1/2 ≈ 5-6 / 7 / 47 mm/s.
Sens : X+ = plateau recule, Y+ = droite, Z+ = descend. Détails : `docs/02`, `docs/03`.

### Sources non fiables rencontrées pendant cette recherche (pour mémoire)
Deux textes « trouvés en ligne » se sont révélés être des réponses d'IA généralistes (signes clairs :
chiffres de citation collés en plein texte, puis une relance du type « voulez-vous un exemple de
code ? ») et non des extraits de manuel — leurs affirmations sur le format de trame et les ports
étaient fausses ou invérifiables, testées et rejetées avant d'avancer. Un troisième texte, cette
fois issu de NotebookLM **interrogeant le vrai PDF du manuel**, s'est révélé exact une fois le détail
de l'encodage de longueur corrigé (lui disait "longueur des données", en réalité longueur de la trame
entière). Retenir : une réponse d'IA généraliste sur un protocole matériel n'est pas une source, un
outil RAG sur le vrai document peut l'être mais ses détails numériques précis doivent quand même être
vérifiés par un test réel avant d'être considérés acquis — exactement ce qui vient d'être fait ici.

### Commandes listées par Ethernet mais **non implémentées, non testées**
Vu dans un des textes (origine : NotebookLM sur le manuel, donc probablement réel, mais pas encore
vérifié un par un) : `R2/R5/R7/R8/R9`, `K2-K9`/`KA`/`KB` (piloter des
sorties — pourrait inclure le doseur), `S*/SA-SE/S7/SH/SI` (édition de points/programmes), `J0-J4`,
`F8` (**changer l'IP du robot** — ne jamais appeler sans certitude absolue, risque de perdre l'accès),
`T3` (**redémarrage à distance** — idem, prudence). Ne pas implémenter sans vérifier chacune
individuellement en lecture/effet minimal, avec Alexis présent pour les actions.

## Étape 1 (terminée) : Relay (D) seul + une lampe
Câblage de référence : alim 24 V → Relay `V+/V−` ; +24 V via arrêt d'urgence → `COM1` ; `NO1` → récepteur ; bouton `DI1`↔`DGND` ; USB-RS485 `A/B/GND` → Relay `A/B/GND`.

### Lancer
```bash
pip install -r requirements.txt
python relay_console.py --lister            # trouver le port COM de l'adaptateur RS485
python relay_console.py --port COM5         # module réel
python relay_console.py --sim               # sans matériel
python robot_console.py --port COM3 --debug # robot réel (lecture seule tant qu'on n'arme pas)
python robot_console.py --sim               # robot simulé
python -m pytest -q                         # tests (sans matériel)
```

## Architecture du code
```
banc/
  modbus_rtu.py   client Modbus RTU maison sur pyserial (CRC, FC01/02/03/05/06, erreurs en anglais)
  relay_d.py      pilote du Waveshare Relay (D) : relais, entrées, flash, modes
  ao_b.py         pilote du Waveshare AO 8CH (B) : sorties 0-10 V
  janome.py          client COM1 du robot Janome (trames $…SUM CR), lecture seule + actions armées
  janome_ethernet.py client Ethernet du robot Janome (trame longueur+0x0303+ASCII, port 10031),
                     même interface publique que janome.py, actions armées pareil
  simulation.py      FauxRelayD, FauxJanome, FauxJanomeEthernet, FauxAoB : faux ports/sockets qui
                     décodent les vraies trames
relay_console.py  console interactive du Relay (état, surveiller, on/off, flash, lampe, modes)
robot_console.py  console du robot Janome (info, statut, E/S, puis actions après « armer »),
                  `--port` (COM1) ou `--ip` (Ethernet)
tests/            pytest contre le simulateur
```
(Arborescence de `banc-dosage/` ; la webapp est décrite dans `webapp/CLAUDE.md`.)
Principes :
- **Un seul objet `ModbusRTU` par port**, partagé par tous les modules du bus (verrou interne).
- **Tout pilote matériel a un simulateur** au niveau du port série, pour développer et tester sans matériel. Tout nouveau code doit tourner en `--sim`.
- Pas de `minimalmodbus` : le Relay (D) utilise des valeurs FC05 non standard (0x5500, durées flash).
- Dépendances minimales : `pyserial`, `pytest`. Demander avant d'en ajouter.
- Python 3.10+, annotations de type, fonctions courtes, messages d'erreur qui disent quoi vérifier (câblage, adresse, vitesse).

## Matériel du système complet
> Depuis le 2026-11-30 le contrôleur utilisé est l'**EC200 2.0** ; le câblage et la règle du défaut clignotant ci-dessous décrivent l'**ancien plug'n'dose** (voir `docs/04-doseur.md` et `docs/10-points-ouverts.md`).

| Élément | Liaison | Adresse / port |
|---|---|---|
| Waveshare **Modbus RTU Relay (D)** (8 relais 10 A + 8 entrées 5-36 V NPN/PNP) | RS485 | Modbus **1** |
| Waveshare **Modbus RTU Analog Output 8CH (B)** (8 × 0-10 V, 12 bits) | RS485, même bus | Modbus **2** (à régler, sort d'usine à 1) |
| Adaptateur USB → RS485 (FTDI) | Port COM « Modbus » | 9600 8N1 par défaut |
| Adaptateur Waveshare USB to RS232/485 (FT232RNL), en RS232 | Port COM « robot » → COM1 du Janome | **En pause** : adaptateur non détecté par Windows ; liaison jamais établie |
| Robot Janome JR3303N-BC | **Ethernet** (TCP 10031) ; E/S DB37 (I/O-SYS) optionnelles, non câblées | Alimentation secteur propre |
| plug'n'dose ancien modèle + eco-PEN | Fils vers Relay et AO | Alimentation 24 V 3 A |
| Potentiomètre + résistance série + inverseur PC/Manuel | Fil vert (consigne) | Mode démo manuel |

### Affectation cible des E/S
| E/S | Branché sur | Fonction |
|---|---|---|
| CH1 (NO1) | plug'n'dose **blanc** | Démarrage dosage |
| CH2 (NO2) | plug'n'dose **marron** | Retrait anti-goutte |
| CH4 (NO4) | Entrée robot (DB37) | « Dosage terminé » |
| CH5-8 | libres | Lampe, colonne lumineuse… |
| DI2 | plug'n'dose **rose** | Défaut (**clignote à 0,5 s**) |
| DI3 | Sortie robot (DB37) | « En position, dose » |
| AO5 (module AO) | plug'n'dose **vert** | Débit 0-10 V (`AO_DEBIT = 5`) |
| AGND | plug'n'dose **gris** | Référence consigne |
Pendant l'étape 1, la lampe est sur CH1 (`LAMPE = 1` dans `relay_console.py`).

## Registres Modbus — Relay (D) (wiki Waveshare, protocole V2, vérifié)
| Adresse | Contenu | Valeurs | FC |
|---|---|---|---|
| 0x0000-0x0007 | Relais CH1-CH8 | 0xFF00 ON, 0x0000 OFF, 0x5500 bascule | 01, 05, 0F |
| 0x00FF | Tous les relais | idem | 05 |
| 0x0200-0x0207 | Flash ON CH1-CH8 | durée = valeur × 100 ms (max 0x7FFF) | 05 |
| 0x0400-0x0407 | Flash OFF CH1-CH8 | idem | 05 |
| 0x0000-0x0007 | Entrées DI1-DI8 | bits | 02 |
| 0x1000-0x1007 | Mode CH1-CH8 | 0 normal, 1 liaison, 2 bascule, 3 front | 03, 06, 10 |
| 0x2000 | UART | octet haut parité, octet bas vitesse (0x01 = 9600, 0x05 = 115200) | 03, 06 |
| 0x4000 | Adresse Modbus | 1-255 | 03, 06 |
| 0x8000 | Version logicielle | valeur / 100 | 03 |
Trames de référence : `01 05 00 00 FF 00 8C 3A` (CH1 ON), `01 01 00 00 00 08 3D CC` (lecture relais), `01 02 00 00 00 08 79 CC` (lecture entrées). Les tests vérifient ces CRC.

## Registres Modbus — Analog Output 8CH (B)
Écriture d'une voie en FC06 à l'adresse 0x0000 + (voie − 1), valeur en **mV** (0-10000) : fonctionne sur le matériel réel. Adresse Modbus en 0x4000, adresse 2.

## Règles de sécurité — non négociables dans le code
1. **Au démarrage et à la sortie** (y compris exception, Ctrl+C) : tous les relais ouverts, consigne à 0 V.
2. **Dosage (CH1) et retrait (CH2) jamais fermés en même temps** : verrouillage dans le pilote, pas seulement dans l'interface.
3. **Dosage toujours en `flash_on`** (durée gérée par le module) : un plantage PC ne doit jamais laisser le doseur tourner.
4. Pause minimale entre fin de dosage et retrait : 20 ms (eco-PEN XS 180), 30 ms (300/330/450), 70 ms (600/700).
5. Retrait toujours **plus court** que le dosage (risque de marche à sec, stator détruit).
6. **Défaut clignotant** (ancien plug'n'dose) : lire DI2 toutes les 100-200 ms ; plusieurs changements d'état en ~1,5 s = défaut → arrêt immédiat de tout.
7. L'arrêt d'urgence matériel coupe le +24 V des COM des relais : le logiciel n'est jamais la seule sécurité.
8. Ne jamais modifier l'adresse Modbus ou la vitesse d'un module sans demande explicite (risque de perdre la communication).

## Feuille de route
1. ✅ Client Modbus + Relay (D) + simulateur + console + tests.
2. ✅ Relay, AO 8CH, doseur et modulation du débit validés sur le matériel.
3. ✅ Robot Janome par Ethernet : lecture, R0, R1, R3, R4, M1/M2/M3/M7, JOG validés.
4. ✅ Webapp (tracé continu, arrêt, retour 0/0/0, dosage synchronisé) validée au banc le 2026-11-18. 🔶 Défaut DI2, suck-back et verrou CH1/CH2 : **simulation seulement**. Puis **refonte du front** : étapes et état dans `docs/superpowers/REPRISE.md`.
5. À venir : voir `docs/superpowers/PLAN-REFONTE-ET-VERIFICATION.md` (essais au robot d'abord, liste dans `docs/superpowers/BANC-A-TESTER.md`).

## Points ouverts
- Robot (COM1, en pause) : le protocole vient du manuel JR2000N ; obtenir le manuel JR3000N « External Control II (COM) » (annexes A, B, C, formats N/M/F) et « External Control I (I/O-SYS) » (brochage DB37, NPN/PNP) si on reprend cette voie. Adaptateur USB-RS232 pas détecté par Windows pour l'instant.
- Robot (Ethernet) : R1 intermittent (non élucidé) ; R2 jamais testé ; K2-K9/S*/F8/T3 listées par une source tierce mais jamais testées : ne pas les utiliser sans vérification individuelle. Liste à jour : `docs/10-points-ouverts.md`.
- Fonctionnement du robot sans télécommande (boucle d'arrêt d'urgence).
