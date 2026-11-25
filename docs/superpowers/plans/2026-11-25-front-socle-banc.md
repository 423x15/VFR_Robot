# Nouveau front — plan 1 : socle et écran Banc

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** Livrer le socle du nouveau front (coquille, navigation, thèmes clair/sombre, état global, ARRÊT, login) et son premier écran complet, **Banc**, à côté des anciennes pages qui restent en service.

**Architecture :** Le nouveau front vit dans `webapp/front/` (JavaScript natif en modules ES, sans build, sans CDN) et est servi par FastAPI sous `/app/`. Les anciennes pages de `webapp/static/` ne sont pas touchées : on bascule la racine `/` vers `/app/` seulement quand tous les écrans existent (dernier plan). Un store d'état unique interroge `GET /api/etat` toutes les secondes ; les pages s'y abonnent.

**Tech Stack :** FastAPI, pytest (backend) ; JS natif ES modules ; `node --test` (Node ≥ 22, **outil de développement uniquement**, jamais requis sur le PC du banc) pour la logique JS pure ; polices IBM Plex (licence OFL) embarquées.

**Spec :** `docs/superpowers/specs/2026-11-25-refonte-frontend-design.md` (§ 3, 6, 7.5, 7.6, 9) · maquette `docs/maquette/maquette.html` · plans suivants : voir « Suite ».

## Global Constraints

