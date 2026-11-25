# Interface salon : configuration, pilotage manuel, calibration du plateau — conception

Date : 2026-11-25 · Statut : **à approuver** · Périmètre : phase « A » (prototype sur l'existant)

## 1. Intention et pourquoi
Démos clients (salons) et essais de dosage avec le robot Janome JR3303N-BC et le doseur eco-PEN. Aujourd'hui :
- mettre en route demande de connaître les branchements et les réglages réseau par cœur ;
- on ne peut pas positionner le robot à la main depuis l'interface (Z de dépôt réglé avec le pendant, « Lire Z ») ;
- ce qui est dessiné sur le canvas ne correspond pas à la réalité : mauvaise orientation, et des tracés qui sortent de la course du robot.

But : **ouvrir l'interface, vérifier que tout répond, piloter à la main au clavier, calibrer le plateau, puis dessiner et obtenir exactement ce qu'on voit.**

Cette phase est un **prototype d'apprentissage**. Quand tout est validé au banc, la webapp sera **refaite de zéro** (fondations du doc `09-refonte-webapp.md`, phase « B ») en reprenant ce qui aura été prouvé. Conséquence : on ne range pas l'existant, on documente ce qu'on apprend (voir §9).

## 2. Objectifs / non-objectifs / anti-objectifs
**Objectifs**
1. Page **Configuration** : schéma « quoi branché où », réglages réseau, tests de connexion robot et doseur, état de chaque élément.
2. **Pilotage manuel** du robot : déplacement continu (JOG, vitesse choisie parmi les niveaux du robot) et pas à pas (0,1 / 1 / 5 / 10 mm).
3. **Touches clavier paramétrables** : robot (axe, sens, mode continu ou pas) et doseur (tension de débit tant que la touche est tenue, retrait).
4. **Calibration du plateau** : le robot est amené aux coins de la zone utile ; on en déduit orientation, taille et limites. Le canvas représente alors le plateau réel.
5. Les tracés hors limites sont **refusés avec un message clair** avant tout mouvement.

**Non-objectifs** (phase B ou plus tard) : refonte machine à états / flux unique, authentification, framework JS, base de données, profil de hauteur Z, axe R, E/S DB37, étalonnage débit/balance, défaut clignotant DI2 (reste une règle à implémenter dans B ; le doc 10 le note).

**Anti-objectifs** (un échec même si « ça marche ») : un mouvement qui continue après relâchement de la touche ou perte du navigateur ; un dosage qui reste actif après un arrêt ; un réglage de calibration appliqué silencieusement à un tracé en cours ; casser le tracé/dosage déjà validés au banc.

## 3. Ce qui est établi (sources et niveau de confiance)
| Fait | Source | Statut |
|---|---|---|
| Course JR3303N-BC : **X 300 mm, Y 320 mm, Z 100 mm, pas d'axe R** (3 axes) | NotebookLM sur manuels (pages citées) | non vérifié au banc. Explique R=0 en N0 et les dépassements (la config suppose 0-400) |
| X = avant/arrière, Y = gauche/droite, **Z+ descend vers le plateau** (Z=0 en haut) | idem | non vérifié. Cohérent avec Z de dépôt 94,2 / 100. Possible cause de l'orientation « bizarre » |
| Les limites de course sont lisibles par `B1` (champs 100-171) ou `SI`/`SH-5` | idem | non testé |
| M1/M2/M7 hors course → réponse `FFFF` (erreur 007) | idem | non testé |
| JOG : `M4` (démarrer) → réponse `m4` → `M5` toutes les 100 ms (pas de réponse) → `M6` (arrêt) → `m6`. **Sans M5 pendant 150 ms le robot s'arrête seul.** À la limite de course il s'arrête et envoie `m6` | manuel §7.4 (via NotebookLM) | ✅ **validé au banc 2026-11-25**. `M6` sans `M4` → `m6 0000` (pas FFFF) ; N0 lisible pendant un JOG ; arrêt par chien de garde 260-360 ms après le dernier M5 |
| Trame M4 (ASCII, hors encadrement) : `M4` + `00` + axe(2: `00` X,`01` Y,`02` Z) + sens(2: `00` +, `01` −) + niveau(2: `00` basse, `01` moyenne, `02` haute) + 56 zéros | exemple du manuel §14, **checksum recalculé = 83, identique** (la copie collée avait perdu 2 zéros) | ✅ **format à 2 car. par champ confirmé au banc** (l'ancienne lecture à 1 car. donnait `m4FFFE` pour Y et Z) |
| M5 : `M5` + `02` (champ « vitesse », autres valeurs inconnues). M6 : `M6`. Exemples checksum OK (`$M502E4`, `$M683`) | manuel | OK sur le papier |
| Vitesse basse + M5 répétés → accélère vers vitesse moyenne ; moyenne/haute = vitesse constante | NotebookLM | non testé. Vitesses réelles (mm/s) définies sur le pendant, inconnues |
| En **Ethernet** la trame est `longueur(4) + 0x0303 + ASCII` **sans** `$`, SUM, CR | CLAUDE.md, validé en réel | établi (`construire_trame_eth`) |

Règle du projet : une réponse issue d'une IA n'est pas une preuve ; chaque point ci-dessus « non testé » est validé au banc avant d'être utilisé (§7).

## 4. Approches envisagées
- **A — étapes sur l'existant (choisie)** : on ajoute pages et modules à la webapp actuelle, un incrément testable au banc à la fois. On ne greffe que ce qui est indispensable de la refonte : un canal WebSocket pour le pilotage manuel (sécurité).
- **B — refonte d'abord** (doc 09) : fondations propres mais rien de testable avant longtemps, risque de casser le validé. **Reportée** : on la fera de zéro une fois A abouti.
- Pour le mouvement continu : *JOG M4/M5/M6* (choisi) vs *M2 courts enchaînés*. Le JOG s'arrête tout seul en 150 ms (fail-safe) alors que R4 répond avec ~6 s de retard. Les M2 courts restent le **repli** si le JOG s'avère inutilisable au banc, et servent déjà au pas à pas.

## 5. Conception

**Stack (phase A)** : FastAPI (+ WebSocket natif) ; front en HTML + JavaScript vanilla en modules ES, **sans build ni CDN** (le PC du salon peut être hors ligne), comme l'existant. Le choix du front de la phase B est repoussé à la reconstruction.

**Source du contenu « câblage »** : `~/Downloads/Banc de dosage ViscoTec guide de tous les branchements.md` (à copier dans `docs/`). Deux écarts avec la réalité à corriger dans la page : le guide dit **AO1** pour la consigne de débit alors que le code utilise **AO5** (« le doseur ne tournait plus avec AO1 »), et il dit « pilotage réseau du robot non validé » alors que l'Ethernet est validé (192.168.200.180, port 10031).

### 5.1 Pilotes (`banc-dosage/banc/`)
- `JanomeEthernet` : `jog_demarrer(axe, sens, niveau)`, `jog_entretenir()`, `jog_arreter()`. Mêmes garde-fous « armer » que les autres actions. Niveau par défaut = **basse** (jamais « haute » sans réglage explicite).
- `M5` n'a pas de réponse : l'envoi est « sans lecture ». Une réponse **non sollicitée** (`m6` à la limite de course, `m5 FFFF`) peut arriver à tout moment : la lecture de la socket doit la tolérer (point de risque, §8).
- `FauxJanomeEthernet` : M4/M5/M6 avec chien de garde 150 ms simulé et arrêt à la limite de course ; tout est testable en `--sim`.

### 5.2 Service de pilotage manuel (`webapp/services/manuel.py`) + WebSocket `/ws/manuel`
- Le navigateur envoie des messages `{type:"jog", axe, sens, niveau}`, `{type:"pas", axe, sens, pas_mm}`, `{type:"doseur", ...}`, `{type:"stop"}`, et un battement toutes les 50 ms tant qu'une touche est tenue. Le serveur renvoie état et position (≈ 5-10 Hz).
- **Chien de garde côté serveur** : plus de battement pendant ~250 ms, ou WebSocket fermée, ou onglet masqué → `M6` + coupure du doseur. En plus, le robot s'arrête de lui-même à 150 ms sans M5.
- Un seul mouvement manuel à la fois ; refusé pendant un tracé, une init ou un programme. Verrou unique avec les actions existantes de `ServiceRobot` (le robot n'accepte qu'une connexion TCP).
- **Pas à pas** : lit N0, calcule la cible, la **limite aux bornes connues**, envoie un `M2` à la vitesse d'approche. Ne s'empile pas : un pas à la fois.
- Le bouton **ARRÊT** (déjà visible) et la touche **Échap** sont fixes, non réassignables ; ils coupent doseur + `M6`/`R4`.
- Exigences : robot connecté, armé, case « zone dégagée / main sur l'arrêt d'urgence » cochée.

### 5.3 Page Configuration (`static/configuration.html` + `configuration.js`)
Sections, en s'appuyant sur `/robot/preparation`, `/robot/ping`, `/doseur/*` existants :
1. **Câblage** : tableau et schéma des branchements (source : CLAUDE.md « Affectation cible des E/S » + les infos que l'utilisateur fournira). Contenu statique éditable.
2. **Réseau** : IP du robot (192.168.200.180), IP du PC à fixer (192.168.200.250/24) avec la commande `netsh` (Windows, en administrateur), réglages du pendant (External Run Mode, Start Channel = Ethernet).
3. **Tests** : ping ; connexion robot (B0, B1, N0 en lecture, statut) ; doseur (liste des ports COM, relais et entrées en lecture, DI2, écriture 0 V sur AO5) ; bouton « tout tester » avec résultat vert/rouge et piste de dépannage en français pour chaque échec.
4. Lien vers Pilotage manuel et Calibration. Mode **Simulation** disponible partout.

### 5.4 Page Pilotage manuel (`static/manuel.html` + `manuel.js`)
Position X/Y/Z en direct, niveau de vitesse JOG, taille du pas, mode continu ou pas, état des touches. Panneau **Touches** : tableau `touche → action` modifiable (clic puis appui sur la touche). Stocké dans `config.json` (`touches`).
Actions possibles : `robot_continu {axe, sens}`, `robot_pas {axe, sens}`, `doseur_maintenu {tension_V}` (flash court renouvelé comme dans le tracé, AO5 réglé), `doseur_retrait`. Les touches sont ignorées dans un champ de saisie ; perte de focus ou touche relâchée = arrêt.
Ma proposition de défaut : flèches = X/Y, Page haut/bas = Z, `[`/`]` = niveau de vitesse, Maj = pas à pas, Espace = dosage, `R` = retrait.

### 5.5 Calibration du plateau (`static/calibration.html`, `services/calibration.py`)
Assistant guidé par le pilotage manuel :
1. **Z surface** : amener la pointe au contact (ou à la hauteur de référence choisie) → « Enregistrer Z ».
2. **Trois coins de la zone utile** : arrière-gauche, arrière-droit, avant-gauche, vus par l'opérateur côté devant. Pour chacun : amener la pointe, « Enregistrer » (N0 lit la position).
3. Le calcul donne une transformation **affine plateau → robot** : rotation/permutation XY, miroirs, décalage, et dimensions réelles (largeur × profondeur). Contrôle : échelle ≈ 1, cohérence des angles, coins dans la course lue au robot ; sinon message d'erreur.
4. **Essai en « L » asymétrique** guidé à vitesse basse et Z haut pour vérifier avant utilisation.
Stockage : `config.json` → `calibration {coins_robot, matrice, largeur_mm, profondeur_mm, date}`. Le **canvas prend les dimensions du plateau** et affiche son rectangle ; les conversions de `services/trajectoire.py` utilisent la matrice, et **remplacent** `inverser_x/y` quand la calibration existe (repli sur l'ancien comportement sinon). Tout point hors limites → refus avant lancement, avec la liste des points fautifs. Recalibrer est bloqué pendant un tracé.

### 5.6 Limites
Source de vérité des limites du robot : lecture robot (B1 ou `SH-5`) à valider ; à défaut, saisie manuelle depuis la mesure aux touches (les « limites plateau » de la page Setup deviennent calculées). Les limites utilisées pour refuser un tracé = intersection (course lue au robot, zone utile calibrée).

## 6. Étapes (chacune testable seule ; l'ordre est la dépendance)
1. Page Configuration + tests de connexion (aucune action robot ; pas de dépendance).
2. Pilotage manuel : pilote JOG + simulateur + service + WebSocket + page (dépend de la validation M4/M5/M6 au banc).
3. Calibration (dépend de 2).
4. Touches configurables, robot et doseur (dépend de 2).
Chaque étape s'accompagne de tests `pytest` en simulation et d'un protocole d'essai au banc (§7).

## 7. Validation au banc (avec l'utilisateur présent, zone dégagée, main sur l'arrêt d'urgence)
Dans l'ordre, un essai à la fois, **vitesse basse, Z haut, loin des bords** :
1. Lecture seule : B1 (limites de course, comparées aux 300/320/100), N0 (R=0 ?).
2. `M6` seul → on attend `m6 FFFF` (sans danger).
3. `M4` avec les valeurs de l'**exemple du manuel** (réservés `00`/`0`/`0`, vitesse **0**), X+ ; sinon variante du tableau §7.4 (`05`/`1`/`1`) si `m4 FFFF`. Quelques `M5` puis `M6` ; comparer N0 avant/après. **L'exemple du manuel utilise la vitesse haute : ne pas la reproduire.**
4. **Chien de garde** : M4 puis 3 M5, on cesse d'envoyer → mesurer que le robot s'arrête en ~150 ms.
5. Chaque axe et chaque sens ; direction physique observée (X avant/arrière ? Y gauche/droite ? Z+ vers le bas ?).
6. Arrivée en butée à vitesse basse ; réponse `m6` non sollicitée ; N0 pendant un JOG (autorisé ?).
7. Pas à pas M2 relatif ; refus hors course.
8. Calibration complète puis essai en « L ».
Les résultats sont notés dans les docs (§9) avec « testé le … ».

## 8. Risques et points laissés au constructeur
- Lecture de la socket avec réponses non sollicitées (m6 à la limite, m5 FFFF) et lectures N0 intercalées pendant le JOG : à valider ; si impossible, position estimée sans N0 pendant le JOG.
- Vitesses JOG réelles inconnues (réglées au pendant) : afficher « basse / moyenne / haute », mesurer la vitesse réelle au banc et la noter.
- Latence navigateur → WebSocket → robot dans l'enchaînement M5 à 100 ms : le chien de garde robot (150 ms) est la sécurité ; en cas de décrochages fréquents, plus de tolérance côté serveur sans toucher au 150 ms du robot.
- Le Z de référence et la signification de « Z+ vers le bas » doivent être vérifiés avant toute limite Z.
- Mac de développement : pas de matériel, tout se vérifie en simulation ; les essais réels se font sous Windows au banc.
- Existe déjà dans `docs/superpowers/specs/` un design plus ancien (`2026-11-09-webapp-produit-design.md`) d'une direction différente (produit avec auth/programmes/STL) : il n'est pas pris en compte ici.

## 9. Documentation à produire (pour la phase B)
À la fin de chaque étape validée : mise à jour de `docs/02-janome-protocole.md` (JOG validé, formats exacts), `docs/03-janome-comportements.md` (repères, course, vitesses mesurées), `docs/06-webapp-api.md`, `docs/10-points-ouverts.md` (axe R, limites). Ces documents sont le **cahier des charges validé** de la reconstruction.

## 10. Décisions prises par l'assistant (à confirmer ou corriger)
- Trois coins de zone utile plutôt que quatre bords : rotation, miroir et échelle se déduisent de trois points, et le quatrième coin est calculé.
- Pas à pas : 0,1 / 1 / 5 / 10 mm ; vitesse du JOG par défaut = basse ; vitesse du pas à pas = `vitesse_approche_mm_s`.
- Touches par défaut (§5.4) ; Échap et ARRÊT fixes.
- Le dosage manuel est autorisé pendant un JOG (action volontaire de l'opérateur) mais coupé par tout arrêt, perte de battement ou relâchement de touche.
- Pas de commit des fichiers de ce document tant que vous ne le demandez pas.
