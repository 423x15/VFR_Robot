# Simulation de l'aiguille en 3D : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Régler la forme de l'aiguille, contrôler les collisions avec cette forme et animer en 3D tout le trajet sur la pièce avant de le faire en vrai.

**Architecture:** La forme de l'aiguille vit côté serveur (`services/aiguille.py`, `config.json`). La géométrie existante (`trajectoire_relief`) la consomme ; un nouveau
module pur (`services/trajet.py`) décrit le trajet complet à partir des mêmes fonctions. Le front ne calcule aucune collision : il dessine le profil et anime le trajet reçu.

**Tech Stack:** FastAPI, Pydantic, pytest ; modules ES natifs, `node --test`, Three.js déjà copié (`front/js/vendor`). Aucune dépendance ajoutée.

**Spec:** [`../specs/2026-12-04-simulation-aiguille-design.md`](../specs/2026-12-04-simulation-aiguille-design.md)

## Global Constraints

- Tout texte visible par l'utilisateur en **anglais** ; commentaires, docstrings, docs et messages de commit en français.
- Z+ fait descendre la pointe.
- Clés et défauts de la forme : `diametre_mm` 1, `longueur_mm` 10, `cone_bas_mm` 10, `cone_haut_mm` 10, `cone_longueur_mm` 0, `corps_mm` 10.
- Bornes : diamètres 0,1 à 150 mm ; longueurs 0 à 150 mm ; `cone_haut_mm >= cone_bas_mm`.
- Jeu radial 0,5 mm autour du cône et du corps ; tranches de cône ≤ 1 mm ; pente maximale 60° inchangée.
- Aiguille jamais enregistrée : aucun lancement sur pièce, même à blanc ; l'aperçu reste disponible, marqué `Default needle: set yours in Bench`.
- Go home : aucun changement de code.
- Ne jamais modifier le vrai `webapp/config.json` pendant les tests (config temporaire ou monkeypatch).
- Suites à garder vertes : `cd webapp && python3 -m pytest -q` ; `cd webapp && node --test "front/tests/*.test.mjs"` ; `cd banc-dosage && python3 -m pytest -q`.

## Review Focus

- `config.json` retouché à la main avec une aiguille incomplète ou absurde : traitée comme non enregistrée (lancement refusé), jamais d'erreur 500 (tâche 1).
- Réenregistrer la **même** aiguille : le réglage de hauteur et l'essai à blanc sont conservés (tâche 2).
- Projet restauré du navigateur avec une hauteur confirmée mais sans empreinte d'aiguille : la hauteur apparaît « à régler », pas un échec au lancement (tâche 5).
- Aiguille changée dans le Banc puis retour dans l'Atelier : l'aperçu et les refus sont recalculés, pas repris du cache (tâche 5).
- Pièce posée sans aucun élément, ou dernier élément supprimé pendant la lecture : pas d'erreur, commandes désactivées (tâche 6).

---

### Tâche 1 : forme de l'aiguille et collisions par partie

**Files:**
- Create: `webapp/services/aiguille.py`, `webapp/tests/test_aiguille.py`
- Modify: `webapp/services/trajectoire_relief.py`, `webapp/services/config.py` (`"aiguille": None`), `webapp/api/piece.py` (appel de `profil`), `webapp/tests/test_trajectoire_relief.py` (« needle body » → « dispenser body »)

**Interfaces (Produces):**
- `Aiguille` : dataclass gelée, les six clés ci-dessus ; `rayon_pointe: float` ; `paliers() -> list[tuple[float, float, str]]` = (hauteur de départ au-dessus de la pointe, rayon avec jeu, raison).
- `DEFAUT: Aiguille`, `JEU_MM = 0.5`, `CONE = "the needle cone would hit the part"`, `CORPS = "the dispenser body would hit the part"`.
- `valider(d: dict) -> Aiguille` (lève `ValueError`, message anglais) ; `depuis_config(cfg: dict) -> tuple[Aiguille, bool]` (bool = enregistrée et valide, sinon `DEFAUT, False`) ; `empreinte(a: Aiguille) -> str` (JSON canonique haché, 16 hexa ; `1` et `1.0` identiques).
- `profil(points, relief, aiguille) -> tuple[list[float], list[dict], list[str | None]]` : hauteurs, premier refus de chaque raison (`{u, v, h, raison}`), raison en chaque point.
- `geometrie(element: dict, relief, aiguille) -> tuple[list[tuple[float, float]], list[float], list[dict], list[str | None]]` : points (densifiés pour un cordon) puis la sortie de `profil` ; `preparer` l'utilise et lit l'aiguille par `depuis_config(cfg)`.