- Français partout ; messages d'erreur avec piste de dépannage `{code, message, aide}`.
- **Aucune ressource externe** : pas de CDN, pas de Google Fonts, pas d'URL `http(s)://` dans `webapp/front/` (sauf dans des commentaires de licence).
- Pas de framework JS, pas d'étape de build ; modules ES (`<script type="module">`).
- Design system ViscoTec : IBM Plex Sans (interface), IBM Plex Mono (valeurs numériques, chiffres tabulaires) ; rayons 4 px (champs) / 8 px (boutons, cartes) ; pas d'emoji ni de pictogramme ; chrome en `blue-900`/`blue-800` ; contraste de texte ≥ 4,5:1 ; anneau de focus 3 px visible.
- Bouton **ARRÊT** rouge, toujours visible, appelle `POST /api/stop`.
- État affiché toujours **lu sur le serveur** (`GET /api/etat`), jamais mémorisé dans le navigateur (seuls le thème et la case « préparation à la main » peuvent l'être).
- Aucune action qui fait bouger le robot sans la confirmation « opérateur présent, zone dégagée, main sur l'arrêt d'urgence ».
- Sur ce robot **Z+ fait descendre** la pointe : `z_deplacement_mm` doit être **strictement inférieur** à `z_depot_mm`.
- Tests : tout en simulation (`sim`), `cd webapp && python -m pytest -q` ; `cd webapp && node --test front/tests`.
- Ne pas modifier `banc-dosage/` ni les pages de `webapp/static/`.

## Review Focus

1. PIN actif et appareil sans session : `/app/` redirige vers le login, les assets du login restent accessibles, aucun autre asset ni API n'est accessible. (Task 1)
2. `GET /api/etat` quand le robot n'est pas connecté, ou le doseur absent : réponse 200 avec `connecte: false`, jamais une 500/503 (la barre du haut doit rester affichable). (Task 2)
3. `z_deplacement_mm >= z_depot_mm`, ou `limites` avec min ≥ max : refus 422 avec message explicite. (Task 3)
4. Perte du serveur pendant le polling : la barre du haut passe en « Serveur injoignable » sans lever d'exception, et reprend seule au retour. (Task 7)
5. ARRÊT cliqué pendant qu'une requête précédente est en attente : l'appel part immédiatement, sans file d'attente. (Task 8)

---

## Fichiers

```
webapp/
  api/etat.py                          NOUVEAU  GET /api/etat (agrégat lecture seule)
  api/auth.py                          MODIF    PUBLIC_PREFIXES, redirection vers le login du nouveau front
  api/config.py                        MODIF    validation z_deplacement_mm et limites
  services/config.py                   MODIF    défaut z_deplacement_mm
  main.py                              MODIF    router etat, montage /app, redirection login
  front/
    index.html                         coquille (barre du haut, zone de page)
    public/                            seul dossier accessible sans session
      login.html  login.js
      css/tokens.css base.css shell.css composants.css
      fonts/IBMPlexSans-*.woff2 IBMPlexMono-*.woff2 + LICENSE-OFL.txt
      logo-viscotec.png
    js/
      main.js          démarrage : thème, store, routeur, barre du haut
      theme.js         choix du thème (logique pure + application au DOM)
      router.js        route depuis le hash (logique pure)
      api.js           fetch normalisé -> erreurs {code, message, aide}
      etat.js          store d'état + sondage + badges (logique pure séparée)
      topbar.js        rendu de la barre du haut + ARRÊT
      pages/atelier.js manuel.js recettes.js   pages provisoires (gabarit « bientôt »)
      pages/banc/index.js miseenroute.js calibration.js zone.js hauteurs.js reseau.js acces.js
    tests/             *.test.mjs  (node --test)
  tests/test_front_app.py  test_etat.py  test_front_hors_ligne.py
```

---

### Task 1 : servir `/app/` et protéger par le PIN

**Files :** Modifier `webapp/main.py`, `webapp/api/auth.py` ; créer `webapp/front/index.html` (squelette minimal), `webapp/front/public/login.html` (squelette minimal) ; test `webapp/tests/test_front_app.py`.

**Interfaces :**
- Produces : `auth.PUBLIC_PREFIXES: tuple[str, ...] = ("/app/public/",)` ; `auth.est_public(chemin: str) -> bool` ; URL `/app/` (shell) et `/app/public/login.html`.
- Le middleware `exiger_pin` redirige vers `/app/public/login.html` (303) toute page demandée sous `/app/` sans session ; les anciennes pages continuent de rediriger vers `/login.html`.

- [ ] **Step 1 : tests** dans `test_front_app.py` (fixture `client` identique à `tests/test_auth.py`, PIN `"123456"`) :
  - `test_app_sans_session_redirige_vers_login_du_nouveau_front` : `GET /app/` → 303, `Location == "/app/public/login.html"`.
  - `test_assets_publics_accessibles_sans_session` : `GET /app/public/login.html` → 200.
  - `test_autres_ressources_du_front_exigent_la_session` : `GET /app/js/main.js` → 303 ou 401 (pas 200).
  - `test_app_avec_session_sert_la_coquille` : après `POST /api/login {"pin":"123456"}`, `GET /app/` → 200, contient `"<title>"`.
  - `test_anciennes_pages_inchangees` : `GET /login.html` → 200 ; `GET /index.html` sans session → 303 vers `/login.html`.
- [ ] **Step 2 :** lancer `cd webapp && python -m pytest tests/test_front_app.py -q` → échoue.
- [ ] **Step 3 :** implémenter `est_public(chemin)` (`chemin in PUBLIC or chemin.startswith(PUBLIC_PREFIXES)`), l'utiliser dans `exiger_pin`, choisir la cible de redirection selon que le chemin commence par `/app/`. Dans `main.py` monter `StaticFiles(directory=front, html=True)` sur `/app` **avant** le montage de `/`. Les squelettes `index.html` et `login.html` contiennent seulement un `<title>` et un `<h1>`.
- [ ] **Step 4 :** relancer ce fichier puis toute la suite `python -m pytest -q` → tout passe (les 97 tests existants inclus).
- [ ] **Step 5 : Commit** `feat(front): servir le nouveau front sous /app/ avec accès par PIN`.

### Task 2 : `GET /api/etat`

**Files :** Créer `webapp/api/etat.py` ; modifier `webapp/main.py` ; test `webapp/tests/test_etat.py`.

**Interfaces :**
- Produces : `GET /api/etat` → toujours 200, JSON :
  `{"robot": {"connecte": bool, "arme": bool, "position": {"x_mm": float, "y_mm": float, "z_mm": float} | null, "execution": str | null}, "doseur": {"connecte": bool, "defaut": bool, "debit_v": float | null}, "cordon_en_cours": bool, "pin_actif": bool}`.
- Consumes : `api.robot._service` (ou `get_service`), `api.doseur._doseur`, `api.trajectoire` (état `en_cours`), `api.auth.actif()`.

- [ ] **Step 1 : tests** :
  - `test_etat_rien_connecte` : sans robot ni doseur → 200, `robot.connecte is False`, `doseur.connecte is False`, `position is None`.
  - `test_etat_robot_et_doseur_simules` : après `POST /robot/connecter {"sim":true}` et `POST /doseur/connecter {"sim":true}` → `robot.connecte`, `doseur.connecte` vrais, `robot.arme is False`, `position` avec les trois clés.
  - `test_etat_robot_arme` : après `POST /robot/armer`, `robot.arme is True`.
  - `test_etat_ne_leve_pas_si_le_robot_repond_mal` : service robot dont `position()` lève → 200, `position is None`.
  - `test_etat_expose_pin_actif`.
- [ ] **Step 2 :** lancer → échoue.
- [ ] **Step 3 :** implémenter `etat()` en lecture seule : chaque source dans son propre `try/except Exception` → valeurs « inconnu » (`None`/`False`), jamais d'exception ; ne **jamais** déclencher de commande qui bouge le robot ni écrire sur le doseur (pas d'écriture AO). Renvoyer la position sous les clés `x_mm`, `y_mm`, `z_mm` (adapter depuis `service.position()` ; vérifier son format réel dans `services/robot.py` avant d'écrire le test d'adaptation).
- [ ] **Step 4 :** tests du fichier puis suite complète → passent.
- [ ] **Step 5 : Commit** `feat(api): GET /api/etat, état global robot et doseur`.

