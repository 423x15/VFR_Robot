# Configuration, pilotage manuel et calibration du plateau — Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Une interface salon où l'on vérifie le câblage et les connexions, pilote le robot à la main (JOG et pas à pas) et au clavier (doseur compris), puis calibre le plateau pour que le dessin du canvas corresponde à la réalité.

**Architecture:** On étend la webapp FastAPI existante (phase « A » prototype). Le pilote `JanomeEthernet` gagne le JOG (M4/M5/M6) avec son simulateur ; un `ServiceManuel` pilote le JOG derrière un WebSocket avec chien de garde ; une calibration affine (3 coins) remplace les miroirs `inverser_x/y` dans `executer_cordon`. Pages statiques en JavaScript vanilla.

**Tech Stack:** Python 3.12, FastAPI + WebSocket natif, pytest (`TestClient`), JavaScript vanilla en modules ES, sans build, sans CDN.

**Spec:** `docs/superpowers/specs/2026-11-25-config-jog-calibration-design.md`

## Global Constraints
- Travailler sur une **nouvelle branche** `feature/config-jog-calibration` depuis `master` ; jamais sur `master`. Les étapes « Commit » ne s'exécutent qu'avec l'accord de l'utilisateur.
- Langue du projet : français (interface, messages d'erreur disant quoi vérifier, commentaires, noms métier). Annotations de type, fonctions courtes, pas de dépendance nouvelle (`pyserial`, `pytest`, `fastapi`, `httpx` déjà là).
- Tout code tourne en simulation (`sim=True`) ; le matériel n'est jamais requis par `pytest`.
- Règles de sécurité conservées : aucune action robot sans « armer » ; `arret_temporaire`/`jog_arreter` toujours permis ; dosage toujours en flash court (0,6 s, renouvelé toutes les 0,25 s) ; doseur coupé avant tout arrêt ; Échap et bouton ARRÊT non réassignables.
- JOG : niveau de vitesse par défaut **0 (basse)** ; jamais le niveau 2 (haute) sans choix explicite. Axes JOG : X, Y, Z seulement (le JR3303N-BC n'a pas d'axe R). Port 10030 interdit (déjà garanti par le pilote).
- Course supposée du robot (à vérifier au banc) : X 0-300, Y 0-320, Z 0-100 mm ; Z+ descend vers le plateau.
- Ethernet : trame `longueur(4) + 0x0303 + ASCII`, sans `$`, SUM ni CR (les tests peuvent comparer à `banc.janome.construire_trame` pour les SUM du manuel).
- Pas de refonte (machine à états, flux unique, auth) : phase B, hors périmètre.
- Lancer les tests : `cd banc-dosage && python -m pytest -q` et `cd webapp && python -m pytest -q`.

## Review Focus
1. Touche tenue puis onglet masqué, perte de focus ou touche relâchée hors fenêtre : le robot et le doseur s'arrêtent (Task 4 test chien de garde, Task 5 gestionnaires `blur`/`visibilitychange`).
2. WebSocket fermée en plein JOG ou plein dosage manuel : `M6` envoyé et doseur coupé (Task 4).
3. Un second `jog` pendant un JOG, ou deux directions opposées : refus / arrêt, jamais deux M4 empilés (Task 4 ; Task 5 côté touches).
4. Calibration avec coins alignés, confondus ou non perpendiculaires : refusée avec message clair (Task 6).
5. Tracé qui dépasse le plateau calibré ou la course du robot : refusé avant tout mouvement, doseur non touché (Task 6).
6. `M4` refusé (`FFFF`, mauvais mode) : erreur claire, aucune boucle M5 démarrée (Tasks 1 et 4).

## Structure des fichiers
| Fichier | Rôle |
|---|---|
| `banc-dosage/banc/janome_ethernet.py` (modif) | `jog_demarrer/entretenir/arreter` |
| `banc-dosage/banc/simulation.py` (modif) | `FauxJanome` : M4/M5/M6, course, chien de garde simulé |
| `banc-dosage/robot_console.py` (modif) | commande `jog` pour les essais au banc |
| `webapp/services/robot.py` (modif) | délégations JOG, `deplacer_relatif`, drapeau `_jog_actif` |
| `webapp/services/manuel.py` (nouveau) | `ServiceManuel` : boucle M5, battement, doseur maintenu, chien de garde |
| `webapp/api/manuel.py` (nouveau) | WebSocket `/ws/manuel` |
| `webapp/services/diagnostic.py`, `webapp/api/diagnostic.py` (nouveaux) | tests de connexion robot / doseur |
| `webapp/services/calibration.py`, `webapp/api/calibration.py` (nouveaux) | calcul affine, limites, routes |
| `webapp/services/trajectoire.py` (modif) | `executer_cordon` utilise la calibration |
| `webapp/services/config.py`, `webapp/api/config.py` (modif) | clés `touches`, `calibration`, `limites_robot` |
| `webapp/static/configuration.{html,js}`, `manuel.{html,js}`, `calibration.{html,js}`, `touches.js` (nouveaux) | pages et module clavier |
| `docs/11-branchements.md` (nouveau) | guide de branchements corrigé |

---

### Task 1: Pilote JOG (M4/M5/M6) et simulateur
**Files:**
- Modify: `banc-dosage/banc/janome_ethernet.py` (après `arret_temporaire`), `banc-dosage/banc/simulation.py` (`FauxJanome._traiter`, `__init__`), `banc-dosage/robot_console.py`
- Test: `banc-dosage/tests/test_janome_ethernet.py`

**Interfaces:**
- Produces (`JanomeEthernet`) :
  - `JOG_AXES: dict[str, int] = {"X": 0, "Y": 1, "Z": 2}` ; trame M4 = `00` + axe(2) + sens(2) + niveau(2) + 56 zéros (`JOG_RESERVES` supprimé après validation au banc).
  - `jog_demarrer(axe: str, sens: int, niveau: int = 0) -> None` : exige l'armement ; `ValueError` si axe ∉ JOG_AXES, sens ∉ {1, −1} ou niveau ∉ {0,1,2} ; envoie M4 ; `JanomeError` si la réponse est différente de `0000`.
  - `jog_entretenir() -> None` : envoie M5 (`02`) sous verrou, **sans lire de réponse**.
  - `jog_arreter() -> bool` : toujours permis ; envoie M6 ; True si `0000`, False si `FFFF` (pas de JOG).
- Produces (`FauxJanome`) : attributs `horloge` (callable, défaut `time.monotonic`), `COURSE = {"x": 300.0, "y": 320.0, "z": 100.0}`, `DELAI_GARDE_S = 0.15`, `PAS_JOG_MM = 1.0`, `_jog: dict | None`.

- [ ] **Step 1: Tests (échec attendu)** dans `test_janome_ethernet.py`, avec les fixtures `faux` / `robot_arme` existantes :
  - `test_trame_m4_exemple_manuel` : `construire_trame("M","4", donnees)` où `donnees` = `"00"+"0"+"0"+"00"+"2"+"0"+"0"*56` doit valoir `b"$M4" + donnees.encode() + b"83\r"` (SUM 83 du manuel) ; et `JanomeEthernet._donnees_m4("X", 1, 2) == donnees`.
  - `test_trames_m5_m6_manuel` : `construire_trame("M","5","02") == b"$M502E4\r"`, `construire_trame("M","6") == b"$M683\r"`.
  - `test_jog_refuse_sans_armement` : `JanomeError` sur un robot non armé ; `jog_arreter()` reste permis.
  - `test_jog_axe_r_refuse` : `jog_demarrer("R", 1)` lève `ValueError`.
  - `test_jog_deplace_puis_arrete` : après `jog_demarrer("X", 1, 0)` et 5 × `jog_entretenir()`, `position()["x_mm"] == 5.0` ; `jog_arreter() is True`.
  - `test_m5_sans_m4_tolere` : `jog_entretenir()` sans M4, puis `position()` répond normalement (la réponse `m5 FFFF` non sollicitée est écartée).
  - `test_limite_de_course_m6_non_sollicite` : position simulée X = 299.5, M4 X+, un M5 → `position()["x_mm"] == 300.0` et reste exploitable ; `jog_arreter()` ne lève pas.
  - `test_chien_de_garde_simule` : `faux._interne.horloge` pilotée à la main ; M4, avancer l'horloge de 0,2 s, M5 → position inchangée et `faux._interne._jog is None`.
  - `test_m4_refuse_leve_erreur` : simulateur forcé à répondre `FFFF` (`faux._interne.refuser_jog = True`) → `JanomeError` dont le message cite « mode External Run ».
- [ ] **Step 2: Lancer** `cd banc-dosage && python -m pytest tests/test_janome_ethernet.py -q` — échecs attendus (méthodes absentes).
- [ ] **Step 3: Implémenter les méthodes de l'interface** dans `janome_ethernet.py`. `_donnees_m4(axe, sens, niveau) -> str` (staticmethod) = `reserves[0] + str(axe) + reserves[1] + ("00" si sens=1 sinon "01") + str(niveau) + reserves[2] + "0"*56` (ordre de l'exemple du manuel : champs N4-5, N6, N7, N8-9, N10, N11, outil). M5 : sous `self._lock`, via `_envoyer("M", "5", "02")` ; M6 : `_requete("M", "6")`.
- [ ] **Step 4: Implémenter dans `FauxJanome._traiter`** (après M1) : M4 → vérifie `len(donnees) == 64`, pose `_jog` ; si `refuser_jog` : `m4 FFFF`, sinon `m4 0000`. M5 sans `_jog` → `m5 FFFF` ; M5 si `horloge() − dernier > DELAI_GARDE_S` → `_jog = None` + `m5 FFFF` ; sinon avance la position d'un `PAS_JOG_MM` borné à `[0, COURSE]` et met à jour `dernier` ; si la borne est atteinte → `_jog = None` et renvoie `m6 0000` (non sollicité) ; sinon aucune réponse. M6 → `m6 0000` si `_jog` puis `_jog = None`, sinon `m6 FFFF`.
- [ ] **Step 5: Commande `jog`** dans `robot_console.py` : `jog <X|Y|Z><+|-> [niveau=0] [secondes=1]` (secondes ≤ 3) : affiche N0, M4, M5 toutes les 100 ms, M6, affiche N0 ; refus clair si le robot n'est pas un `JanomeEthernet` ou n'est pas armé. Vérifier : `python robot_console.py --sim` puis `armer`, `jog X+ 0 1`, `position`.
- [ ] **Step 6: Tests** `python -m pytest -q` (banc-dosage) — tout vert.
- [ ] **Step 7: Commit** `feat: JOG M4/M5/M6 dans le pilote Ethernet et le simulateur`.

