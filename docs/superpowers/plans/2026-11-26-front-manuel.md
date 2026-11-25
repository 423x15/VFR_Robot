# Écran Manuel du nouveau front — plan d'implémentation (plan 2)

> **Pour les agents** : sous-compétence requise : `superpowers:executing-plans` (ou `subagent-driven-development`). Les étapes utilisent des cases `- [ ]`.

**Objectif** : remplacer le gabarit « bientôt » de `#/manuel` par l'écran Manuel complet (JOG continu et pas à pas, pavé à l'écran utilisable à l'iPad, doseur Start/Stop/Retrait/débit, touches réglables, défaut doseur + Acquitter), sur le WebSocket `/ws/manuel` existant.

**Architecture** : la logique (quels messages partent, quand tout s'arrête) est dans des modules **purs** testables avec `node --test` ; le DOM (pavé, boutons, clavier) est une couche mince par-dessus. Le serveur garde toutes les règles de sécurité (chien de garde 250 ms, JOG 10 s max, origine) ; le seul changement serveur est une durée maximale de dosage maintenu et quatre actions de touches.

**Stack** : JS natif en modules ES, sans build ; FastAPI + pytest ; `node --test` (Node ≥ 22).

**Spec** : `docs/superpowers/specs/2026-11-25-refonte-frontend-design.md` (§ 7.3 Manuel, § 8 iPad, § 9 identité) · maquette `docs/maquette/maquette.html` (section `#manuel`) · contexte `docs/superpowers/REPRISE.md`.

## Contraintes globales
- Français partout, nombres avec virgule décimale (`decimale()` de `front/js/format.js`), pas d'emoji ni de pictogramme. Les flèches `↑ ← ↓ →` de la maquette sont du texte : le glyphe `→` manque aux polices embarquées, donc **libeller par `Y+ / X−`…, pas par des flèches**.
- Toute page : `monter(conteneur, {store, appeler, sous})` renvoie sa fonction de démontage (qui doit **tout arrêter** : JOG, doseur, WebSocket, écouteurs globaux).
- Seul `front/public/` est accessible sans session ; l'écran Manuel est dans `front/js/` (session requise). Le WebSocket vérifie déjà origine et session.
- Cibles tactiles ≥ 44 px (pavé, boutons de l'écran Manuel, case de sécurité). Aucune interaction qui dépende du survol. Toute action clavier existe en bouton.
- ARRÊT reste visible et inchangé ; ne **pas** réintroduire de minuteur qui empile des requêtes devant lui.
- Sur ce robot **Z+ descend** ; vitesses JOG niveaux 0/1/2 = 5 / 7 / 47 mm/s (mesurées). Échap est réservée à l'arrêt, jamais réassignable.
- Commandes : `cd webapp && python3 -m pytest -q` ; `cd webapp && node --test "front/tests/*.test.mjs"`.
- `webapp/config.json` est la vraie config du banc : sauvegarder avant tout essai manuel qui fait un `PUT /api/config`, restaurer après.

## Décisions de conception (à valider avant d'exécuter)
1. **Start/Stop (S/T) = dosage « verrouillé »** : Start envoie `{"type":"doseur","tension_v"}` et la page continue d'envoyer des battements ; Stop envoie `doseur_stop`. Le serveur coupe tout si les battements cessent. **Nouveau** : le serveur coupe aussi après `DUREE_MAX_DOSAGE_S = 30 s` (filet analogue aux 10 s du JOG), sinon un dosage verrouillé n'a aucune limite.
2. **Un seul débit affiché** (V, pas 0,1, plage 0–10). Start, la touche « maintenir le dosage » et le bouton « maintenir » utilisent tous le débit affiché ; au montage il vaut `debit_v` de `/api/etat` s'il existe, sinon le `tension_v` de la première touche `doseur_maintenu`, sinon 3,0 V. Le champ `tension_v` des touches reste (initialisation) mais n'est plus la tension envoyée.
3. **Quatre nouvelles actions de touches** : `dosage_start` (S), `dosage_stop` (T), `debit_plus` (`Equal`), `debit_moins` (`Minus`). La config existante du banc a déjà `touches` : les nouvelles touches n'y apparaissent qu'avec « Touches par défaut » ; les boutons à l'écran marchent dans tous les cas.
4. **Pas de case « clavier actif »** séparée : une case unique « Zone dégagée, main sur l'arrêt d'urgence » (44 px) autorise tout mouvement (clavier et pavé) ; décochée ou page quittée = arrêt. Le robot doit être armé (étape Mise en route du Banc) ; sinon message avec lien vers `#/banc/miseenroute`.
5. **Échap = ARRÊT global** (toutes les pages), et ARRÊT affiche un accusé « Arrêt envoyé » 3 s en cas de succès.

## Revue — cas à ne pas casser (chacun a son test dans la tâche indiquée)
- Deux directions opposées sur le même axe tenues ensemble : arrêt, pas de mouvement (tâche 2).
- Un second doigt/axe pendant un JOG : ignoré (un seul axe à la fois, comme le serveur) (tâche 2).
- Perte du focus, onglet masqué, `pointercancel`, WebSocket fermée : tout arrêter, et ne rien rejouer à la reconnexion (tâches 2 et 4).
- Débit hors plage ou non numérique : borné à 0–10, jamais envoyé tel quel (tâche 3).
- Dosage verrouillé oublié : coupé par le serveur après 30 s (tâche 1) ; Start refusé tant que « Retrait » n'a pas fini n'est pas à gérer côté front (le serveur refuse, message affiché) (tâche 4).
- Défaut doseur DI2 pendant un dosage : bandeau + Acquitter, Start/Maintenir désactivés (tâche 4).

---

## Structure des fichiers

| Fichier | Rôle |
|---|---|
| `webapp/services/manuel.py` (modifié) | limite `DUREE_MAX_DOSAGE_S` |
| `webapp/api/config.py`, `webapp/services/config.py` (modifiés) | 4 actions de touches + défauts |
| `webapp/front/js/pages/manuel/pilote.js` (créé) | logique pure : appuis/relâchements → messages WS |
| `webapp/front/js/pages/manuel/debit.js` (créé) | logique pure : borne, pas, format du débit |
| `webapp/front/js/pages/manuel/liaison.js` (créé) | client WebSocket (état, erreurs, fermeture) |
| `webapp/front/js/pages/manuel/touches.js` (créé) | libellés des touches + éditeur « Modifier les touches » |
| `webapp/front/js/pages/manuel.js` (remplacé) | assemblage de la page |
| `webapp/front/public/css/manuel.css` (créé), `index.html` (modifié) | styles |
| `webapp/front/js/main.js`, `topbar.js` (modifiés) | Échap global, accusé d'ARRÊT |
| `webapp/front/js/pages/banc/calibration.js` (modifié) | texte renvoyant à l'écran Manuel |
| `webapp/front/tests/pilote.test.mjs`, `debit.test.mjs`, `touches.test.mjs`, `liaison.test.mjs` (créés) | tests node |
| `webapp/tests/test_manuel.py`, `test_config.py` (modifiés) | tests serveur |

---

### Tâche 1 : Serveur — durée maximale du dosage et nouvelles actions de touches

**Fichiers** : modifier `webapp/services/manuel.py`, `webapp/api/config.py`, `webapp/services/config.py` ; tests `webapp/tests/test_manuel.py`, `webapp/tests/test_config.py`.

**Interfaces**
- Produit : `ServiceManuel(..., duree_max_dosage_s: float = DUREE_MAX_DOSAGE_S)` ; constante `DUREE_MAX_DOSAGE_S = 30.0`. Après la durée, `arreter()` est appelé et `derniere_erreur` contient « durée maximale ».
- Produit : actions de touche valides `dosage_start`, `dosage_stop`, `debit_plus`, `debit_moins` (sans paramètres) dans `ToucheParams`.

- [ ] **Étape 1 : tests qui échouent** — dans `test_manuel.py`, `test_dosage_coupe_apres_duree_maximale` (horloge factice déjà utilisée par les autres tests : `doseur_maintenu(5.0)`, avancer l'horloge au-delà de `duree_max_dosage_s=1.0` avec battements, attendre la boucle ; asserter `etat()["doseur"] is None` et `"durée maximale" in derniere_erreur`) et `test_dosage_sous_la_limite_continue`. Dans `test_config.py`, `test_nouvelles_actions_de_touches_acceptees` (PUT avec chacune des 4 actions → 200) et `test_action_inconnue_refusee` (→ 422) ; `test_defauts_contiennent_s_t_plus_moins` (`KeyS`, `KeyT`, `Equal`, `Minus`).
- [ ] **Étape 2 : lancer** `cd webapp && python3 -m pytest tests/test_manuel.py tests/test_config.py -q` — attendu : échecs sur ces tests seulement.
- [ ] **Étape 3 : implémenter** — dans `_boucle`, même schéma que la limite JOG : mémoriser `_dosage_debut` dans `doseur_maintenu` ; au-delà de `_duree_max_dosage_s`, renseigner `derniere_erreur` (« Dosage arrêté : durée maximale (30 s) atteinte — relancer pour continuer ») et `arreter()`. Ajouter les 4 actions à la liste blanche de `ToucheParams` (aucun paramètre exigé) et leurs 4 touches aux défauts de `DEFAUTS["touches"]` (`KeyS`, `KeyT`, `Equal`, `Minus`) sans en retirer d'existantes ; `Space` reste `doseur_maintenu`.
- [ ] **Étape 4 : lancer toute la suite** `cd webapp && python3 -m pytest -q` — attendu : tout passe.
- [ ] **Étape 5 : commit** `feat(manuel): durée maximale du dosage verrouillé et actions de touches S/T/débit`.

---

### Tâche 2 : Logique pure du pilotage (`pilote.js`)

**Fichiers** : créer `webapp/front/js/pages/manuel/pilote.js` ; test `webapp/front/tests/pilote.test.mjs`.

**Interfaces**
- Produit : `creerPilote({ envoyer, getNiveau, getPasMm, getModePas, getDebit, onDebit, onChange })` →
  `{ activer(bool), presser(id, liaison, pasAPas?), relacher(id), toutArreter(), battementNecessaire() }`.
  - `liaison = { action, params }` avec les actions de la config : `robot_continu`, `robot_pas`, `doseur_maintenu`, `doseur_retrait`, `niveau_suivant`, `pas_suivant`, `dosage_start`, `dosage_stop`, `debit_plus`, `debit_moins`.
  - `envoyer(msg)` reçoit les messages du protocole `/ws/manuel` (`jog`, `pas`, `doseur`, `doseur_stop`, `retrait`, `stop`, `battement`).
  - `getModePas()` vrai = le mode « pas à pas » est choisi : `robot_continu` envoie alors un `pas` au lieu d'un `jog`.
  - `getDebit()` donne le débit affiché (V) ; `onDebit(delta)` demandé par `debit_plus/moins` (le module `debit.js` borne).
  - `battementNecessaire()` vrai si un JOG, un dosage maintenu ou **verrouillé** est actif : la page l'utilise pour envoyer `{type:"battement"}` toutes les 50 ms.
  - `onChange(etat)` avec `{ tenues: string[], verrouille: boolean }`.

- [ ] **Étape 1 : tests** (un par ligne, `envoyer` espionné ; chaque test asserte la liste exacte des messages) :
  `inactif : presser n'envoie rien` · `jog continu : un jog avec axe, sens, niveau` · `relâcher : un stop` · `mode pas à pas : un pas de pas_mm, aucun jog` · `deux sens opposés sur un axe : un stop, aucun jog, plus rien tant que tout n'est pas relâché` · `un second axe pendant un JOG est ignoré` · `maintenir le dosage : message doseur avec le débit affiché` · `relâcher le dosage : doseur_stop` · `dosage_start verrouille : battementNecessaire vrai après relâchement de la touche` · `dosage_stop : doseur_stop et verrouille faux` · `toutArreter : stop, déverrouille, vide les touches` · `toutArreter sans rien d'actif : n'envoie rien` · `retrait : message retrait, refusé (rien envoyé) pendant un dosage verrouillé` · `debit_plus/debit_moins : onDebit(+1)/(−1)` · `activer(false) : équivaut à toutArreter`.
- [ ] **Étape 2 : lancer** `cd webapp && node --test "front/tests/pilote.test.mjs"` — attendu : échec (module absent).
- [ ] **Étape 3 : implémenter** en portant `webapp/static/touches.js` (même règles de conflit et d'un seul axe), sans aucun accès à `window`/`document` ; ajouter les actions `dosage_start`/`dosage_stop`/`debit_*` et l'état « verrouillé ».
- [ ] **Étape 4 : lancer** la même commande — attendu : tout passe.
- [ ] **Étape 5 : commit** `feat(front): logique pure du pilotage manuel`.

---

### Tâche 3 : Débit (`debit.js`)

**Fichiers** : créer `webapp/front/js/pages/manuel/debit.js` ; test `webapp/front/tests/debit.test.mjs`.

**Interfaces**
- Produit : `PAS_DEBIT_V = 0.1` ; `borner(v: unknown) -> number` (0–10, arrondi au 0,1 V, non numérique → 0) ; `ajuster(v: number, delta: number) -> number` (v + delta × 0,1 borné) ; `formater(v: number) -> string` (« 3,0 », virgule décimale, une décimale) ; `debitInitial(etat, touches) -> number` (règle de la décision 2).

- [ ] **Étape 1 : tests** : `borner(12) === 10`, `borner(-1) === 0`, `borner("x") === 0`, `borner(NaN) === 0`, `borner(3.04) === 3`, `ajuster(9.95, 1) === 10`, `ajuster(0, -1) === 0`, `ajuster(3, 1) === 3.1` (pas d'erreur de flottant : `3.0000000000000004` interdit), `formater(3) === "3,0"`, `debitInitial` : priorité `etat.doseur.debit_v`, puis première touche `doseur_maintenu`, puis 3.
- [ ] **Étape 2 : lancer** `cd webapp && node --test "front/tests/debit.test.mjs"` — attendu : échec.
- [ ] **Étape 3 : implémenter** les quatre fonctions (arrondir avec `Math.round(v * 10) / 10`).
- [ ] **Étape 4 : lancer** — attendu : tout passe.
- [ ] **Étape 5 : commit** `feat(front): bornes et format du débit`.

---

### Tâche 4 : Liaison WebSocket et page Manuel

**Fichiers** : créer `front/js/pages/manuel/liaison.js`, `front/public/css/manuel.css` ; remplacer `front/js/pages/manuel.js` ; modifier `front/index.html` (ajouter `<link … manuel.css>`) ; test `front/tests/liaison.test.mjs`.

**Interfaces**
- Consomme : `creerPilote` (tâche 2), `ajuster/borner/formater/debitInitial` (tâche 3), `el`/`champNombre` de `front/js/dom.js`, `decimale` de `format.js`.
- Produit : `creerLiaison({ url, onEtat, onErreur, onOuverte, onFermee, WebSocketImpl = WebSocket }) -> { envoyer(msg): boolean, fermer(), ouverte(): boolean }`. `envoyer` renvoie `false` sans rien lever si la socket n'est pas ouverte. **Aucune reconnexion automatique** : la fermeture arrête tout (le serveur le fait) et la page propose un bouton « Reconnecter ».
- Produit : `monter(conteneur, {store, appeler}) -> demonter`, où `demonter` fait `toutArreter()`, ferme la socket et retire tous les écouteurs de `window`/`document`.

**Disposition (spec § 7.3, maquette)** : plateau + position X/Y/Z en grand à gauche (position issue des messages `etat` du WebSocket, donc `decimale`, « — » si absente) ; à droite le panneau : case de sécurité, Déplacement (pavé en croix **aligné sur les flèches par défaut du serveur** : haut = `X−`, bas = `X+`, gauche = `Y−`, droite = `Y+` ; la maquette n'est qu'illustrative sur ce point ; plus `Z+ (descendre)` / `Z− (monter)`), vitesse (Lente 5 / Moyenne 7 / Rapide 47 mm/s), mode (Continu / Pas à pas avec pas réglable, 1 mm par défaut, borné 0,1–50), Doseur (− débit +, Start S, Stop T, « Maintenir le dosage », Retrait R, ligne « Aucun défaut doseur » ou bandeau d'erreur + bouton Acquitter), tableau des touches avec « Modifier les touches » (tâche 5). Le plateau est un rectangle aux dimensions de la calibration (`/api/calibration`, repli `limites_robot` de `/api/config`) avec un point à la position courante ; pas de dessin au-delà.

- [ ] **Étape 1 : tests de `liaison.js`** avec une `WebSocketImpl` factice : `envoyer sans ouverture renvoie false` · `les messages etat et erreur sont routés` · `un message illisible est ignoré sans exception` · `fermer appelle close` · `la fermeture distante appelle onFermee`.
- [ ] **Étape 2 : lancer** `cd webapp && node --test "front/tests/liaison.test.mjs"` — attendu : échec.
- [ ] **Étape 3 : implémenter `liaison.js`** (URL `ws(s)://` + `location.host` + `/ws/manuel`, construite par la page).
- [ ] **Étape 4 : implémenter la page** selon la disposition ci-dessus. Règles précises :
  - Pavé et boutons Z : `pointerdown` → `setPointerCapture` puis `pilote.presser("pad:X+", liaison)` ; `pointerup`, `pointercancel`, `lostpointercapture` → `pilote.relacher`. `touch-action: none`, `user-select: none` sur le pavé. Bouton « Maintenir le dosage » identique avec `doseur_maintenu`.
  - Start/Stop/Retrait : clics simples (appui bref : `presser` puis `relacher`).
  - Clavier : `keydown`/`keyup` sur `window` (ignorés si le focus est dans un champ), `e.repeat` ignoré, Majuscule enfoncée = pas à pas pour cet appui ; `blur`, `pagehide`, `visibilitychange` (masqué) → `toutArreter()`.
  - Battement : `setInterval` 50 ms qui envoie `{type:"battement"}` si `pilote.battementNecessaire()`.
  - Case de sécurité décochée ou robot non armé (`store.courant().robot.arme`) ou `perime` → tout désactivé (`disabled` sur les commandes, classe visuelle) et `pilote.activer(false)`.
  - Défaut doseur : message `etat` avec `defaut_doseur` non nul, ou `store.courant().doseur.defaut` → alerte rouge + Acquitter (`POST /doseur/acquitter`, via `appeler`) ; Start et Maintenir désactivés tant que le défaut est là.
  - Fermeture de la socket : message « Liaison fermée — le robot et le doseur sont arrêtés » + bouton « Reconnecter » ; aucune commande n'est rejouée.
  - Vitesse et mode : segments `.seg` existants ; `getNiveau()` = 0/1/2 ; `niveau_suivant`/`pas_suivant` des touches font défiler ces segments.
- [ ] **Étape 5 : suite complète** `cd webapp && node --test "front/tests/*.test.mjs" && python3 -m pytest -q` — attendu : tout passe.
- [ ] **Étape 6 : vérification dans le navigateur** (voir tâche 7) puis commit `feat(front): écran Manuel (JOG, pavé tactile, doseur)`.

---

### Tâche 5 : Touches réglables (`touches.js`)

**Fichiers** : créer `front/js/pages/manuel/touches.js` ; test `front/tests/touches.test.mjs` ; intégrer dans la page (tâche 4).

**Interfaces**
- Produit : `ACTIONS: Record<string,string>` (libellé de chaque action, 10 actions) ; `libelleLiaison({action, params}) -> string` (ex. « Robot Y+ (continu) », « Doseur (maintenu) », « Start dosage ») ; `nomTouche(code: string) -> string` (`KeyS`→« S », `ArrowUp`→« Haut », `Space`→« Espace », `Equal`→« + », `Minus`→« − ») ; `validerBrouillon(touches) -> string | null` (message d'erreur : touche en double, Échap interdite) ; `monterEditeur(conteneur, { getTouches, setTouches, appeler }) -> demonter`.
- Consomme : `GET /api/touches/defaut`, `PUT /api/config {touches}`.

- [ ] **Étape 1 : tests** : `nomTouche` (5 cas ci-dessus + `F5` → « F5 ») ; `libelleLiaison` pour chaque action ; `validerBrouillon` renvoie `null` pour les défauts, un message pour un doublon, un message pour `Escape`.
- [ ] **Étape 2 : lancer** `cd webapp && node --test "front/tests/touches.test.mjs"` — attendu : échec.
- [ ] **Étape 3 : implémenter** les trois fonctions pures, puis l'éditeur en portant `webapp/static/editeur-touches.js` : capture de touche en phase de capture (`window.addEventListener("keydown", …, true)`, `stopImmediatePropagation`), refus d'Échap, bouton « Touches par défaut » (charge sans enregistrer), « Enregistrer » (`PUT`, affichage de l'erreur serveur telle quelle), « Annuler » ; pendant la capture, le pilote est désactivé (la touche choisie ne doit pas déclencher d'action). Boutons ≥ 44 px.
- [ ] **Étape 4 : lancer** la suite node — attendu : tout passe.
- [ ] **Étape 5 : commit** `feat(front): tableau et éditeur des touches du Manuel`.

---

### Tâche 6 : Échap = ARRÊT, accusé d'ARRÊT, cibles tactiles, lien de calibration

**Fichiers** : modifier `front/js/topbar.js`, `front/js/main.js`, `front/public/css/shell.css` ou `composants.css`, `front/js/pages/banc/calibration.js` ; tests `front/tests/topbar.test.mjs` (existant, ajouter), `webapp/tests/test_front_app.py` si le texte est vérifié.

**Interfaces**
- Produit : `monterBarre(...)` expose en plus `declencherArret()` (même code que le clic sur ARRÊT) et affiche `Arrêt envoyé` dans un `aria-live` de la barre pendant 3 s en cas de succès (l'échec garde le bandeau existant).
- Modifié : `main.js` branche `keydown` Échap sur `barre.declencherArret()` quel que soit le focus ; l'écouteur du Manuel envoie aussi `stop` par la liaison (tâche 4) mais **ne dépend pas** de celui-ci.

- [ ] **Étape 1 : tests** (dans `topbar.test.mjs`, avec le style des tests existants) : `formater l'accusé` si une fonction pure est extraite (`messageArret(ok, erreur)`), sinon `Échap appelle declencherArret` via une fonction pure `estToucheArret(event)` (vrai pour `code === "Escape"`, faux pour tout le reste, y compris avec `e.repeat`).
- [ ] **Étape 2 : lancer** `cd webapp && node --test "front/tests/topbar.test.mjs"` — attendu : échec sur les nouveaux tests.
- [ ] **Étape 3 : implémenter**. CSS : `@media (pointer: coarse) { .btn, .seg button { min-height: 44px } input[type=checkbox] { width: 28px; height: 28px } }` (corrige aussi la case de sécurité de Mise en route). `calibration.js` : retirer « (écran en construction : …) » ; le texte devient « Amener la pointe sur chaque coin avec l'écran Manuel (déplacement lent), puis relever le coin ici. » ; garder le lien vers l'ancienne page d'essai en « L ».
- [ ] **Étape 4 : suite complète** node + pytest — attendu : tout passe.
- [ ] **Étape 5 : commit** `feat(front): Échap = ARRÊT, accusé d'arrêt, cibles tactiles de 44 px`.

---

### Tâche 7 : Vérification en simulation, documentation

**Fichiers** : modifier `docs/superpowers/REPRISE.md`, `CLAUDE.md` (ligne d'état) ; supprimer `docs/superpowers/specs/.Rhistory`.

- [ ] **Étape 1 : sauvegarder** `cp webapp/config.json /tmp/config.sauve.json` (ou dans le scratchpad), lancer `cd webapp && VFR_PIN=aucun python3 -m uvicorn main:app --port 8000`, `POST /robot/connecter {"sim":true}` et `/doseur/connecter {"sim":true}`.
- [ ] **Étape 2 : parcours dans le navigateur** `http://localhost:8000/app/#/manuel` (via le serveur, pas un fichier local), à 768, 1024 et 1280 px : ARRÊT toujours visible ; la position bouge au JOG (pavé à la souris, puis clavier, puis `Majuscule`+flèche pour un pas) ; relâcher arrête ; masquer l'onglet arrête ; débit − / + et bornes ; Start, puis Stop ; Start laissé 30 s s'arrête seul et le message s'affiche ; Retrait ; défaut simulé → Acquitter ; fermeture de la socket → « Reconnecter » ; changer de page pendant un JOG → arrêt ; Échap sur chaque page ; éditeur de touches (capture, doublon refusé, Échap refusée, défauts, enregistrement). Rapporter ce qui a été réellement vu et ce qui ne l'a pas été.
- [ ] **Étape 3 : restaurer** `webapp/config.json` et vérifier `git status` (le fichier ne doit pas apparaître modifié).
- [ ] **Étape 4 : documentation** — REPRISE : plan 2 livré en simulation, **non testé au banc ni sur iPad**, décisions 1 à 5, plan 3 = Atelier ; CLAUDE.md : une ligne.
- [ ] **Étape 5 : commit** `docs: plan 2 (Manuel) livré, reprise au plan 3`.

---

### Tâche 8 : Porte banc (avec l'utilisateur, robot dégagé, main sur l'arrêt d'urgence)

À faire par l'utilisateur sur le PC Windows ; ne **jamais** lancer seul.
- [ ] JOG lent sur X, Y puis Z avec le pavé à la souris et au clavier ; vérifier les sens (X+ plateau recule, Y+ droite, Z+ descend) et qu'un JOG s'arrête au relâchement.
- [ ] Pas à pas 1 mm : distance réelle.
- [ ] Amener la pointe aux trois coins puis relever dans Banc › Calibration.
- [ ] Doseur à vide (sans pointe) : Start/Stop, Maintenir, Retrait, débit ± ; vérifier la coupure à 30 s.
- [ ] Sur iPad (si disponible) : pavé au doigt, relâchement, passage en arrière-plan = arrêt.

---

## Auto-revue
- Couverture de la spec § 7.3 : JOG clavier + pavé (tâches 2, 4) ; 3 vitesses, continu/pas à pas (4) ; doseur débit/Start/Stop/Retrait (2, 3, 4) ; touches réglables (5) ; défaut + Acquitter (4) ; sécurités conservées (serveur inchangé sauf la limite de dosage, tâche 1) ; § 8 : pointer events, cibles 44 px, aucune action clavier sans bouton (4, 6).
- Reportés du plan 1 et traités ici : Échap, accusé d'ARRÊT, cibles 44 px, lien calibration (6), `.Rhistory` (7).
- **Point à confirmer avec l'utilisateur** : décision 1 (dosage verrouillé + limite 30 s) et décision 2 (un seul débit affiché pour toutes les touches de dosage).