### Task 3 : config `z_deplacement_mm` et validation de la zone

**Files :** Modifier `webapp/services/config.py`, `webapp/api/config.py` ; test dans `webapp/tests/test_config.py`.

**Interfaces :** Produces : clé de config `z_deplacement_mm: float` (défaut `0.0`, donc inférieur au défaut `z_depot_mm = 5.0` ; la règle `z_deplacement_mm < z_depot_mm` est vérifiée à chaque `PUT`) ; validation 422 sur `PUT /api/config`.

- [ ] **Step 1 : tests** :
  - `test_defaut_z_deplacement` : `read_config()["z_deplacement_mm"] == 0.0`.
  - `test_put_z_deplacement_valide` : `{"z_depot_mm": 56.6, "z_deplacement_mm": 46.6}` → 200, relu égal.
  - `test_put_z_deplacement_superieur_au_depot_refuse` : `{"z_depot_mm": 56.6, "z_deplacement_mm": 66.6}` → 422, message contient « plus petit ».
  - `test_put_limites_min_ge_max_refuse` : `{"limites": {"x_min": 100, "x_max": 50}}` → 422.
  - `test_put_limites_partielles_validees_apres_fusion` : config existante `x_max=400` ; `{"limites": {"x_min": 500}}` → 422 (validé sur la configuration fusionnée, pas sur le morceau reçu).
- [ ] **Step 2 :** lancer → échoue.
- [ ] **Step 3 :** ajouter la clé aux `_DEFAUTS` ; dans le `PUT`, valider la config **fusionnée** (z_deplacement < z_depot ; pour x et y : min < max) avant l'écriture, `HTTPException(422, "…")`.
- [ ] **Step 4 :** suite complète → passe.
- [ ] **Step 5 : Commit** `feat(config): z_deplacement_mm et validation de la zone de travail`.

### Task 4 : thèmes, polices et styles de base

**Files :** Créer `front/public/css/{tokens,base,shell,composants}.css`, `front/public/fonts/*` + `LICENSE-OFL.txt`, `front/public/logo-viscotec.png` ; test `webapp/tests/test_front_hors_ligne.py`.

**Interfaces :** Produces : variables CSS des rôles du design system, `[data-theme=light|dark]` sur `<html>` : `--bg --surface --surface-alt --border --border-strong --text --text-2 --text-muted --accent --accent-hover --accent-text --accent-soft --focus --ok-bg --ok-tx --warn-bg --warn-tx --err-bg --err-tx --ch-bg --ch-bg2 --ch-tx --ch-mut --ch-line --ch-hover --sans --mono` (valeurs copiées de `docs/maquette/maquette.html`, bloc `:root` / `[data-theme=…]`) ; classes utilitaires `.btn .btn.pri .btn.sm .badge .b-ok .b-warn .b-err .b-idle .carte .champ .val .seg .hint .mono`.

- [ ] **Step 1 : tests** (`test_front_hors_ligne.py`) :
  - `test_aucune_ressource_externe` : parcourt `webapp/front/**/*.{html,css,js,mjs}` hors `tests/` ; échoue si `https?://` apparaît hors commentaire de licence (liste blanche : lignes contenant `SIL Open Font License`) ou si `googleapis`/`cdn` apparaît.
  - `test_polices_embarquees` : les fichiers `.woff2` référencés par `@font-face` dans `tokens.css`/`base.css` existent sur disque.
  - `test_deux_themes_definis` : `tokens.css` contient `[data-theme=light]` et `[data-theme=dark]` et, pour chacune des variables listées ci-dessus, une définition dans les deux blocs.