- [ ] **Étape 1 : tests qui échouent** (`test_aiguille.py`, pièces de `pieces_test.py` ; ajouter au besoin `paroi(distance, hauteur)` : dalle plate avec un muret dont la face proche est à `distance` mm d'un tracé)

```python
def test_defaut_et_paliers():
    assert depuis_config({}) == (DEFAUT, False)
    assert DEFAUT.rayon_pointe == 0.5 and DEFAUT.paliers() == [(10.0, 5.5, CORPS)]

def test_cone_decoupe_prudemment():
    a = valider({**asdict(DEFAUT), "cone_bas_mm": 4, "cone_haut_mm": 8, "cone_longueur_mm": 2})
    assert a.paliers() == [(10.0, 3.5, CONE), (11.0, 4.5, CONE), (12.0, 5.5, CORPS)]

@pytest.mark.parametrize("modif", [{"diametre_mm": 0}, {"corps_mm": 151}, {"longueur_mm": -1}, {"cone_haut_mm": 2, "cone_bas_mm": 3}, {"corps_mm": "large"}])
def test_cotes_refusees(modif): ...        # pytest.raises(ValueError)

@pytest.mark.parametrize("brut", [{"diametre_mm": 1}, "abc", {**asdict(DEFAUT), "corps_mm": -3}])
def test_config_retouchee_vaut_non_enregistree(brut):
    assert depuis_config({"aiguille": brut}) == (DEFAUT, False)

# corps de 30 mm (rayon contrôlé 15,5) à partir de 10 mm ; muret de 20 mm de haut
@pytest.mark.parametrize("distance, refuse", [(15.0, True), (16.0, False)])
def test_paroi_sous_un_corps_large(distance, refuse): ...   # la raison est CORPS ; raisons[i] non nulle le long du muret

def test_diametre_de_pointe_change_la_hauteur_de_dosage(): ...  # plan incliné 30° : h(diamètre 4) - h(diamètre 1) ≈ 1.5*tan(30°) ± 0.1
def test_partie_plus_haute_que_la_piece_non_calculee(): ...     # relief espion : aucun appel avec rayon > pointe si hauteur_max <= 10
```

- [ ] **Étape 2 :** `python3 -m pytest -q tests/test_aiguille.py` → échec (module absent).
- [ ] **Étape 3 :** implémenter. Tranche de cône `k` : départ = `longueur_mm + k*pas`, rayon = rayon du **haut** de la tranche + jeu. Corps : départ = `longueur_mm + cone_longueur_mm`. Dans `profil`, un palier est ignoré au point `i` si `relief.hauteur_max - h[i] <= départ` ; refus si `relief.hauteur(u, v, rayon) - h[i] > départ + 1e-6`. Le rayon de pointe contrôlé reste `rayon_pointe + PAS_MM / 8`.
- [ ] **Étape 4 :** suite `webapp` complète verte.
- [ ] **Étape 5 :** `git commit -m "feat(aiguille): forme réglable et collisions par partie"`

### Tâche 2 : enregistrement, empreinte et refus au lancement

**Files:**
- Modify: `webapp/api/config.py`, `webapp/api/trajectoire.py` (`PieceProjet`, `_preparer_sur_piece`, `_signature`)
- Create: `webapp/api/aiguille.py` ; Modify: `webapp/main.py` (routeur)
- Test: `webapp/tests/test_api_aiguille.py` ; Modify: `webapp/tests/test_api_relief.py` (aiguille enregistrée dans la config de test, `piece.aiguille` dans `projet()`)

**Interfaces:**
- Consumes: tâche 1.
- Produces: `PUT /api/config {aiguille: {six clés}}` (422 hors bornes, rien écrit) ; `GET /api/aiguille -> {aiguille: {...}, enregistree: bool, empreinte: str}` ; `PieceProjet.aiguille: str | None = None` ; `api.trajectoire.oublier_essai() -> None`.

- [ ] **Étape 1 : tests qui échouent**

```python
def test_enregistrer_une_autre_aiguille_efface_hauteur_et_essai(...)   # z_plateau_aiguille -> None, _essai_reussi -> None
def test_reenregistrer_la_meme_conserve_tout(...)                      # {"diametre_mm": 1} puis {"diametre_mm": 1.0} : inchangé
def test_cotes_hors_bornes_422_sans_ecriture(...)
def test_lancement_refuse_sans_aiguille_enregistree(...)   # sans_dosage=True aussi : 422, detail == "Set your needle first (Bench › Needle).", robot.j vide
def test_lancement_refuse_si_empreinte_differente(...)     # 422, detail == "The needle changed since the part height was set: set the height again.", robot.j vide
def test_lancement_sans_piece_inchange(...)                # aucune aiguille : 200
```

- [ ] **Étape 2 :** les lancer → échec.
- [ ] **Étape 3 :** implémenter. Dans `put_config` : comparer les empreintes ancienne et nouvelle ; si différentes, `z_plateau_aiguille = None` et `oublier_essai()`. Ajouter `"aiguille"` aux clés `banc` de `_signature`.
- [ ] **Étape 4 :** suite `webapp` verte.
- [ ] **Étape 5 :** `git commit -m "feat(aiguille): enregistrement et lancement lié à l'aiguille du réglage"`

### Tâche 3 : trajet complet dans l'aperçu

**Files:**
- Create: `webapp/services/trajet.py`, `webapp/tests/test_trajet.py`
- Modify: `webapp/api/piece.py` (`ApercuBody`, `apercu`)

**Interfaces:**
- Consumes: `geometrie`, `depuis_config`.
- Produces: `construire(elements: list[dict], relief, marge: float, aiguille, v_approche: float) -> list[dict]`, chaque tronçon `{"type": "travel"|"descend"|"dose"|"dwell"|"lift", "element": int (dès 1), "points": [[u, v, h], ...], "raisons": [str | None, ...], "duree_s": float}`.
- `ApercuBody.trajet: {marge: float (1 à 50), elements: [{type: "cordon", points, vitesse_mm_s (>0, ≤100)} | {type: "point", x, y, duree_s (0.1 à 60)}]} | None` ; la réponse ajoute `trajet: list`.

Ordre par élément, calqué sur `executer_projet` : `travel` à `hauteur_max + marge` depuis la fin du précédent (absent pour le premier) · `descend` vertical · `dose` (cordon) ou `dwell` (point, deux points identiques) · `lift` vertical. Durées : longueur 3D / `v_approche` ; dosage : longueur / `vitesse_mm_s` ; `dwell` : `duree_s`.

- [ ] **Étape 1 : tests qui échouent**

```python
def test_ordre_et_hauteurs(...)            # 1 cordon + 1 point : [descend, dose, lift, travel, descend, dwell, lift] ; travel à h = hauteur_max + 5
def test_trajet_egal_aux_mouvements_du_robot(...)
    # preparer + executer_projet avec FauxRobot (CFG_CAL), valeurs converties en repère plateau et en h = z0 + hauteur_max - z :
    # les deplacer_a donnent dans l'ordre les fins de travel (et descend / lift des points), les points et Z de executer_chemin
    # sont ceux des tronçons dose (descend = leur premier point) ; tolérance 1e-6 ; retour final vers 0/0/0 exclu
def test_refus_marques_sur_le_trajet(...)  # paroi + corps large : raisons non nulles dans le tronçon dose, trajet tout de même complet
def test_sans_element(...)                 # construire([], ...) == [] ; l'API répond 200, trajet == []
def test_apercu_sans_z0_ni_aiguille(...)   # l'API rend le trajet avec la forme par défaut
def test_duree_raisonnable_corps_large(...)  # pièce générée, 1 m de dessin, corps 40 mm : < 2 s
```

- [ ] **Étape 2 :** échec. **Étape 3 :** implémenter (la limite de 40 000 mm existante couvre aussi `trajet`). **Étape 4 :** vert. Si le test de durée échoue, le signaler à Alexis avant d'assouplir un contrôle.
- [ ] **Étape 5 :** `git commit -m "feat(aiguille): trajet complet dans l'aperçu"`

### Tâche 4 : Bench › Needle

**Files:**
- Create: `webapp/front/js/pages/atelier/aiguille3d.js`, `webapp/front/js/pages/banc/aiguille.js`, `webapp/front/tests/aiguille.test.mjs`
- Modify: `webapp/front/js/router.js` (`"aiguille"` après `"hauteurs"`), `webapp/front/js/pages/banc/index.js` (libellé `Needle`), CSS du Banc sous `webapp/front/public/css/`

**Interfaces:**
- Produces: `profilAiguille(a, hauteurCorps = 40) -> [[rayon, z], ...]` (z = 0 à la pointe, vers le haut ; pour dessin 2D et `LatheGeometry`) ; `validerAiguille(a) -> string | null`.

Champs : `Needle diameter`, `Needle length`, `Cone bottom diameter`, `Cone top diameter`, `Cone length`, `Dispenser body diameter` (mm) ; aperçu SVG de profil mis à jour à la frappe ; aide : `Widen the body to include a bracket or cables.` ; à l'enregistrement : `Needle saved. If it changed, set the part height again.` ; non enregistrée : `Default needle: set yours in Bench`.

- [ ] **Étape 1 : tests qui échouent** : `profilAiguille` du défaut = `[[0,0],[0.5,0],[0.5,10],[5,10],[5,10],[5,50]]` ; `validerAiguille` refuse `NaN`, 0, 151 et cône haut < bas avec un message anglais ; `router.test.mjs` : `#/banc/aiguille` reconnue.
- [ ] **Étape 2 :** échec. **Étape 3 :** implémenter (lecture `GET /api/aiguille`, écriture `PUT /api/config`). **Étape 4 :** vert.
- [ ] **Étape 5 :** vérifier dans le navigateur sur une copie isolée de `webapp` + `banc-dosage` (scratchpad, `VFR_PIN=none`, port 8010) : saisir, enregistrer, recharger.
- [ ] **Étape 6 :** `git commit -m "feat(aiguille): réglage de la forme dans le Banc"`

### Tâche 5 : projet et réglage de hauteur liés à l'aiguille

**Files:**
- Modify: `webapp/front/js/pages/atelier/projet.js`, `execution.js` (`pieceEnvoyee`), `reglage-hauteur.js`, `relief-plateau.js` (`creerSuiviPiece`), `webapp/front/js/pages/atelier.js`
- Test: `webapp/front/tests/atelier-piece.test.mjs`, `atelier-execution.test.mjs`

**Interfaces:**
- Consumes: `GET /api/aiguille`, `apercu` avec `trajet`.
- Produces: `projet.confirmerHauteur(z0, aiguille = null)` (pose `piece.aiguille`) ; `projet.verifierAiguille(empreinte)` (hauteur non confirmée si `piece.z0 !== null && piece.aiguille !== empreinte` ; hors historique) ; `suivi.trajet() -> list` ; `suivi.aiguille() -> {aiguille, enregistree, empreinte} | null` ; fonction pure `corpsApercu(etatProjet, chemins, empreinte) -> object` dans `relief-plateau.js` (corps envoyé à `apercu`, dont la clé de cache dépend en entier, avec l'empreinte).

- [ ] **Étape 1 : tests qui échouent** : la requête d'exécution contient `piece.aiguille` ; changer d'empreinte remet `z0` à `null` ; même empreinte : `z0` gardé ; pièce restaurée avec `z0` sans `aiguille` : `z0 === null` ; la clé de cache de l'aperçu change avec l'empreinte ; le corps d'aperçu reprend les points de `construireRequete(etat, {sansDosage: true}).elements`.
- [ ] **Étape 2 :** échec. **Étape 3 :** implémenter. L'Atelier lit `/api/aiguille` au montage et avec sa relecture périodique de la config. Dans « Set height », sans aiguille enregistrée : enregistrement bloqué, message `Set your needle first (Bench › Needle).` **Étape 4 :** vert.
- [ ] **Étape 5 :** `git commit -m "feat(aiguille): hauteur confirmée liée à l'aiguille"`

### Tâche 6 : animation dans la vue 3D

**Files:**
- Modify: `webapp/front/js/pages/atelier/aiguille3d.js`, `vue-piece.js`, `vue-traces.js`, CSS de l'Atelier
- Test: `webapp/front/tests/aiguille.test.mjs`

**Interfaces:**
- Consumes: `suivi.trajet()`, `suivi.aiguille()`, `profilAiguille`, `plateauVers3d`.
- Produces: `dureeTotale(trajet) -> s` ; `positionA(trajet, t) -> {u, v, h, type, element, raison} | null` (temps réparti selon la longueur 3D ; `t` borné) ; `instantDuRefus(trajet, refus) -> s` ; `vuePiece.aiguille(profil, position3d | null, rouge: bool)`, `vuePiece.deplacements(chemins3d)`.

Commandes sous la vue : `Play` / `Pause`, `×1` `×4` `×16`, curseur, `Travel` / `Dosing` + numéro d'élément, la mention `Default needle: set yours in Bench` si non enregistrée, liste des refus (un appui place l'aiguille). Dosage en trait plein, déplacements à vide d'une autre couleur. Aiguille rouge quand `raison` non nulle. Mention fixe : `Preview of the planned path. It assumes the part sits at the shown position.` Boucle `requestAnimationFrame` seulement pendant la lecture ; arrêtée au démontage et quand le trajet change.

- [ ] **Étape 1 : tests qui échouent** : `positionA` au début, au milieu d'un tronçon, à la fin, au-delà ; `positionA([], 0) === null`, `dureeTotale([]) === 0` ; `instantDuRefus` renvoie un instant dont `positionA` porte la même raison ; tronçon de durée nulle ignoré sans division par zéro.
- [ ] **Étape 2 :** échec. **Étape 3 :** implémenter. **Étape 4 :** vert.
- [ ] **Étape 5 : navigateur** (copie isolée, calibration de test) : pièce inclinée puis paroi ; lecture complète ; refus rouge et partie nommée ; supprimer tous les éléments pendant la lecture ; changer l'aiguille puis revenir ; aucune erreur console ; capture d'écran. Chronométrer l'aperçu avec une pièce réelle d'Alexis si disponible (jamais commitée).
- [ ] **Étape 6 :** `git commit -m "feat(aiguille): animation du trajet en 3D"`

### Tâche 7 : documentation et conformité

**Files:** `docs/05-trace-cordon.md`, `docs/06-webapp-api.md`, `docs/10-points-ouverts.md`, `docs/superpowers/BANC-A-TESTER.md`, `docs/superpowers/REPRISE.md`, `README.md` (nombres de tests), Create `docs/superpowers/conformite/simulation-aiguille.md`

- [ ] **Étape 1 :** documenter routes, clé `aiguille`, limites de la spec. Ajouter à `BANC-A-TESTER` : mesurer l'aiguille réelle et la saisir ; comparer l'animation à un essai à blanc ; **à vide, sans pièce : après STOP, le robot en pause accepte-t-il une montée en Z (M2) avant R3 ?**
- [ ] **Étape 2 :** lancer les trois suites ; reporter les résultats réels dans le tableau de conformité ; relire le diff à la recherche de texte français visible.
- [ ] **Étape 3 :** `git commit -m "docs: simulation de l'aiguille"`