---

### Task 2: Validation du JOG sur le robot réel (porte, pas de code) — ✅ FAIT le 2026-11-25
**Files:** Modify `docs/02-janome-protocole.md`, `docs/03-janome-comportements.md`, `docs/10-points-ouverts.md`, spec §3 (colonne « Statut »).

À faire avec l'utilisateur, sous Windows, robot dégagé, main sur l'arrêt d'urgence, `python robot_console.py --ip 192.168.200.180 --debug`, robot armé et initialisé. Un essai à la fois, **niveau 0, Z haut, loin des bords** :
- [x] **Step 1:** `statut`, `position` ; relever R (attendu 0) ; `brut B1` : noter le texte complet (les limites de course y sont, champs 100-171).
- [x] **Step 2:** M6 sans M4 → attendu `m6 FFFF` (sans danger).
- [x] **Step 3:** `jog X+ 0 1` avec `JOG_RESERVES = ("00","0","0")`. Si `m4 FFFF` : essayer `("05","1","1")` (variable `JanomeEthernet.JOG_RESERVES`). Noter celle qui marche. Comparer N0 avant/après.
- [x] **Step 4:** chien de garde : M4, 3 M5, ne plus rien envoyer → le robot s'arrête en ≈150 ms (observer, éventuellement vidéo).
- [x] **Step 5:** chaque axe et sens ; noter la direction physique de X+, Y+, Z+ et si les 3 valeurs de N0 évoluent comme prévu.
- [x] **Step 6:** butée à vitesse basse : réponse `m6` non sollicitée ? N0 pendant un JOG autorisé ? Mesurer la vitesse réelle (mm/s) des niveaux 0/1.
- [x] **Step 7:** Reporter résultats et décisions (réserves retenues, axes, course mesurée, lecture N0 possible ou non) dans les docs listées ; si M4/M5 s'avère inutilisable, noter le repli (M2 courts) et **s'arrêter pour réviser le plan** avant la Task 4.