- [ ] **Step 2 :** lancer → échoue.
- [ ] **Step 3 :** écrire les CSS à partir de la maquette. **Obtenir les polices** : IBM Plex Sans (400, 500, 600, 700) et IBM Plex Mono (400, 500) au format woff2, licence OFL, depuis le paquet npm `@fontsource/ibm-plex-sans` / `@fontsource/ibm-plex-mono` (fichiers latin) ; ce téléchargement exige l'accord de l'utilisateur (nom, source, taille à indiquer avant). Copier le logo depuis `docs/maquette/logo-viscotec.png`.
- [ ] **Step 4 :** tests du fichier → passent ; ouvrir `http://localhost:8000/app/public/login.html` hors ligne (réseau coupé) et vérifier à l'œil que les polices Plex s'affichent.
- [ ] **Step 5 : Commit** `feat(front): tokens ViscoTec, thèmes clair/sombre et polices embarquées`.

### Task 5 : `theme.js`

**Files :** Créer `front/js/theme.js` ; test `front/tests/theme.test.mjs`.

**Interfaces :** Produces :
`resoudreTheme(preference: "clair"|"sombre"|"systeme"|null, systemeSombre: boolean): "light"|"dark"` ;
`basculer(courant: "light"|"dark"): "light"|"dark"` ;
`appliquerTheme(theme: "light"|"dark", doc?: Document, stockage?: Storage): void` (pose `data-theme`, mémorise sous la clé `vfr.theme`) ;
`themeInitial(stockage?: Storage, matchMedia?: Function): "light"|"dark"`.

- [ ] **Step 1 : tests** : `resoudreTheme("systeme", true) === "dark"` ; `resoudreTheme("clair", true) === "light"` ; `resoudreTheme(null, false) === "light"` ; `basculer("light") === "dark"` ; `themeInitial` lit `vfr.theme` s'il existe, sinon la préférence système ; une valeur mémorisée invalide (`"rose"`) est ignorée.
- [ ] **Step 2 :** `cd webapp && node --test front/tests/theme.test.mjs` → échoue.
- [ ] **Step 3 :** implémenter, fonctions pures sans accès global (dépendances injectées).
- [ ] **Step 4 :** relancer → passe.
- [ ] **Step 5 : Commit** `feat(front): choix du thème clair/sombre`.

### Task 6 : `router.js`

**Files :** Créer `front/js/router.js` ; test `front/tests/router.test.mjs`.

**Interfaces :** Produces : `PAGES = ["atelier","manuel","recettes","banc"]` ; `routeDepuisHash(hash: string): {page: string, sous: string|null}` (ex. `"#/banc/zone"` → `{page:"banc", sous:"zone"}` ; hash vide ou inconnu → `{page:"atelier", sous:null}`) ; `hashPour(page: string, sous?: string): string`.

- [ ] **Step 1 : tests** : les quatre pages ; sous-page ; hash vide ; `"#/n'importe-quoi"` → atelier ; `"#/banc/inconnue"` → `{page:"banc", sous:null}` ; aller-retour `routeDepuisHash(hashPour("banc","zone"))`.
- [ ] **Step 2 :** lancer → échoue. **Step 3 :** implémenter. **Step 4 :** passe.
- [ ] **Step 5 : Commit** `feat(front): routeur par hash`.

### Task 7 : `api.js` et store d'état `etat.js`

**Files :** Créer `front/js/api.js`, `front/js/etat.js` ; tests `front/tests/api.test.mjs`, `front/tests/etat.test.mjs`.

**Interfaces :**
- `api.js` : `class ErreurApi extends Error {code: string; aide: string|null; statut: number}` ; `appeler(url: string, options?: {methode?: string, corps?: object}, fetchImpl?: Function): Promise<object>` — erreurs réseau → `ErreurApi{code:"reseau", message:"Serveur injoignable", aide:"Vérifier que le serveur tourne et que l'appareil est sur le même réseau."}` ; 401 → `code:"acces"` ; HTTP ≠ 2xx → `message` = `detail` du JSON si présent.
- `etat.js` : `badgesDepuis(etat: object|null): {robot: Badge, doseur: Badge}` avec `Badge = {texte: string, classe: "b-ok"|"b-warn"|"b-err"|"b-idle"}` (règles : etat `null` → « Serveur injoignable » `b-err` pour les deux ; robot non connecté → « Robot déconnecté » `b-idle` ; connecté non armé → « Robot connecté » `b-warn` ; armé → « Robot armé » `b-ok` ; doseur défaut → « Défaut doseur » `b-err` ; doseur connecté → « Doseur prêt » `b-ok` ; doseur absent → « Doseur déconnecté » `b-idle`) ; `creerStore(appeler: Function, periodeMs = 1000, minuteur?: {setInterval, clearInterval}): {abonner(fn): () => void, demarrer(): void, arreter(): void, courant(): object|null}`.

