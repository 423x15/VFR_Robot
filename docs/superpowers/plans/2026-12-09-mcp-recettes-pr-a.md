# Serveur MCP « recettes » — PR A (backend + MCP + recherche) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un serveur MCP local (stdio) qui crée, construit par étapes, vérifie et cherche des recettes de dosage, sans aucun chemin vers le robot ni le doseur.

**Architecture:** Un paquet `webapp/serveur_mcp/` de fonctions pures (formes, estimation de débit, vérification, index d'embeddings, outils) enveloppées par un mince serveur `FastMCP`. Il réutilise `services/recettes.py` (validation, écriture atomique, versions) et `services/config.py`. Les recettes restent la source de vérité ; l'index de vecteurs est dérivé et reconstructible.

**Tech Stack:** Python 3.12, pytest, SDK `mcp` (`mcp.server.fastmcp.FastMCP`, déjà installé en 1.12.4 sur le poste de dev), `fastembed` (embeddings locaux, à confirmer), JSON.

**Spec:** `docs/superpowers/specs/2026-12-09-mcp-recettes-design.md`. Les PR B (vue Live) et C (champs/vidéos dans l'interface) auront leurs propres plans.

## Global Constraints
- Tests lancés depuis `webapp/` (`python -m pytest -q`) ; les modules s'importent comme `services.recettes`, pas `webapp.services…`.
- **Le paquet `serveur_mcp` n'importe jamais** : `api`, `banc`, `janome*`, `services.robot`, `services.doseur`, `services.trajectoire`, `services.manuel`, `services.preparation`, `services.defaut`, `services.diagnostic`, ni `socket`, `serial`, `http`, `urllib`, `requests`, `httpx`.
- Le dossier du paquet ne s'appelle **pas** `mcp` (conflit avec le SDK) : `serveur_mcp`.
- Tout texte renvoyé à l'utilisateur ou à Claude (messages d'erreur, avertissements, descriptions d'outils) est en **anglais** ; noms de fonctions, commentaires et tests en français.
- Réutiliser `services/recettes.py` pour la validation et l'écriture ; ne pas la dupliquer.
- `requirements.txt` du banc **inchangé** ; dépendances MCP dans `requirements-mcp.txt` (à la racine de `webapp/`). La CI n'installe pas le SDK : tout test qui importe `mcp` ou `fastembed` utilise `pytest.importorskip`.
- Une estimation de débit est toujours étiquetée `"estimate": true`. Aucun chiffre tant que `debit_max_ml_min` n'est pas réglé.
- Un commit par tâche, message terminé par `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Aucun lancement du serveur contre un vrai robot n'est possible ni requis.

## Review Focus
- Fichier de recette illisible ou corrompu dans le dossier pendant la synchronisation de l'index : ignoré, jamais une exception (Task 6).
- Recette sans description (ou texte vide) : absente de l'index, jamais de division par zéro dans le cosinus ; recherche sur index vide renvoie une liste vide (Task 6).
- Fichier d'index corrompu, ou modèle d'embedding différent de celui enregistré : l'index est reconstruit, pas de crash (Task 6).
- URL de vidéo avec un schéma autre que `http`/`https` (`javascript:`, `file:`), vide, ou trop longue : refusée avec un message anglais (Task 1).
- Formes dégénérées demandées par Claude (ligne de longueur nulle, rayon ≤ 0, 0 période, rectangle sans surface) : refusées avec un message clair, jamais de NaN dans une recette (Task 3).

---

### Task 1: Garde-fou d'imports + champs de métadonnées de la recette

**Files:**
- Create: `webapp/serveur_mcp/__init__.py` (vide), `webapp/tests/test_mcp_imports.py`, `webapp/tests/test_recettes_meta.py`
- Modify: `webapp/services/recettes.py` (`_valider`, `resume`, nouvelle `mettre_a_jour`)

**Interfaces:**
- Produces: `recettes.CHAMPS_META = ("description", "application", "produit", "diametre_cordon_mm", "tags", "videos")` ; `recettes.mettre_a_jour(id_: str, transformation: Callable[[dict], dict], dossier: Path | None = None) -> dict` (sous `_VERROU` : lit, appelle `transformation` sur le corps éditable `{nom, materiau, reglages, elements, piece?, + champs meta présents}`, puis `enregistrer`) ; `resume()` ajoute les champs meta présents (`description`, `application`, `produit`, `diametre_cordon_mm`, `tags`, `videos`, valeurs par défaut `""`/`None`/`[]`).
- Règles de validation (messages en anglais, `ErreurRecette`) : `description` str ≤ 500 ; `application`, `produit` str ≤ 80 ; `diametre_cordon_mm` nombre fini entre 0.1 et 20 ou `None` ; `tags` liste ≤ 10 de str ≤ 30 ; `videos` liste ≤ 10 de `{url: str ≤ 500 commençant par http:// ou https://, visibilite: "publique"|"client", note: str ≤ 200 (facultatif)}`. Un champ absent du corps n'est pas écrit ; `enregistrer` conserve donc les champs meta de l'ancienne version.

- [ ] **Step 1: Test d'imports interdits** `test_mcp_imports.py::test_paquet_sans_import_materiel` : parcourt avec `ast` tous les `.py` de `webapp/serveur_mcp/` et échoue si un `import`/`from` correspond à un préfixe de la liste des Global Constraints. Ajoute `test_import_dynamique_sans_materiel` : lance `python -I -c` en sous-processus (cwd = `webapp/`, `sys.path` = `webapp`) qui importe `serveur_mcp` puis chaque sous-module présent et affirme qu'aucun nom de `sys.modules` ne commence par `api`, `banc`, `serial`, `socket` utilisateur (`services.robot`, `services.doseur`, `services.trajectoire`…). Les deux passent sur le paquet vide.
- [ ] **Step 2: Tests des métadonnées** dans `test_recettes_meta.py` : `creer` avec un corps valide + `description="Bead around a square"`, `videos=[{"url":"https://youtu.be/x","visibilite":"publique"}]` puis `lire` retrouve les champs ; refus (`ErreurRecette`) pour `url="javascript:alert(1)"`, `url="file:///etc/passwd"`, `url=""`, `url` de 501 caractères, `visibilite="prive"`, `diametre_cordon_mm=0` et `25`, `description` de 501 caractères, 11 tags ; `enregistrer` d'un corps **sans** champs meta conserve ceux de l'ancienne version ; `resume` d'une ancienne recette sans meta renvoie `tags == []`, `videos == []`, `description == ""`. `mettre_a_jour` : la transformation ajoute un élément, `version` passe de 1 à 2, `teste_reel` retombe à `False` ; une transformation qui renvoie un corps invalide lève `ErreurRecette` et le fichier est inchangé.
- [ ] **Step 3: Run** `cd webapp && python -m pytest tests/test_recettes_meta.py -q` ; Expected: FAIL (champs inconnus ignorés, `mettre_a_jour` absente).
- [ ] **Step 4: Implémenter** dans `services/recettes.py` : la validation des champs meta dans `_valider` (ne renvoie que les clés présentes dans le corps), `CHAMPS_META`, `mettre_a_jour`, et l'extension de `resume` (clés ajoutées, ne rien retirer : `api/recettes.py` et le front les consomment).
- [ ] **Step 5: Run** `cd webapp && python -m pytest -q` ; Expected: tout passe (aucune régression des tests de recettes existants, dont `test_api_relief.py`).
- [ ] **Step 6: Commit** `feat(recettes): champs de métadonnées (description, produit, vidéos…) et mettre_a_jour`.

### Task 2: Paramètres de débit du doseur dans la config

**Files:**
- Modify: `webapp/services/config.py` (`_DEFAUTS`), éventuellement `webapp/api/config.py` ; Test: `webapp/tests/test_config.py`

**Interfaces:**
- Produces: `read_config()["doseur"] == {"debit_max_ml_min": None, "debit_min_ml_min": None}` par défaut ; fusion profonde déjà gérée par `_fusionner`.

- [ ] **Step 1: Test** dans `test_config.py` : `read_config(tmp_path/"absent.json")["doseur"]` vaut le défaut ci-dessus ; un fichier `{"doseur":{"debit_max_ml_min":0.35}}` donne `debit_max_ml_min == 0.35` et `debit_min_ml_min is None`.
- [ ] **Step 2: Run** `cd webapp && python -m pytest tests/test_config.py -q` ; Expected: FAIL (clé `doseur` absente).
- [ ] **Step 3: Implémenter** la clé `"doseur"` dans `_DEFAUTS` avec un commentaire (débit à 10 V ; `None` = jamais réglé). Vérifier dans `api/config.py` que `PUT /api/config` ne rejette ni n'efface la clé ; si une liste blanche existe, y ajouter `doseur` avec validation (nombres finis > 0 ou `None`) et un test dans `test_config.py`. Le champ dans l'interface Bench est hors de cette PR : en attendant, il se règle dans `config.json`.
- [ ] **Step 4: Run** `cd webapp && python -m pytest -q` ; Expected: PASS.
- [ ] **Step 5: Commit** `feat(config): paramètres debit_max_ml_min / debit_min_ml_min du doseur`.

### Task 3: Générateurs de formes et d'éléments

**Files:**
- Create: `webapp/serveur_mcp/formes.py`, `webapp/serveur_mcp/erreurs.py`, `webapp/tests/test_mcp_formes.py`

**Interfaces:**
- Produces (`erreurs.py`) : `class ErreurMCP(Exception)` (message anglais, affiché tel quel à Claude).
- Produces (`formes.py`, tous les points en mm, repère plateau `[u, v]`) :
  `chemin_ligne(p0, p1) -> list[list[float]]` ; `chemin_rectangle(coin, largeur_mm, profondeur_mm) -> list` (fermé : 5 points, premier = dernier) ; `chemin_cercle(centre, rayon_mm) -> list` ; `chemin_spirale(centre, rayon_mm, tours) -> list` ; `chemin_sinusoide(p0, p1, amplitude_mm, periodes) -> list` ;
  `profil(type_, **kw) -> dict` pour `constant(debit_v)`, `rampe(debut_v, fin_v)`, `sinus(min_v, max_v, periode_mm)`, `perso(noeuds)` (même schéma que `profils.js` : `{"type":"sinus","min_v":…,"max_v":…,"periode_mm":…}` ; valeurs bornées 0–10, `periode_mm` 1–1000) ;
  `construire_element(forme: str, params: dict, id_: str, profil_: dict | None = None, vitesse_mm_s: float | None = None, hauteur_mm: float | None = None) -> dict` avec `forme` ∈ `ligne, rectangle, cercle, spirale, sinusoide, polyligne, point` ; renvoie un élément de l'Atelier (`{id, type:"cordon", forme, params, chemin, profil, vitesse_mm_s, hauteur_mm}` ou `{id, type:"point", x, y, duree_s, debit_v}`) ; `params` par forme : `ligne{debut,fin}`, `rectangle{coin,largeur_mm,profondeur_mm}`, `cercle{centre,rayon_mm}`, `spirale{centre,rayon_mm,tours}`, `sinusoide{debut,fin,amplitude_mm,periodes}`, `polyligne{points}`, `point{x,y,duree_s,debit_v}`.
- Consumes: la géométrie et l'échantillonnage de `webapp/front/js/pages/atelier/formes.js` et la forme des éléments de `modele.js` (`creerElementCordon`) : à **reproduire**, y compris les noms de `params` stockés (`centre`, `rayon`, `tours`, `amplitude`, `periodes`) pour que l'Atelier puisse recalculer le chemin (`recalculerChemin`). Convertir `rayon_mm`→`rayon` et `amplitude_mm`→`amplitude` dans `params` stockés.

- [ ] **Step 1: Tests** `test_mcp_formes.py` : (a) valeurs de référence : exécuter une fois `node` sur `formes.js` pour `cheminCercle([50,50], 10)`, `cheminSpirale`, `cheminSinusoide` et coller les premiers/derniers points dans le test (parité JS/Python, tolérance 1e-6) ; (b) `chemin_rectangle([10,10], 40, 20)` → 5 points, premier == dernier, longueur 120 ; (c) chaque élément produit passe `recettes._valider_element` ; (d) un rectangle construit avec `profil("sinus", min_v=2, max_v=4, periode_mm=10)` garde exactement ce profil ; (e) **dégénérés** : `ErreurMCP` pour ligne de longueur nulle, `rayon_mm <= 0`, `tours <= 0`, `periodes <= 0`, rectangle avec largeur ou profondeur ≤ 0, polyligne de moins de 2 points, coordonnée `NaN`/`inf`, tension hors 0–10, forme inconnue ; aucun chemin renvoyé ne contient de non-fini.
- [ ] **Step 2: Run** `cd webapp && python -m pytest tests/test_mcp_formes.py -q` ; Expected: FAIL (module absent).
- [ ] **Step 3: Implémenter** `formes.py` et `erreurs.py` d'après les signatures ci-dessus (échantillonnage identique à `formes.js`). Identifiants d'éléments : reprendre le format utilisé par `atelier.js`/`memoire.js` pour les ids ; `construire_element` reçoit l'id, il ne le génère pas.
- [ ] **Step 4: Run** `cd webapp && python -m pytest tests/test_mcp_formes.py tests/test_mcp_imports.py -q` ; Expected: PASS.
- [ ] **Step 5: Commit** `feat(mcp): générateurs de formes et d'éléments (parité avec formes.js)`.

### Task 4: Estimation du débit

**Files:**
- Create: `webapp/serveur_mcp/debit.py`, `webapp/tests/test_mcp_debit.py`

**Interfaces:**
- Produces: `debit_requis_ul_s(diametre_mm: float, vitesse_mm_s: float) -> float` (= π·(d/2)²·v, en µl/s) ; `estimer_tension(diametre_mm: float, vitesse_mm_s: float, doseur: dict) -> dict` avec `doseur = cfg["doseur"]`, renvoie `{"estimate": True, "debit_requis_ul_s", "debit_max_ul_s", "tension_v" (non bornée), "faisable": bool, "vitesse_max_mm_s", "avertissements": list[str]}` ; lève `ErreurMCP("Set the maximum flow first (config: doseur.debit_max_ml_min).")` si `debit_max_ml_min` est `None`.
- Relations : `debit_max_ul_s = debit_max_ml_min × 1000 / 60` ; `tension_v = 10 × requis / max` ; `faisable = tension_v ≤ 10` ; `vitesse_max_mm_s = debit_max_ul_s / (π·(d/2)²)` ; si `debit_min_ml_min` est réglé et le débit requis est sous ce minimum → avertissement « below the minimum regulated flow ».

- [ ] **Step 1: Tests** : `debit_requis_ul_s(2, 10) ≈ 31.4159` ; avec `{"debit_max_ml_min": 0.35, "debit_min_ml_min": 0.0044}` : `estimer_tension(2, 10, …)` → `faisable False`, `tension_v ≈ 53.85`, `vitesse_max_mm_s ≈ 1.857`, `debit_max_ul_s ≈ 5.8333` ; `estimer_tension(0.5, 5, …)` → `tension_v ≈ 1.683`, `faisable True` ; un débit requis de 0,05 µl/s déclenche l'avertissement du minimum ; `debit_max_ml_min=None` → `ErreurMCP` ; `diametre_mm <= 0` ou `vitesse_mm_s <= 0` → `ErreurMCP`.
- [ ] **Step 2: Run** `cd webapp && python -m pytest tests/test_mcp_debit.py -q` ; Expected: FAIL.
- [ ] **Step 3: Implémenter** `debit.py`.
- [ ] **Step 4: Run** même commande ; Expected: PASS.
- [ ] **Step 5: Commit** `feat(mcp): estimation approximative de la tension de débit (garde-fou)`.

### Task 5: Vérification d'une recette

**Files:**
- Create: `webapp/serveur_mcp/verification.py`, `webapp/tests/test_mcp_verification.py`

**Interfaces:**
- Consumes: `recettes.resume`/`_duree` via `recettes.resume(recette)["duree_s"]` ; `debit.estimer_tension` ; `cfg = config.read_config()`.
- Produces: `verifier(recette: dict, cfg: dict) -> dict` → `{"ok": bool, "erreurs": list[str], "avertissements": list[str], "duree_s": float}`. `ok` = pas d'erreur. Erreurs : point ou sommet hors du plateau (`cfg["calibration"]["largeur_mm"]` × `["profondeur_mm"]`, repère 0..largeur, 0..profondeur) avec message `element N: …` ; tension d'un profil (constant, rampe, sinus, perso ; `peinture` ignoré) ou `debit_v` d'un point hors 0–10 V ; vitesse de cordon hors 1–`VITESSE_MAX_MM_S` (constante locale `100.0`) ; durée de point hors 0,05–60 s. Avertissements : plateau non calibré (positions non vérifiées) ; recette sans élément ; si `recette["diametre_cordon_mm"]` est défini et `cfg["doseur"]["debit_max_ml_min"]` réglé, reprendre `faisable`/avertissements de `estimer_tension` pour chaque cordon (vitesse = celle de l'élément ou `reglages.vitesse_mm_s`) avec la mention « estimate ».

- [ ] **Step 1: Tests** : recette valide dans un plateau 300×320 → `ok True` ; point à `x=400` → erreur contenant `element 1` ; profil sinus `max_v=12` → erreur ; vitesse 150 → erreur ; sans `calibration` → avertissement, pas d'erreur de position ; diamètre 2 mm, vitesse 10, `debit_max_ml_min=0.35` → avertissement « above the maximum flow » ; test de dérive : `verification.VITESSE_MAX_MM_S == services.robot.VITESSE_MAX_MM_S` (le test, lui, peut importer `services.robot`).
- [ ] **Step 2: Run** `cd webapp && python -m pytest tests/test_mcp_verification.py -q` ; Expected: FAIL.
- [ ] **Step 3: Implémenter** `verification.py`. L'évaluation min/max d'un profil se fait sur les paramètres (constant : `debit_v` ; rampe : `debut_v`/`fin_v` ; sinus : `min_v`/`max_v` ; perso : valeurs des nœuds).
- [ ] **Step 4: Run** même commande puis `python -m pytest tests/test_mcp_imports.py -q` ; Expected: PASS.
- [ ] **Step 5: Commit** `feat(mcp): vérification d'une recette (plateau, tensions, vitesse, garde-fou de débit)`.

### Task 6: Index d'embeddings et recherche

**Files:**
- Create: `webapp/serveur_mcp/index.py`, `webapp/tests/test_mcp_index.py`

**Interfaces:**
- Produces: `class Embedder(Protocol)` avec `nom: str` et `embarquer(self, textes: list[str]) -> list[list[float]]` ; `texte_a_embarquer(recette: dict) -> str` (concatène `description`, `application`, `produit`, `tags` ; **jamais** `nom`, `materiau` ni `videos`) ; `empreinte(texte: str) -> str` (sha256 hex) ; `cosinus(a: list[float], b: list[float]) -> float` (0.0 si une norme est nulle) ; `SEUIL_DEFAUT = 0.5` (provisoire, à calibrer sur le vrai modèle, voir Task 9) ; `class Index` : `__init__(self, dossier_recettes: Path, fichier: Path, embedder: Embedder)`, `synchroniser(self) -> None`, `chercher(self, demande: str, n: int = 3, seuil: float = SEUIL_DEFAUT) -> list[dict]` → `[{"id": str, "score": float}, …]` triés par score décroissant, seulement ceux ≥ seuil ; `embedder_fastembed(nom_modele: str = MODELE_DEFAUT) -> Embedder` (import paresseux de `fastembed`, `ErreurMCP` en anglais si le paquet manque).
- Fichier d'index : `{"modele": str, "recettes": {id: {"empreinte": str, "vecteur": [float]}}}`, écrit de façon atomique (`tempfile` + `os.replace`).

- [ ] **Step 1: Tests** avec un faux embedder déterministe (`nom="faux"`, vecteur = comptage de quelques mots-clés) : `texte_a_embarquer` ne contient pas le `nom` ni l'URL d'une vidéo ; `synchroniser` n'appelle l'embedder que pour les recettes dont l'empreinte a changé (compteur d'appels) et retire du fichier celles supprimées ; `chercher("epoxy bead on a square")` classe la recette proche avant l'autre ; seuil : une demande sans mot commun renvoie `[]` ; `n=2` limite à 2 ; **corrompu** : un fichier `.json` illisible dans le dossier est ignoré ; **vide** : recette sans description exclue de l'index, `chercher` sur dossier sans recette renvoie `[]`, `cosinus([0,0],[1,0]) == 0.0` ; **index corrompu ou autre modèle** : fichier d'index contenant `{{`, ou `modele` différent de `embedder.nom` → reconstruit entièrement, sans exception ; modifier la description d'une recette puis `chercher` la retrouve avec la nouvelle description (resynchronisation paresseuse). Test « vrai modèle » : `pytest.importorskip("fastembed")`, ignoré si le modèle n'est pas téléchargé (marqueur `skipif`), vérifie que « tyre potting » est plus proche de « potting on a tire » que de « bead around a square ».
- [ ] **Step 2: Run** `cd webapp && python -m pytest tests/test_mcp_index.py -q` ; Expected: FAIL.
- [ ] **Step 3: Implémenter** `index.py`. `chercher` appelle `synchroniser()` puis embarque la demande. Lecture des recettes : `recettes.lister`-like par `glob("*.json")` avec `try/except` par fichier (ne pas utiliser `lister`, qui ne renvoie pas la description complète ; utiliser `recettes.lire(id, dossier)`). `MODELE_DEFAUT` : candidat multilingue léger, **à confirmer** avec `TextEmbedding.list_supported_models()` (disponibilité, taille, fonctionnement hors ligne après le premier téléchargement) ; noter le choix dans le docstring.
- [ ] **Step 4: Run** même commande plus `tests/test_mcp_imports.py` ; Expected: PASS (le test « vrai modèle » peut être ignoré).
- [ ] **Step 5: Commit** `feat(mcp): index d'embeddings local et recherche par cosinus`.

### Task 7: Outils (logique pure)

**Files:**
- Create: `webapp/serveur_mcp/outils.py`, `webapp/tests/test_mcp_outils.py`

**Interfaces:**
- Consumes: `recettes.*` (Task 1), `formes.construire_element`/`profil` (Task 3), `debit.estimer_tension` (Task 4), `verification.verifier` (Task 5), `index.Index` (Task 6).
- Produces: `@dataclass class Contexte: dossier: Path; lire_config: Callable[[], dict]; index: Index` ; toutes les fonctions suivantes prennent `ctx: Contexte` en premier argument et renvoient un `dict` sérialisable JSON ; elles lèvent `ErreurMCP` (message anglais) en cas d'erreur de validation (conversion de `ErreurRecette` / `RecetteIntrouvable`) :
  `lister_recettes(ctx) -> {"recettes": [...]}` (id, nom, application, produit, statut, nb_videos, modifie) ;
  `lire_recette(ctx, id_) -> dict` (recette complète) ;
  `creer_recette(ctx, nom, materiau="", reglages=None, description="", application="", produit="", diametre_cordon_mm=None, tags=None) -> {"id", "version"}` (recette vide : `elements=[]` ; `reglages` par défaut tirés de `lire_config()` : `vitesse_mm_s` = `vitesse_avance_mm_s`, `debit_v` = `materiau.tension_debit_V`, `duree_point_s` = 0.5, `hauteur_mm` = `hauteur_depot_mm`, `hauteur_deplacement_mm`) ;
  `modifier_recette(ctx, id_, champs: dict) -> {"id","version"}` (clés autorisées : `nom, materiau, reglages, description, application, produit, diametre_cordon_mm, tags` ; toute autre clé → `ErreurMCP`, en particulier `teste_reel`, `version`, `elements`, `videos`) ;
  `ajouter_element(ctx, id_, forme, params, profil=None, vitesse_mm_s=None, hauteur_mm=None) -> {"id","version","element_id","nb_elements"}` ;
  `modifier_element(ctx, id_, element_id, champs: dict) -> …` (remplace `profil`, `vitesse_mm_s`, `hauteur_mm`, ou `params` + régénère le chemin) ;
  `ajouter_video(ctx, id_, url, visibilite, note="") -> {"id","version"}` ;
  `verifier_recette(ctx, id_) -> dict` ; `estimer_tension(ctx, diametre_mm, vitesse_mm_s) -> dict` ;
  `chercher_recettes_proches(ctx, demande: str, n: int = 3) -> {"resultats": [{id, nom, score, application, produit, diametre_cordon_mm, statut, "videos_a_envoyer": [urls publiques], "videos_privees": nombre}], "message": str}` (message anglais : « No similar recipe found. » si rien ; les URL `client` ne sont **jamais** renvoyées, seulement leur nombre, avec la mention « do not send ») ;
  `decrire_format_recette() -> dict` (schéma des éléments, formes disponibles et leurs `params`, profils, bornes, repère plateau u/v, rappel d'anonymiser `description` et de ne pas mettre de nom de client dans `nom`/`description`).

- [ ] **Step 1: Tests** (dossier temporaire, faux embedder, config injectée) : création puis ajout d'un rectangle à profil sinus → `lire_recette` contient l'élément, la version augmente à chaque appel ; une recette créée par les outils est relue par `recettes.lire` ; `modifier_recette` avec `{"teste_reel": True}` ou `{"elements": []}` → `ErreurMCP` ; `ajouter_element` sur id inconnu → `ErreurMCP("Recipe not found.")` ; `ajouter_video` avec `visibilite="client"` puis `chercher_recettes_proches` : l'URL privée n'apparaît nulle part dans le résultat sérialisé (`json.dumps`) et `videos_privees == 1` ; une vidéo publique figure dans `videos_a_envoyer` ; recherche sans résultat → `message` « No similar recipe found. » ; `estimer_tension` sans `debit_max_ml_min` → `ErreurMCP` ; `decrire_format_recette()` liste les 7 formes.
- [ ] **Step 2: Run** `cd webapp && python -m pytest tests/test_mcp_outils.py -q` ; Expected: FAIL.
- [ ] **Step 3: Implémenter** `outils.py` ; chaque modification passe par `recettes.mettre_a_jour` (écriture atomique, version +1). Les ids d'éléments sont générés ici (même format que `formes.construire_element` attend) et uniques dans la recette.
- [ ] **Step 4: Run** `cd webapp && python -m pytest tests/test_mcp_outils.py tests/test_mcp_imports.py -q` ; Expected: PASS.
- [ ] **Step 5: Commit** `feat(mcp): outils de création, vérification et recherche de recettes`.

### Task 8: Serveur MCP (enveloppe FastMCP)

**Files:**
- Create: `webapp/serveur_mcp/serveur.py`, `webapp/serveur_mcp/__main__.py`, `webapp/requirements-mcp.txt`, `webapp/tests/test_mcp_serveur.py`

**Interfaces:**
- Consumes: `outils.*`, `index.Index`/`embedder_fastembed`, `config.read_config`, `recettes.DOSSIER`.
- Produces: `construire_serveur(ctx: Contexte) -> FastMCP` (enregistre une fonction par outil de la Task 7, descriptions en anglais ; la description de `creer_recette` et `chercher_recettes_proches` rappelle d'anonymiser) ; `contexte_par_defaut() -> Contexte` (dossier `recettes.DOSSIER`, index `webapp/data/index-recettes/vecteurs.json`, embedder fastembed **créé à la première recherche**, pas au démarrage) ; `python -m serveur_mcp` lance le serveur en stdio. `requirements-mcp.txt` : `mcp>=1.12`, `fastembed` (version épinglée à l'implémentation).
- Une `ErreurMCP` levée par un outil est renvoyée à Claude comme erreur d'outil avec son message, pas comme trace.

- [ ] **Step 1: Tests** (`pytest.importorskip("mcp")`) : `construire_serveur(ctx)` expose exactement l'ensemble de noms d'outils attendu (`lister_recettes, lire_recette, creer_recette, modifier_recette, ajouter_element, modifier_element, ajouter_video, verifier_recette, estimer_tension, chercher_recettes_proches, decrire_format_recette`) ; aucun nom d'outil ne contient `run`, `start`, `arm`, `connect`, `move`, `stop`, `execute`, `robot`, `doseur`, `delete`, `supprimer` ; appeler un outil par le serveur (via l'API interne `call_tool` de FastMCP) sur une recette temporaire renvoie le même résultat que la fonction pure ; une `ErreurMCP` devient une erreur d'outil lisible. `test_mcp_imports.py` couvre déjà le paquet complet y compris `serveur.py`.
- [ ] **Step 2: Run** `cd webapp && python -m pytest tests/test_mcp_serveur.py -q` ; Expected: FAIL.
- [ ] **Step 3: Implémenter** `serveur.py`, `__main__.py` (stdio, aucune écriture sur stdout hors protocole : journaux sur stderr).
- [ ] **Step 4: Run** `cd webapp && python -m pytest -q` ; Expected: PASS pour toute la suite (les tests MCP optionnels ignorés si le SDK manque).
- [ ] **Step 5: Vérification à la main** (sans robot) : `cd webapp && python -m serveur_mcp` puis, depuis le client de test `mcp` ou `npx @modelcontextprotocol/inspector`, lister les outils, créer une recette, ajouter un cercle à débit sinus, la relire. Noter le résultat dans la PR.
- [ ] **Step 6: Commit** `feat(mcp): serveur stdio FastMCP et requirements-mcp.txt`.

### Task 9: Calibration du seuil, documentation et installation

**Files:**
- Create: `docs/14-serveur-mcp.md`
- Modify: `docs/README.md` (ligne d'index), `webapp/serveur_mcp/index.py` (valeur de `SEUIL_DEFAUT`)

- [ ] **Step 1: Calibrer le seuil** avec le vrai modèle : installer `fastembed` (poste de dev), embarquer une dizaine de descriptions en anglais et en français (potting, cordon sur carré, texte, etc.), relever les scores de paires proches et éloignées, fixer `SEUIL_DEFAUT` entre les deux et noter les valeurs observées dans le commentaire de la constante. Si le modèle choisi n'est pas disponible ou trop lourd, le dire dans la PR et garder le faux embedder comme seul test.
- [ ] **Step 2: Documenter** `docs/14-serveur-mcp.md` : rôle, ce que le MCP ne peut pas faire (robot/doseur), installation (`pip install -r webapp/requirements-mcp.txt`), configuration Claude Desktop (`command`, `args: ["-m","serveur_mcp"]`, `cwd` = `webapp/`) et `claude mcp add` pour Claude Code, règle d'anonymisation, le paramètre `doseur.debit_max_ml_min` (et que l'estimation est approximative), où est l'index (`webapp/data/index-recettes/`, reconstructible, non versionné), exemples de demandes. Ajouter la ligne dans `docs/README.md`.
- [ ] **Step 3: Run** `cd webapp && python -m pytest -q` ; Expected: PASS.
- [ ] **Step 4: Commit** `docs(mcp): installation, règles et calibration du seuil`.

### Task 10: Revue et PR

- [ ] **Step 1:** Relire le diff à la recherche de texte visible en français dans les chaînes entre guillemets (messages d'erreur, descriptions d'outils) ; corriger avec les tests.
- [ ] **Step 2:** Revue du diff par un sous-agent indépendant (le changement touche plusieurs fichiers et la règle « pas d'accès matériel »), puis **une seule passe** de corrections.
- [ ] **Step 3:** Essai par Alexis en simulation : brancher le MCP dans Claude Desktop ou Claude Code, demander « cordon de 2 mm autour d'un carré » puis « écris-moi un cercle à débit sinusoïdal », ouvrir la recette dans la page Recettes et lancer en simulation.
- [ ] **Step 4:** Ouvrir la PR (`master`), en précisant **ce qui est vérifié** (tests, import-garde-fou, essais en simulation) et **ce qui ne l'est pas** (qualité de la recherche avec de vraies recettes, linéarité du débit, aucun essai au robot réel) ; merge seulement après CI verte **et** accord d'Alexis ; puis nettoyage de la branche.
