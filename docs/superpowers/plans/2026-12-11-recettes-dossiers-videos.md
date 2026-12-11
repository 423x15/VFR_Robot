# Recettes : Open seul, vidéos, dossiers — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sur la page Recettes, remplacer Open / Simulate / Run par un seul bouton Open, rendre les liens vidéo visibles et éditables, et ranger les recettes dans des dossiers.

**Architecture:** un champ texte `dossier` sur chaque recette (les dossiers sont déduits des recettes) ; une route `PATCH /api/recettes/{id}/meta` qui écrit `dossier` et `videos` sans toucher à `version`, au statut « testé » ni à la date du fichier ; logique pure dans `recettes/modele.js` (testée avec node), DOM dans deux petits modules neufs (`videos.js`, `menu.js`) appelés par `recettes.js`. `dossier` reste hors de `CHAMPS_META` : le MCP ne le voit pas.

**Tech Stack:** FastAPI + pytest (Python 3.10+), JS natif en modules ES + `node --test`. Aucune dépendance nouvelle.

**Spec:** `docs/superpowers/specs/2026-12-11-recettes-dossiers-videos-design.md`

## Global Constraints

- Tout texte visible est en **anglais** (labels, `title`, `aria-label`, messages d'erreur API et front). Code, commentaires, tests et commits peuvent être en français, une langue par fichier.
- `dossier` : texte de 1 à 40 caractères après `strip`, sans caractère de contrôle ; vide ou `null` = « Unsorted » (champ retiré).
- `videos` : règles existantes (`_valider_video`, 10 au plus, `visibilite` `publique` | `client`, URL `http(s)://`, 500 caractères au plus, note 200 au plus). Visibilité par défaut dans l'interface : `client` (« Customer-only »).
- Le PATCH ne change **ni `version`, ni `teste_reel`/`teste_version`, ni la date de modification du fichier** (`os.utime`, comme `marquer_teste`).
- `dossier` n'est jamais renvoyé par le MCP (`lire_recette`, `lister_recettes`, `chercher_recettes_proches`) et ne peut pas y être écrit.
- Pas de sous-dossiers, pas de dossiers vides, pas de renommage de dossier (non-buts de la v1).
- Un seul chemin d'exécution : la page Recettes ne lance jamais rien, Open charge dans l'Atelier (intention `null`).
- Tests : `cd webapp && python3 -m pytest -q` et `node --test "front/tests/*.test.mjs"`.

## Review Focus

- Deux noms de dossier qui ne diffèrent que par la casse ou les espaces (« Phones », « phones ») : une seule puce, la première graphie rencontrée.
- PATCH sur une recette inexistante → 404 ; corps sans `dossier` ni `videos` → 422 ; corps non objet → 422.
- Un run en cours pendant un PATCH : `marquer_teste(id, version)` doit encore réussir après le PATCH (version inchangée).
- Un lien vidéo de forme douteuse (fichier ancien ou importé, `javascript:`) ne devient jamais un `href` cliquable ; liens avec `rel="noopener noreferrer"`.
- Ajout d'une 11ᵉ vidéo : refusé avec un message clair, la liste existante intacte.
- Duplicate d'une recette dont le nom est déjà au maximum de longueur : le nom « (copy) » est tronqué, pas refusé.
- Dossier sélectionné dont la dernière recette est supprimée ou déplacée : retour automatique sur « All » (pas d'écran vide sans explication).

---

### Task 1: Service et route PATCH meta

**Files:**
- Modify: `webapp/services/recettes.py` (`resume`, nouvelles `_valider_dossier`, `modifier_meta`)
- Modify: `webapp/api/recettes.py` (route PATCH)
- Test: `webapp/tests/test_recettes_meta.py` (service), `webapp/tests/test_recettes.py` (API, fixture `client` existante)

**Interfaces:**
- Produces: `recettes.modifier_meta(id_: str, corps: dict, dossier: Path | None = None) -> dict` (renvoie la recette complète) ; `recettes._valider_dossier(v) -> str` (`""` = retirer) ; `resume()` ajoute la clé `"dossier": str` (`""` si absent). Route `PATCH /api/recettes/{id_}/meta`, corps `{dossier?: str|null, videos?: list}`, réponse = la recette.

- [ ] **Step 1: Write the failing tests** dans `test_recettes_meta.py` (service) :
  - `test_modifier_meta_ne_change_ni_version_ni_statut_ni_date` : créer, `marquer_teste(id, 1)`, relever `st_mtime_ns`, `modifier_meta(id, {"dossier": "Phones", "videos": [...]})` ; assert `version == 1`, `teste_reel is True`, `teste_version == 1`, `resume(...)["statut"] == "teste_reel"`, `dossier == "Phones"`, mtime identique.
  - `test_modifier_meta_dossier_normalise` : `"  Phones "` → `"Phones"` ; `""` et `None` → clé `dossier` absente de la recette relue.
  - `test_modifier_meta_refuse` (paramétré) : `{}`, `{"dossier": "x" * 41}`, `{"dossier": "a\nb"}`, `{"dossier": 3}`, `{"videos": [{"url": "file:///x", "visibilite": "client"}]}`, 11 vidéos → `ErreurRecette`, fichier inchangé.
  - `test_modifier_meta_seul_videos_garde_dossier` (et inversement) : un champ absent du corps n'est pas touché.
  - `test_marquer_teste_apres_modifier_meta_reussit` : `modifier_meta` puis `marquer_teste(id, 1)` → `True`.
  - `test_put_conserve_dossier` : `modifier_meta` puis `enregistrer(id, corps())` → `dossier` toujours là.
  - `test_resume_donne_dossier` : `resume` et `lister` contiennent `dossier` (`""` quand absent).
  Dans `test_recettes.py` : `test_api_patch_meta` (200, corps = recette, `GET` liste montre `dossier`/`videos` ; 404 sur id inconnu ; 422 sur `{}`).

- [ ] **Step 2: Run tests to verify they fail**
  Run: `cd webapp && python3 -m pytest -q tests/test_recettes_meta.py tests/test_recettes.py`
  Expected: FAIL (`modifier_meta` absente, route 405).

- [ ] **Step 3: Implement** `_valider_dossier`, `modifier_meta`, `resume` et la route. `modifier_meta` : sous `_VERROU`, charge, valide uniquement les clés présentes (`videos` via `_valider_video` et la règle des 10 de `_valider_meta` — réutiliser `_valider_meta({"videos": ...})`, ne pas dupliquer), exige au moins l'une des deux clés, écrit avec `_ecrire` puis rétablit atime/mtime avec `os.utime` (copier le motif de `marquer_teste`). Ne touche pas `modifie`. La route traduit `ErreurRecette` via `_erreur` ; corps non dict → 422.

- [ ] **Step 4: Run tests to verify they pass**
  Run: `cd webapp && python3 -m pytest -q`
  Expected: tout vert.

- [ ] **Step 5: Commit**
```bash
git add webapp/services/recettes.py webapp/api/recettes.py webapp/tests/test_recettes_meta.py webapp/tests/test_recettes.py
git commit -m "feat(recettes): dossier et PATCH meta sans nouvelle version"
```

### Task 2: Le MCP ne voit jamais `dossier`

**Files:**
- Modify: `webapp/serveur_mcp/outils.py` (`lire_recette`)
- Test: `webapp/tests/test_mcp_outils.py` (ou `test_mcp_index.py` pour la recherche)

**Interfaces:**
- Consumes: `recettes.modifier_meta` (Task 1).
- Produces: aucune nouvelle API ; garantie « aucune sortie MCP ne contient la clé `dossier` ».

- [ ] **Step 1: Write the failing tests** (fixtures du fichier) : après `recettes.modifier_meta(id, {"dossier": "Secret client"}, ctx.dossier)` :
  - `test_lire_recette_sans_dossier` : `"dossier" not in lire_recette(ctx, id)` et `"Secret client"` absent de `json.dumps` de la sortie.
  - `test_lister_et_chercher_sans_dossier` : même vérification sur `lister_recettes` et `chercher_recettes_proches`.
  - `test_modifier_recette_conserve_dossier` : `modifier_recette(ctx, id, description="x")` puis `recettes.lire(...)["dossier"] == "Secret client"`.

- [ ] **Step 2: Run to verify** — `cd webapp && python3 -m pytest -q tests/test_mcp_outils.py tests/test_mcp_index.py` ; Expected: `test_lire_recette_sans_dossier` FAIL, les autres déjà PASS (garde-fous).

- [ ] **Step 3: Implement** : `lire_recette` retire `dossier` de la copie renvoyée (`r.pop("dossier", None)`), à côté du masquage des URL `client`.

- [ ] **Step 4: Run** — `cd webapp && python3 -m pytest -q` ; Expected: tout vert.

- [ ] **Step 5: Commit** — `git commit -m "feat(mcp): le dossier d'une recette reste privé"` (fichiers touchés ajoutés avec `git add`).

### Task 3: Logique pure du front (`modele.js`)

**Files:**
- Modify: `webapp/front/js/pages/recettes/modele.js`
- Test: `webapp/front/tests/recettes-modele.test.mjs`

**Interfaces:**
- Produces (exports de `modele.js`) :
  - `filtrer(resumes, { texte, categorie, dossier })` — `dossier`: `"tous"` (défaut) | `"__aucun__"` (Unsorted) | un nom (comparaison sans casse ni espaces de bord).
  - `dossiersDe(resumes) -> { nom: string, n: number }[]` — une entrée par nom normalisé (première graphie), triées sans casse ; exclut les recettes sans dossier.
  - `nomDossier(saisie: string, existants: string[]) -> string` — `strip`, renvoie la graphie existante si même nom sans casse, sinon la saisie ; `""` si vide ; lève `Error("Folder name: 40 characters at most.")` au-delà de 40.
  - `ajouterVideo(videos, { url, visibilite = "client", note = "" }) -> list` — retourne une nouvelle liste ; lève `Error` avec un message anglais : URL non `http(s)://`, plus de 500 caractères, 10 vidéos déjà là.
  - `urlSure(url) -> string | null` — renvoie l'URL si `^https?://\S+$`, sinon `null` (utilisé pour poser un `href`).
  - `copieDe(r, nomMax = 80) -> { nom, materiau, reglages, elements, piece, image_fond }` — corps de `POST` pour Duplicate, nom `"<nom> (copy)"` tronqué à `nomMax` (la copie garde la fin « (copy) »).

- [ ] **Step 1: Write the failing tests** (un `test` par ligne ci-dessous, assertions exactes) :
  - `dossiersDe` : `[{dossier:"Phones"},{dossier:"phones "},{dossier:"Trade show"},{}]` → `[{nom:"Phones",n:2},{nom:"Trade show",n:1}]`.
  - `filtrer` avec `dossier:"phones"` garde les deux ; `"__aucun__"` garde la recette sans dossier ; combiné avec `texte` et `categorie`.
  - `nomDossier("  phones ", ["Phones"]) === "Phones"` ; `nomDossier("   ", []) === ""` ; 41 caractères → lève.
  - `ajouterVideo([], {url:"https://youtu.be/x"})` → `[{url, visibilite:"client", note:""}]` ; `ajouterVideo(dix, …)` lève ; `javascript:alert(1)` lève ; ne modifie pas l'entrée.
  - `urlSure("javascript:alert(1)") === null`, `urlSure("https://a.io/v") === "https://a.io/v"`.
  - `copieDe` : nom `"X (copy)"` ; nom de 80 caractères → résultat de 80 caractères finissant par `" (copy)"` ; ne contient pas `dossier`, `videos`, `id`.

- [ ] **Step 2: Run** — `cd webapp && node --test front/tests/recettes-modele.test.mjs` ; Expected: FAIL (exports absents).

- [ ] **Step 3: Implement** les six fonctions dans `modele.js` (pures, sans DOM) ; `filtrer` garde son comportement actuel quand `dossier` est absent.

- [ ] **Step 4: Run** — `cd webapp && node --test "front/tests/*.test.mjs"` ; Expected: tout vert.

- [ ] **Step 5: Commit** — `git commit -m "feat(recettes): logique pure des dossiers, vidéos et copie"`.

### Task 4: Page Recettes — Open seul, ▶ vidéos, menu ⋯, dossiers

**Files:**
- Create: `webapp/front/js/pages/recettes/videos.js` — `export function panneauVideos(r, { appeler, apres }) -> HTMLElement` (panneau : liens, note, badge de visibilité, ajout, suppression ; appelle `PATCH …/meta` avec la liste complète ; `apres()` recharge la page).
- Create: `webapp/front/js/pages/recettes/menu.js` — `export function menuCarte(r, actions) -> HTMLElement` (bouton ⋯ + liste : Export, Delete, Move to…, Duplicate, Add a video link ; se ferme au clic extérieur et sur Échap).
- Modify: `webapp/front/js/pages/recettes.js` (`carte`, `monter`, rangée de puces), `webapp/front/public/css/recettes.css`.
- Test: logique déjà couverte par Task 3 ; vérification par le navigateur ci-dessous.

**Interfaces:**
- Consumes: `filtrer`, `dossiersDe`, `nomDossier`, `ajouterVideo`, `urlSure`, `copieDe` (Task 3) ; `PATCH /api/recettes/{id}/meta`, `POST /api/recettes`, `DELETE`, `GET …/export` (Task 1 et existants).
- Produces: aucune API ; comportement décrit dans le design.

- [ ] **Step 1: Carte** : retirer les boutons Simulate et Run ; garder `Open` (intention `null`, confirmation « Replace? » inchangée via `deuxTemps` et `dessinAPerdre`). Remplacer les liens Export / Delete par le menu ⋯ (`menuCarte`) ; Delete reste à deux temps (« Confirm deletion »). Ajouter, dans la ligne du statut, une puce `▶ n` (`aria-label="Videos"`) seulement si `r.videos.length`, qui ouvre `panneauVideos`. Cibles tactiles ≥ 44 px (iPad).
- [ ] **Step 2: Panneau vidéo** (`videos.js`) : chaque lien est `<a target="_blank" rel="noopener noreferrer">` avec `href` posé uniquement si `urlSure(url)` ; texte via `textContent` ; badge « Public » / « Customer-only » ; formulaire (URL, note, visibilité, défaut Customer-only) ; erreurs de `ajouterVideo` et du serveur affichées dans le panneau ; suppression d'un lien sans confirmation (réversible : on peut le recoller).
- [ ] **Step 3: Dossiers** : rangée de puces sous la barre (`All n`, une puce par `dossiersDe`, `Unsorted n` si au moins une recette sans dossier), état `dossier` dans `monter`, combiné avec recherche et Beads/Potting ; après chaque rechargement, si le dossier choisi n'existe plus → `"tous"`. Menu « Move to… » : dossiers existants, « Unsorted », « New folder… » (champ de saisie, `nomDossier`) → `PATCH {dossier}`.
- [ ] **Step 4: Duplicate** : `POST /api/recettes` avec `copieDe(r)` (après `GET /api/recettes/{id}` pour avoir le corps complet), puis `PATCH` avec le `dossier` et les `videos` d'origine ; message « Recipe “…” duplicated » dans `info` ; la copie apparaît dans le même dossier.
- [ ] **Step 5: CSS** (`recettes.css`) : puces de dossier, menu ⋯, panneau vidéo, puce ▶ ; thème sombre et clair existants, aucun nouveau style inline.
- [ ] **Step 6: Vérifier dans le navigateur** (mode simulation) : lancer le serveur de la webapp en simulation avec le dossier de recettes de démonstration, ouvrir `/app/` › Recipes, puis contrôler : un seul bouton Open par carte ; ajout d'un lien (puce ▶ apparaît, lien cliquable) ; Move to › New folder (puce créée, filtre fonctionnel, retour sur All quand le dossier se vide) ; Duplicate ; Delete à deux temps ; aucune erreur dans la console ; capture d'écran jointe au compte rendu. Contrôler aussi que « Tested on the real robot » reste affiché après un déplacement ou un ajout de vidéo.
- [ ] **Step 7: Relire le diff** à la recherche de texte visible en français (accents, « le/la/pas/avec »), puis `cd webapp && node --test "front/tests/*.test.mjs" && python3 -m pytest -q` ; Expected: tout vert.
- [ ] **Step 8: Commit** — `git commit -m "feat(recettes): Open seul, vidéos, menu et dossiers"`.

### Task 5: Documentation, essai d'Alexis, revue, PR

**Files:**
- Modify: `docs/06-webapp-api.md` (PATCH meta, champ `dossier`), `docs/14-serveur-mcp.md` (dossier non exposé), `docs/12-journal-du-projet.md`, `docs/superpowers/REPRISE.md`, `CLAUDE.md` racine (ligne Progress), `webapp/CLAUDE.md` si une règle nouvelle y a sa place.

- [ ] **Step 1:** mettre à jour les documents ci-dessus (une courte entrée chacun, dates du 2026-12-11).
- [ ] **Step 2:** laisser le serveur de simulation tourner pour qu'Alexis essaie la page (règle « serveur avant PR ») ; attendre son retour, corriger si besoin.
- [ ] **Step 3: Revue du diff par un sous-agent** (plusieurs fichiers, données et MCP touchés), **un seul passage** de corrections.
- [ ] **Step 4:** pousser, ouvrir la PR (ce qui est vérifié : pytest, node, navigateur en simulation ; ce qui ne l'est pas : rien d'essayé sur le robot, aucun chemin d'exécution touché), attendre la CI verte, puis **le oui d'Alexis avant de fusionner**.
- [ ] **Step 5:** après fusion : supprimer la branche (GitHub et locale), mettre `master` à jour.