- [ ] **Step 1 : tests** :
  - `api` : succès renvoie le JSON ; 409 avec `{detail:"x"}` → `ErreurApi.message === "x"`, `statut 409` ; `fetch` qui lève → `code === "reseau"` avec `aide` non vide ; 401 → `code === "acces"`.
  - `badgesDepuis` : un test par règle ci-dessus (7 cas).
  - store : abonné reçoit l'état à chaque tick ; si `appeler` échoue, l'abonné reçoit `null` **sans exception** puis reçoit de nouveau l'état dès que l'appel réussit (Review Focus 4) ; `arreter()` stoppe le minuteur ; deux `demarrer()` consécutifs ne créent qu'un minuteur.
- [ ] **Step 2 :** lancer `node --test front/tests` → échoue.
- [ ] **Step 3 :** implémenter (le store appelle `appeler("/api/etat")`).
- [ ] **Step 4 :** passe.
- [ ] **Step 5 : Commit** `feat(front): client API normalisé et store d'état`.

### Task 8 : coquille, barre du haut, ARRÊT

**Files :** Créer/compléter `front/index.html`, `front/js/{main,topbar}.js`, `front/js/pages/{atelier,manuel,recettes}.js`, `front/public/css/shell.css`.

**Interfaces :** Consumes : `theme.js`, `router.js`, `api.js`, `etat.js`. Produces : chaque page exporte `monter(conteneur: HTMLElement, contexte: {store, appeler, sous: string|null}): () => void` (renvoie la fonction de démontage).
`topbar.js` exporte `monterBarre(conteneur, {store, appeler, theme}): void` ; rend logo, titre, navigation (liens `#/atelier` etc., page courante marquée), deux badges (`badgesDepuis`), position `X Y Z` (mono, `—` si inconnue), bouton thème, bouton ARRÊT.

- [ ] **Step 1 :** écrire `test_front_app.py::test_coquille_reference_les_modules` : `GET /app/` (session valide) contient `type="module"` et `js/main.js` ; et un test node `front/tests/topbar.test.mjs` sur la fonction pure `formaterPosition(pos: {x_mm,y_mm,z_mm}|null): string` (`"X 124,5  Y 88,0  Z 56,6"` avec virgule décimale et 1 décimale ; `null` → `"X —  Y —  Z —"`).
- [ ] **Step 2 :** lancer → échoue.
- [ ] **Step 3 :** implémenter. ARRÊT : `appeler("/api/stop", {methode:"POST"})` appelé **directement sur clic**, sans attendre ni mettre en file aucune autre requête (Review Focus 5) ; le texte de retour s'affiche dans un bandeau d'erreur sous la barre si l'appel échoue. Pages provisoires : carte « Cet écran sera construit dans un prochain plan » avec le nom de l'écran.
- [ ] **Step 4 :** tests ; puis **vérification manuelle en simulation** : `cd webapp && VFR_PIN=aucun python -m uvicorn main:app --port 8000`, ouvrir `/app/`, vérifier : navigation entre les 4 pages sans rechargement, bascule de thème conservée après rechargement, badges « déconnecté » puis « Robot connecté / armé » après `POST /robot/connecter {"sim":true}` (via la future page Banc ou `curl`), ARRÊT visible sur toutes les pages, serveur arrêté → badges « Serveur injoignable » puis retour tout seul.
- [ ] **Step 5 : Commit** `feat(front): coquille, navigation, barre du haut et ARRÊT`.

### Task 9 : login du nouveau front

**Files :** Compléter `front/public/login.html`, `front/public/login.js` ; modifier `webapp/api/auth.py` si besoin de la cible de redirection après connexion.