---

**Résultat :** M4/M5/M6 utilisables sur X, Y, Z ; format à 2 car. par champ (l'ancien format donnait `FFFE` pour Y/Z) ; réserves `05/1/1` sans objet ; N0 lisible pendant un JOG ; M6 sans JOG répond `0000` ; vitesses niveau 0/1/2 ≈ 5-6 / 7 / 47 mm/s ; pas de repli M2 nécessaire. Détails : `docs/02`, `03`, `10`. Non fait : butée, course réelle (Task 8).

---

### Task 3: Tests de connexion et page Configuration
**Files:**
- Create: `webapp/services/diagnostic.py`, `webapp/api/diagnostic.py`, `webapp/static/configuration.html`, `webapp/static/configuration.js`, `docs/11-branchements.md`
- Modify: `webapp/main.py` (router `/api`), `webapp/static/index.html` (carte « Configuration »)
- Test: `webapp/tests/test_diagnostic.py`

**Interfaces:**
- Produces: `diagnostiquer_robot(service: ServiceRobot) -> list[dict]` (ids `b0`, `b1`, `n0`) ; `diagnostiquer_doseur(doseur: ServiceDoseur) -> list[dict]` (ids `relais`, `entrees`, `defaut_di2`, `ao`). Chaque élément : `{"id": str, "titre": str, "etat": "ok" | "echec", "detail": str, "aide": str}` (`aide` non vide si `echec`, en français, tirée de la table de dépannage du guide). Routes : `POST /api/diagnostic/robot`, `POST /api/diagnostic/doseur` → `{"resultats": [...], "ok": bool}` ; 503 si non connecté.

- [ ] **Step 1: Tests (échec attendu)** :
  - `test_diagnostiquer_robot_sim_tout_ok` : `ServiceRobot(sim=True)` → 3 résultats, tous `ok`.
  - `test_diagnostiquer_robot_echec_donne_aide` : `service.position` remplacé par une fonction qui lève → l'élément `n0` est `echec` et `aide` non vide ; les autres tests sont quand même exécutés.
  - `test_diagnostiquer_doseur_sim_tout_ok` : `ServiceDoseur(sim=True)` → 4 résultats `ok` ; l'AO5 est relue à 0.0 V.
  - `test_defaut_di2_detecte_clignotement` : `doseur.relay.entrees` remplacée par une suite qui alterne l'entrée DI2 (index 1) à chaque lecture → `defaut_di2` = `echec`.
  - `test_route_diagnostic_503_sans_connexion` : `TestClient`, `api.robot._service = None` → 503.
- [ ] **Step 2: Lancer** `cd webapp && python -m pytest tests/test_diagnostic.py -q` — échecs attendus.
- [ ] **Step 3: Implémenter** `services/diagnostic.py` (lectures seules ; le test AO écrit **0 V** sur `ServiceDoseur.AO_DEBIT` puis relit ; DI2 = 6 lectures espacées de 150 ms, plus de 2 changements d'état = défaut) et `api/diagnostic.py` (utilise `api.robot.get_service` / `api.doseur.get_doseur`) ; monter dans `main.py`.
- [ ] **Step 4: Documentation de câblage** : copier le guide `~/Downloads/Banc de dosage ViscoTec guide de tous les branchements.md` vers `docs/11-branchements.md` en corrigeant (a) la consigne de débit sur **AO5** (le code et le banc l'utilisent ; faire confirmer à l'utilisateur le branchement physique du fil vert), (b) l'Ethernet validé (IP 192.168.200.180, port TCP 10031, PC en 192.168.200.250/24 via `netsh`, pendant : External Run Mode + Start Channel = Ethernet).
- [ ] **Step 5: Page** `configuration.html/js` : sections Câblage (tableaux et check-list avant mise sous tension du guide, dépannage par symptôme), Réseau (valeurs ci-dessus), Tests (boutons « Tester le robot », « Tester le doseur », « Tout tester » avec pastilles vert/rouge, détail et aide), liens vers la check-list `/demarrage.html`, avec case « Simulation » comme `demarrage.js`. Lien depuis `index.html`.
- [ ] **Step 6: Vérifier** `python -m pytest -q` ; puis lancer `cd webapp && python -m uvicorn main:app --port 8000` et, dans le navigateur, connecter en simulation (`POST /robot/connecter {"sim":true}`, `POST /doseur/connecter {"sim":true}`), ouvrir `/configuration.html`, « Tout tester » : tout vert ; casser un test (robot non connecté) : message et aide lisibles.
- [ ] **Step 7: Commit** `feat: page Configuration, câblage et tests de connexion`.

---

### Task 4: Service de pilotage manuel et WebSocket
**Files:**
- Modify: `webapp/services/robot.py`
- Create: `webapp/services/manuel.py`, `webapp/api/manuel.py`
- Modify: `webapp/main.py`
- Test: `webapp/tests/test_manuel.py`

**Interfaces:**
- Consumes: `JanomeEthernet.jog_demarrer/entretenir/arreter` (Task 1), `ServiceDoseur.regler_debit(tension_v)`, `.doser(duree_s)`, `.arret_urgence()`.
- Produces (`ServiceRobot`) : `jog_demarrer(axe: str, sens: int, niveau: int) -> None` (utilise `_exiger_pret`, pose `_jog_actif`), `jog_entretenir() -> None`, `jog_arreter() -> None` (toujours permis, efface `_jog_actif`), `deplacer_relatif(axe: str, delta_mm: float, vitesse_mm_s: float, limites: dict) -> None` (non bloquant via `_lancer_fond("pas", …)` : lit N0, borne la cible dans `limites` `{"x":(min,max),"y":…,"z":…}`, M2 ; `ValueError` si le delta est nul après bornage). `occupe` devient vrai pendant un JOG.
- Produces (`ServiceManuel(robot, doseur, horloge=time.monotonic, delai_garde_s=0.25)`) : `jog(axe, sens, niveau) -> None` (lance le thread M5 toutes les 0,1 s ; `RuntimeError` si un JOG est déjà actif), `battement() -> None`, `pas(axe, sens, pas_mm) -> None`, `doseur_maintenu(tension_v: float) -> None` (règle l'AO, flash 0,6 s renouvelé toutes les 0,25 s tant que le battement vit), `doseur_relache() -> None`, `retrait() -> None`, `arreter() -> None` (M6 + doseur coupé, idempotent), `etat() -> dict` (`jog`, `doseur`, `position`).
- WebSocket `/ws/manuel` : messages entrants `{"type": "jog", "axe", "sens", "niveau"}`, `{"type": "pas", "axe", "sens", "pas_mm"}`, `{"type": "doseur", "tension_v"}`, `{"type": "doseur_stop"}`, `{"type": "retrait"}`, `{"type": "battement"}`, `{"type": "stop"}` ; sortants `{"type": "etat", ...}` ≈ 5 Hz et `{"type": "erreur", "msg": str}`. Fermeture de la socket ⇒ `arreter()`.

- [ ] **Step 1: Tests (échec attendu)** (`ServiceRobot(sim=True)`, `ServiceDoseur(sim=True)`, horloge factice) :
  - `test_jog_avance_tant_que_battement` : `jog("X",1,0)`, battements, `time.sleep(0.5)` → position X > 2 mm ; `arreter()` → la position cesse d'évoluer.
  - `test_chien_de_garde_sans_battement` : après `jog` et `delai_garde_s` écoulé sans battement, le JOG est arrêté tout seul (`etat()["jog"] is None`) et le doseur est coupé.
  - `test_second_jog_refuse` : `RuntimeError` au deuxième `jog` ; le premier continue.
  - `test_jog_refuse_non_arme` : `PermissionError` après `desarmer()`.
  - `test_jog_m4_refuse_pas_de_boucle` : simulateur `refuser_jog = True` → exception, aucun thread M5 actif.
  - `test_pas_borne_aux_limites` : X=299, `pas("X", 1, 10)` → cible 300 (bornée), pas de `FFFF` ; `pas` de 0 mm effectif → `ValueError`.
  - `test_doseur_maintenu_puis_battement_perdu` : AO5 réglée à la tension, relais CH1 fermé ; sans battement → relais ouverts et AO à 0 V.
  - `test_ws_fermeture_arrete_tout` : `TestClient.websocket_connect("/ws/manuel")`, envoyer un `jog` puis fermer → JOG arrêté.
  - `test_ws_message_invalide` : un `axe` inconnu renvoie `{"type":"erreur"}` sans fermer la socket.
- [ ] **Step 2: Lancer** `cd webapp && python -m pytest tests/test_manuel.py -q` — échecs attendus.
- [ ] **Step 3: Implémenter les délégations dans `ServiceRobot`**, `arret_urgence()` appelle aussi `jog_arreter()`.
- [ ] **Step 4: Implémenter `ServiceManuel`** : un thread unique de boucle (période 0,1 s) qui, tant qu'un JOG est actif, envoie M5 ; qui renouvelle le flash si le doseur est maintenu ; et qui applique le chien de garde (`horloge() − dernier_battement > delai_garde_s` ⇒ `arreter()`). Position lue par `robot.position()` dans `etat()` (si la lecture N0 pendant un JOG est impossible d'après la Task 2, renvoyer la dernière valeur avec `perime: true`).
- [ ] **Step 5: Implémenter `api/manuel.py`** (le service est construit à partir de `api.robot._service` et `api.doseur._doseur` à l'ouverture de la socket ; erreurs sans service → message `erreur` puis fermeture) ; monter dans `main.py` sans préfixe.
- [ ] **Step 6: Tests** `python -m pytest -q` (webapp) — tout vert, y compris les tests existants.
- [ ] **Step 7: Commit** `feat: service de pilotage manuel et WebSocket /ws/manuel`.

---

### Task 5: Page Pilotage manuel et touches par défaut
**Files:**
- Modify: `webapp/services/config.py` (`_DEFAUTS["touches"]`), `webapp/api/config.py` (`ConfigParams.touches`), `webapp/static/index.html`
- Create: `webapp/static/manuel.html`, `webapp/static/manuel.js`, `webapp/static/touches.js`
- Test: `webapp/tests/test_config.py` (ajout)

**Interfaces:**
- Produces (config) : `touches: list[{"touche": str, "action": str, "params": dict}]` ; actions : `robot_continu {axe, sens}`, `robot_pas {axe, sens}`, `doseur_maintenu {tension_v}`, `doseur_retrait {}`, `niveau_suivant {}`, `pas_suivant {}`. Défauts (spec §5.4) : `ArrowRight`/`ArrowLeft` → Y±, `ArrowUp`/`ArrowDown` → X∓/X± (le sens physique réel sera corrigé après la Task 2), `PageUp`/`PageDown` → Z−/Z+, `BracketRight` → `niveau_suivant`, `ShiftLeft` (modificateur : continu ↔ pas à pas), `Space` → `doseur_maintenu {tension_v: 6.0}`, `KeyR` → `doseur_retrait`. `Escape` : réservé, absent de la liste modifiable.
- Produces (`touches.js`) : `export function creerClavier(ws, getTouches, onEtat)` : gère `keydown`/`keyup` (ignore `repeat`, les champs de saisie et les touches réservées), envoie un battement toutes les 50 ms tant qu'une touche d'action est tenue, envoie `stop` à `keyup`, `blur` de la fenêtre, `visibilitychange` (masqué) et `close` de la socket ; deux touches de directions opposées sur le même axe ⇒ `stop` et rien ne démarre.

- [ ] **Step 1: Tests** dans `test_config.py` : `read_config()` renvoie `touches` par défaut avec `Space` → `doseur_maintenu` et aucune entrée pour `Escape` ; `PUT /api/config {"touches": [...]}` persiste ; une touche `Escape` fournie est refusée (422).
- [ ] **Step 2: Lancer** `python -m pytest tests/test_config.py -q` — échec attendu.
- [ ] **Step 3: Implémenter** les défauts et la validation (Pydantic : `Literal` sur `action`, rejet de `Escape`).
- [ ] **Step 4: Page `manuel.html/js`** : position X/Y/Z en direct, niveau JOG (basse/moyenne/haute, **basse présélectionnée**), pas (0,1/1/5/10 mm), bascule continu/pas à pas, cases « zone dégagée / main sur l'arrêt d'urgence » et « clavier actif » (désactivé tant que robot non armé ou case non cochée), boutons directionnels à la souris (appui maintenu = JOG, relâche = stop, mêmes règles de sécurité que les touches), bouton ARRÊT et `Escape` (`stop` + `/api/stop`), liste des touches actives en lecture seule. Lien depuis `index.html`.
- [ ] **Step 5: Vérifier en simulation** : `uvicorn`, connecter robot et doseur en sim, armer, ouvrir `/manuel.html` : une flèche tenue fait varier la position, relâchée elle s'arrête ; changer d'onglet pendant l'appui arrête ; Espace règle l'AO5 et ferme CH1 tant qu'il est tenu ; `Escape` coupe tout. Noter les résultats observés dans le message de commit.
- [ ] **Step 6: Tests** `python -m pytest -q` — tout vert.
- [ ] **Step 7: Commit** `feat: page de pilotage manuel au clavier (touches par défaut)`.

---

### Task 6: Calibration du plateau : calcul, limites, application au tracé
**Files:**
- Create: `webapp/services/calibration.py`, `webapp/api/calibration.py`
- Modify: `webapp/services/config.py` (`calibration: None`, `limites_robot`), `webapp/api/config.py`, `webapp/services/trajectoire.py` (`executer_cordon`), `webapp/main.py`
- Test: `webapp/tests/test_calibration.py`, `webapp/tests/test_trajectoire.py` (ajout)

**Interfaces:**
- Produces (`services/calibration.py`) :
  - `calculer_calibration(coins: dict[str, tuple[float, float]]) -> dict` avec clés `arriere_gauche`, `arriere_droit`, `avant_gauche` (mm robot). Repère canvas : origine arrière-gauche, `u` vers la droite, `v` vers l'opérateur (avant), en mm. Retourne `{"origine": [x, y], "eu": [dx, dy], "ev": [dx, dy], "largeur_mm": float, "profondeur_mm": float, "coins_robot": {...}, "date": iso}` (`eu`, `ev` unitaires). `ValueError` en français si largeur ou profondeur < 20 mm, ou si l'angle entre `eu` et `ev` s'écarte de 90° de plus de 3°.
  - `canvas_vers_robot(calib: dict, u: float, v: float) -> tuple[float, float]` ; `robot_vers_canvas(calib: dict, x: float, y: float) -> tuple[float, float]` (inverse).
  - `points_hors_limites(calib: dict, points: list[tuple[float, float]], limites_robot: dict) -> list[int]` : indices des points hors `[0, largeur] × [0, profondeur]` ou dont l'image sort de `limites_robot` (`{"x": [0, 300], "y": [0, 320], "z": [0, 100]}`).
- Routes : `POST /api/calibration {"coins": {...}}` calcule et enregistre dans `config.json` (clé `calibration`) ; `DELETE /api/calibration` ; `GET /api/calibration`. Pas d'enregistrement pendant un cordon (409).

- [ ] **Step 1: Tests (échec attendu)** `test_calibration.py` :
  - `test_orientation_directe` : coins (10,20), (110,20), (10,70) → largeur 100, profondeur 50 ; `canvas_vers_robot(c, 100, 50) == (110.0, 70.0)`.
  - `test_plateau_tourne_et_miroir` : coins (300,0), (300,100), (250,0) → axes permutés ; l'aller-retour `robot_vers_canvas(canvas_vers_robot(c,u,v)) == (u,v)` à 1e-6.
  - `test_refus_coins_alignes`, `test_refus_coins_confondus`, `test_refus_angle_non_droit` (angle 80°) : `ValueError`.
  - `test_points_hors_limites` : un point à u > largeur et un point dont l'image robot dépasse X = 300 sont tous deux signalés.
  - `test_executer_cordon_calibre_refuse_hors_plateau` (dans `test_trajectoire.py`) : `cfg["calibration"]` posée, point hors plateau → `on_erreur` appelé avec les indices fautifs, **aucune** commande robot (`robot._robot` simulé : position inchangée) et relais du doseur inchangés.
  - `test_executer_cordon_calibre_envoie_les_bons_points` : points dans le plateau, puis position finale du robot simulé = `canvas_vers_robot` du dernier point (tolérance 0,5 mm) ; `on_position` renvoie des coordonnées canvas.
  - `test_executer_cordon_sans_calibration_inchange` : comportement actuel (miroirs, clamp) conservé.
- [ ] **Step 2: Lancer** `cd webapp && python -m pytest tests/test_calibration.py tests/test_trajectoire.py -q` — échecs attendus.
- [ ] **Step 3: Implémenter** `calibration.py` (calcul vectoriel, aucune bibliothèque) puis `api/calibration.py` ; défauts config : `limites_robot` = course du Global Constraints, `calibration: None`.
- [ ] **Step 4: Brancher `executer_cordon`** : si `cfg["calibration"]` existe, ignorer `clamp_points` et les miroirs, vérifier `points_hors_limites` (message : « tracé hors plateau : points n° … ») avant tout mouvement, convertir avec `canvas_vers_robot` et ramener les callbacks avec `robot_vers_canvas` ; le chemin existant reste inchangé sans calibration.
- [ ] **Step 5: Tests** `python -m pytest -q` — tout vert.
- [ ] **Step 6: Commit** `feat: calibration affine du plateau et limites appliquées au tracé`.

---

### Task 7: Page Calibration, canvas aux dimensions du plateau, essai en L
**Files:**
- Create: `webapp/static/calibration.html`, `webapp/static/calibration.js`
- Modify: `webapp/static/test.js`, `webapp/static/app.js` (dimensions du canvas), `webapp/static/setup.html` (limites remplacées par un lien vers la calibration quand elle existe)
- Test: `webapp/tests/test_calibration.py` (route statique)

- [ ] **Step 1: Test** : `GET /calibration.html` → 200 et contient les ids `btn-coin-arriere-gauche`, `btn-coin-arriere-droit`, `btn-coin-avant-gauche`, `btn-z`, `btn-appliquer`.
- [ ] **Step 2: Page** : réutilise le WebSocket et `touches.js` de la page manuel (pilotage intégré) ; assistant en 4 étapes (Z de dépôt → `PUT /api/config {z_depot_mm}` depuis `/robot/etat` position ; trois coins par « Enregistrer » qui lit la position réelle ; aperçu du rectangle et des axes calculés ; « Appliquer » → `POST /api/calibration`). Message d'erreur du serveur affiché tel quel. Bouton « Essai en L » : trace un « L » asymétrique (60×20 mm, vitesse 10 mm/s, doseur **non** activé) pour comparaison visuelle.
- [ ] **Step 3: Canvas** : `test.js` et `app.js` créent le canvas avec `largeur_mm = calibration.largeur_mm` et `hauteur_mm = calibration.profondeur_mm` quand `GET /api/config` contient une calibration, sinon 400×400 ; le rectangle du plateau est dessiné. Les cases « Miroir X/Y » du bandeau sont masquées si calibré.
- [ ] **Step 4: Vérifier en simulation** : calibrer avec trois coins simulés, retourner sur `/test.html` : le canvas change de taille et un tracé hors plateau est refusé avec message.
- [ ] **Step 5: Tests** `python -m pytest -q` — tout vert.
- [ ] **Step 6: Commit** `feat: page de calibration et canvas aux dimensions du plateau`.

---

### Task 8: Validation au banc de la calibration et du clavier (porte)
**Files:** Modify `docs/03-janome-comportements.md`, `docs/06-webapp-api.md`, `docs/10-points-ouverts.md`, spec §3.

Avec l'utilisateur, robot dégagé, main sur l'arrêt d'urgence :
- [x] **Step 1 (✅ 2026-11-25, robot réel : JOG continu et pas à pas OK, touches par défaut déjà bien orientées, aucune correction nécessaire) :** pilotage manuel réel par la page (Task 5) : continu niveau 0 puis pas à pas ; corriger les touches par défaut selon les directions physiques relevées en Task 2 (modifier `_DEFAUTS["touches"]`).
- [x] **Step 2 (✅ 2026-11-25 : plateau 320 × 300 mm, coins (0,0)/(0,320)/(300,0), Z dépôt 56,56 mm) :** calibration réelle des trois coins et du Z ; relever course réelle, taille et orientation du plateau ; comparer aux 300/320/100 supposés et aux champs de B1.
- [ ] **Step 3:** essai en « L » à vitesse basse, Z haut ; puis un cordon de test sans matériau : le dessin du canvas doit coïncider avec la trajectoire réelle ; un tracé dépassant le plateau doit être refusé.
- [x] **Step 4 (✅ docs 02, 03, 04, 10, REPRISE) :** consigner résultats, limites réelles et décisions (valeurs corrigées dans `_DEFAUTS`) dans les docs ; mettre à jour la liste « ce qui est prouvé » destinée à la phase B.

---

### Task 9: Éditeur de touches
**Files:**
- Modify: `webapp/static/manuel.html`, `webapp/static/manuel.js`, `webapp/static/touches.js`
- Test: `webapp/tests/test_config.py` (ajout)

- [ ] **Step 1: Tests** : `PUT /api/config` refuse deux actions sur la même touche (422) et une `tension_v` hors 0-10 ; accepte `robot_continu` avec `axe` ∈ {X, Y, Z} et `sens` ∈ {1, −1} ; refuse `axe: "R"`.
- [ ] **Step 2: Lancer** `python -m pytest tests/test_config.py -q` — échecs attendus.
- [ ] **Step 3: Valider** côté Pydantic (unicité des touches, bornes) dans `api/config.py`.
- [ ] **Step 4: Panneau « Touches »** dans `manuel.html` : tableau touche → action modifiable (clic sur la case puis appui sur la touche ; refus de `Escape` avec explication ; sélection de l'action et de ses paramètres ; tension du débit pour `doseur_maintenu`), boutons « Enregistrer » (`PUT /api/config`) et « Rétablir les défauts ».
- [ ] **Step 5: Vérifier en simulation** : réaffecter Espace → `doseur_maintenu` 3 V, recharger la page, la touche garde son réglage ; deux touches identiques refusées avec message.
- [ ] **Step 6: Tests** `python -m pytest -q` — tout vert ; **Commit** `feat: éditeur de touches du pilotage manuel`.

---

## Auto-revue
- **Couverture du spec** : §5.1 → Task 1 ; §5.2 → Tasks 4-5 ; §5.3 → Task 3 ; §5.4 → Tasks 5 et 9 ; §5.5 → Tasks 6-7 ; §5.6 → Task 6 (`limites_robot`, intersection plateau ∩ course) ; §7 → Tasks 2 et 8 ; §9 → Tasks 2, 3, 8. Lacune assumée : la lecture automatique des limites par `B1`/`SH-5` n'est pas codée tant que le format n'est pas relevé au banc (Task 2, étape 1) ; en attendant, `limites_robot` est une valeur de config.
- **Cohérence des noms** : `jog_demarrer/entretenir/arreter` (pilote, `ServiceRobot`, `ServiceManuel.jog/arreter`), `calibration` (config) et `calculer_calibration` / `canvas_vers_robot` / `robot_vers_canvas` / `points_hors_limites` utilisés à l'identique dans les Tasks 6-7.
- **Hors périmètre** (phase B) : machine à états, flux unique, auth, DI2 en arrière-plan pendant un cordon, étalonnage débit/balance.