**Interfaces :** `login.js` envoie `POST /api/login {pin}` ; succès → `location.href = "/app/"` ; échec → affiche `detail` (y compris 429, message d'attente). Champ `inputmode="numeric"`, `autocomplete="off"`, style design system, thème clair/sombre selon `vfr.theme`/préférence système.

- [ ] **Step 1 : test** `test_front_app.py::test_login_v2_poste_vers_api_login` : le HTML du login référence `login.js` et `/api/login` apparaît dans `login.js` ; test node pour la fonction pure `messageDepuisReponse(statut: number, corps: object|null): string` (429 → contient « essais » ; 401 → « Code incorrect » ; réseau → « Serveur injoignable »).
- [ ] **Step 2 :** lancer → échoue. **Step 3 :** implémenter. **Step 4 :** tests ; vérification manuelle avec `VFR_PIN=1234` : mauvais code → message, bon code → coquille.
- [ ] **Step 5 : Commit** `feat(front): page de code d'accès`.

### Task 10 : Banc — sous-navigation et Mise en route

**Files :** Créer `front/js/pages/banc/index.js`, `front/js/pages/banc/miseenroute.js` ; test `front/tests/miseenroute.test.mjs`.

**Interfaces :** Consumes : `GET /robot/preparation?sim=<bool>` (étapes `{id, titre, etat, detail, action?}` + `pret`, voir `docs/07` et `services/preparation.py`), `POST /robot/connecter`, `/robot/armer`, `/robot/desarmer`, `/robot/initialiser`, `POST /robot/ping`, `POST /doseur/connecter`, `GET /doseur/ports`. Produces : `index.js` exporte `monter(...)` avec la sous-navigation (Mise en route, Calibration, Zone de travail, Hauteurs Z, Réseau et câblage, Accès ; sous-page par défaut `miseenroute`) ; `miseenroute.js` exporte `vueEtape(etape: object): {titre, detail, badge: {texte, classe}, action: {libelle, appel}|null}` (pure) et `monter`.

- [ ] **Step 1 : tests** : `vueEtape` pour un état `ok` → badge `b-ok` sans action obligatoire ; `a_faire` → `b-warn` avec bouton ; `erreur` → `b-err` ; une étape qui bouge le robot (armement, initialisation, ramener au départ) a `action.exigeConfirmation === true`.
- [ ] **Step 2 :** lancer → échoue. **Step 3 :** implémenter ; les boutons à `exigeConfirmation` restent désactivés tant que la case « Opérateur présent, zone dégagée, main sur l'arrêt d'urgence » n'est pas cochée ; case « Simulation » transmise à `connecter` ; le rafraîchissement suit le store d'état et relit `/robot/preparation` après chaque action. Reproduire le comportement de `static/demarrage.js` (ne pas le modifier).
- [ ] **Step 4 :** tests ; vérification manuelle en simulation : dérouler les 7 étapes jusqu'à « Tout est prêt », badges de la barre cohérents.
- [ ] **Step 5 : Commit** `feat(front): écran Banc, mise en route`.

### Task 11 : Banc — zone de travail et hauteurs Z

**Files :** Créer `front/js/pages/banc/zone.js`, `front/js/pages/banc/hauteurs.js` ; test `front/tests/hauteurs.test.mjs`.

**Interfaces :** Consumes : `GET/PUT /api/config` (clés `limites`, `z_depot_mm`, `z_deplacement_mm`), `GET /api/calibration`, `GET /api/robot/position`. Produces : `validerHauteurs(zDepot: number, zDeplacement: number): string|null` (message d'erreur ou `null` ; règle : `zDeplacement < zDepot`, message « Le Z de déplacement doit être plus petit que le Z de dépôt (Z+ fait descendre la pointe). ») ; `validerZone(l: {x_min,x_max,y_min,y_max}): string|null`.

- [ ] **Step 1 : tests** : `validerHauteurs(56.6, 46.6) === null` ; `(56.6, 66.6)` renvoie le message ; `(56.6, 56.6)` renvoie le message ; `validerZone` accepte `0–320 / 0–300`, refuse min ≥ max et valeurs non numériques.
- [ ] **Step 2 :** lancer → échoue. **Step 3 :** implémenter : carte « Zone de travail » (champs X/Y min-max, aperçu du plateau, bandeau « Plateau calibré · L × P mm » si calibration), carte « Hauteurs Z » (champs, bouton « Lire Z sur le robot » qui remplit Z de dépôt depuis `/api/robot/position`, profil *Plan unique* actif, *Selon l'objet* et *Variable* désactivés). Enregistrement par `PUT /api/config` ; erreurs 422 affichées telles quelles.
- [ ] **Step 4 :** tests ; vérification manuelle : saisir un Z de déplacement supérieur → erreur lisible, rien d'écrit dans `config.json`.
- [ ] **Step 5 : Commit** `feat(front): Banc, zone de travail et hauteurs Z`.

### Task 12 : Banc — calibration, réseau et accès

**Files :** Créer `front/js/pages/banc/{calibration,reseau,acces}.js` ; test `front/tests/calibration.test.mjs`.

**Interfaces :** Consumes : `GET/POST/DELETE /api/calibration` (corps `{coins: {arriere_gauche:[x,y], arriere_droit:[x,y], avant_gauche:[x,y]}}`), `GET /api/robot/position`, `POST /api/diagnostic/robot`, `POST /api/diagnostic/doseur`, `GET /api/etat` (`pin_actif`), `POST /api/logout`. Produces : `coinsComplets(coins: object): boolean` (les 3 coins présents et numériques) ; `resumeCalibration(c: object|null): string` (« Plateau calibré · 320,0 × 300,0 mm » ou « Aucune calibration enregistrée »).

- [ ] **Step 1 : tests** : `coinsComplets({})` faux ; avec 2 coins faux ; avec 3 vrai ; `resumeCalibration(null)` ; `resumeCalibration({largeur_mm: 320, profondeur_mm: 300})` contient `320,0 × 300,0`.
- [ ] **Step 2 :** lancer → échoue.
- [ ] **Step 3 :** implémenter. *Calibration* : relevé des trois coins via `/api/robot/position` (bouton par coin, valeurs affichées), « Appliquer » grisé tant que `coinsComplets` est faux, « Supprimer » avec confirmation ; le pilotage du robot pour atteindre les coins se fait en Manuel (lien vers `#/manuel`) tant que le Manuel du nouveau front n'existe pas : **conserver la page ancienne `static/calibration.html` accessible** par un lien « Assistant de calibration (ancienne page) » pour l'essai en « L ». *Réseau et câblage* : IP lue depuis `/api/config`, boutons « Tester le robot / le doseur / tout » (diagnostics, lecture seule), lien vers `docs/11-branchements.md` sous forme de texte (pas d'URL externe). *Accès* : état du PIN (`pin_actif`), bouton « Déconnecter cet appareil » (`POST /api/logout` puis `/app/public/login.html`). **Hors de ce plan :** liste des appareils connectés (nécessite un suivi des sessions côté serveur ; à planifier avec les finitions iPad).
- [ ] **Step 4 :** tests ; vérification manuelle complète en simulation des six sous-pages, en thème clair **et** sombre ; capture d'écran comparée à `docs/maquette/maquette.html` (écran Banc).
- [ ] **Step 5 : Commit** `feat(front): Banc, calibration, réseau et accès`.

### Task 13 : documentation et passage de relais

**Files :** Modifier `docs/superpowers/REPRISE.md`, `docs/06-webapp-api.md` (ajout de `GET /api/etat`, de `z_deplacement_mm`, de la route `/app/`).

- [ ] **Step 1 :** mettre à jour REPRISE.md (état : socle et Banc livrés, anciennes pages toujours en service, prochaine étape = plan 2 Manuel) et `docs/06`.
- [ ] **Step 2 :** `cd webapp && python -m pytest -q && node --test front/tests` → tout passe ; copier les sorties dans le message de fin.
- [ ] **Step 3 : Commit** `docs: nouveau front, socle et Banc livrés`.

---

## Suite (plans à écrire quand on y arrive)

Chacun sera rédigé au moment voulu, avec le code réel de l'étape précédente sous les yeux.
- **Plan 2 — Manuel** : JOG clavier + pavé à l'écran, doseur (S/T/+/−), éditeur de touches (réutilise `/ws/manuel`).
- **Plan 3 — Atelier, dessin** : modèle d'éléments, outils, modes Naviguer/Dessiner, événements « pointer », liste et propriétés.
- **Plan 4 — Exécution multi-éléments** (backend d'abord, **à étudier avec l'utilisateur au banc**) puis Lancer / Essai à blanc / Simulation.
- **Plan 5 — Recettes** · **Plan 6 — Mode démo** · **Plan 7 — Finitions iPad, liste des appareils connectés, bascule de `/` vers `/app/`**.
