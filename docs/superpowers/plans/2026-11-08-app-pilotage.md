# App pilotage robot + doseur — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remplacer le canvas basique existant par une application web complète (4 pages) permettant de piloter le robot Janome + doseur preeflow depuis un iPad.

**Architecture:** FastAPI backend avec nouveaux routers `/api/*`, vanilla HTML/JS multi-pages, canvas commun avec zoom/pan Pointer Events. L'exécution d'un cordon tourne en background (asyncio BackgroundTasks) et pousse les événements au frontend via SSE (StreamingResponse natif). Le doseur reste sûr via flash glissant (option B : relay.flash_on 5 s renouvelé toutes les 4 s).

**Tech Stack:** Python 3.10+, FastAPI, vanilla JS (Pointer Events API), Canvas 2D API, SSE via StreamingResponse Starlette natif. Aucune nouvelle dépendance pip.

**Spec:** `docs/superpowers/specs/2026-11-08-pilotage-robot-doseur-design.md`

## Global Constraints

- iPad Safari iOS uniquement côté client — Pointer Events API, pas MouseEvent seul
- Vanilla HTML/JS, aucun framework JS, aucun build step
- Pas de base de données — `webapp/config.json` sur disque
- Zone de travail physique : 400 × 400 mm, origine (0,0) = coin haut-gauche
- Python 3.10+, zéro nouvelle dépendance pip (FastAPI + uvicorn + pyserial déjà installés)
- Flash glissant option B : `relay.flash_on(CH_DOSAGE, 5.0)` toutes les 4 s pendant l'exécution
- Règles sécurité CLAUDE.md : doseur jamais ouvert si PC plante, arrêt urgence toujours accessible
- Routes nouvelles : prefix `/api/` (séparé des `/doseur/` et `/robot/` existants)
- Un seul cordon à la fois : toute `POST /api/trajectoire` pendant une exécution → HTTP 409

## Review Focus

1. **iPad pinch-to-zoom** : zoom via deux doigts sur Safari iOS — `pointerdown` multi-touch doit calculer la distance inter-doigts et mettre à jour la matrice de transform sans déclencher un trait de dessin. Testé en Task 7 (vérification manuelle iPad).
2. **Verrou cordon unique** : deux `POST /api/trajectoire` simultanés → le second retourne 409 immédiatement. Testé en Task 4.
3. **SSE drop en milieu de cordon** : si le client se déconnecte de `/api/events`, le robot continue et termine proprement. Testé en Task 4.
4. **Coordonnées hors limites** : un point dessiné au-delà du canvas (après zoom extrême) → `x_mm` et `y_mm` clampés à [0, 400]. Testé en Task 3 (`test_clamp_points`).
5. **Arrêt urgence pendant exécution** : `POST /api/stop` stoppe la boucle M1 et coupe le doseur sans laisser le thread background bloqué. Testé en Task 4.

---

## Fichiers créés / modifiés

```
webapp/
  config.json                    ← CRÉER  (valeurs par défaut)
  main.py                        ← MODIFIER (ajouter routers api)
  api/
    config.py                    ← CRÉER  (GET/PUT /api/config)
    trajectoire.py               ← CRÉER  (POST /api/trajectoire, /stop, GET /events, /statut)
  services/
    config.py                    ← CRÉER  (lire/écrire config.json)
    robot.py                     ← RÉÉCRIRE (wrapper JanomeEthernet, remplace stub)
    trajectoire.py               ← CRÉER  (Douglas-Peucker, générateurs, exécution)
  tests/
    __init__.py                  ← CRÉER  (vide)
    test_config.py               ← CRÉER
    test_trajectoire.py          ← CRÉER
    test_service_robot.py        ← CRÉER
  static/
    index.html                   ← RÉÉCRIRE (accueil 3 boutons)
    setup.html                   ← CRÉER
    demo.html                    ← CRÉER
    test.html                    ← CRÉER
    style.css                    ← CRÉER  (commun aux 4 pages)
    canvas.js                    ← CRÉER  (classe CanvasVFR : zoom, pan, dessin, SSE feedback)
    app.js                       ← RÉÉCRIRE (logique page démo, importe CanvasVFR)
    setup.js                     ← CRÉER
    test.js                      ← CRÉER  (générateurs formes + logique page test)
```

---

## Task 1 : Service config + API

**Files:**
- Create: `webapp/services/config.py`
- Create: `webapp/config.json`
- Create: `webapp/api/config.py`
- Create: `webapp/tests/__init__.py` (vide)
- Create: `webapp/tests/test_config.py`

**Interfaces:**
- Produces:
  - `read_config(path: Path | None = None) -> dict`
  - `write_config(data: dict, path: Path | None = None) -> None`
  - `GET /api/config` → 200 JSON complet
  - `PUT /api/config` → 200 `{"ok": true}`

- [ ] **Étape 1 : Créer `webapp/config.json` avec les valeurs par défaut**

```json
{
  "z_depot_mm": 5.0,
  "vitesse_avance_mm_s": 50.0,
  "limites": {"x_min": 0, "x_max": 400, "y_min": 0, "y_max": 400},
  "simplification_tolerance_mm": 0.5,
  "materiau": {
    "nom": "materiau test",
    "viscosite_mPas": 1000,
    "densite_g_cm3": 1.2,
    "tension_debit_V": 5.0,
    "duree_retrait_s": 0.07,
    "pause_avant_retrait_s": 0.07
  }
}
```

- [ ] **Étape 2 : Écrire les tests**

```python
# webapp/tests/test_config.py
def test_read_config_renvoie_valeurs_par_defaut(tmp_path):
    from services.config import read_config
    cfg = read_config(tmp_path / "config.json")
    assert cfg["z_depot_mm"] == 5.0
    assert "materiau" in cfg

def test_write_read_config(tmp_path):
    from services.config import read_config, write_config
    path = tmp_path / "config.json"
    write_config({"z_depot_mm": 12.0}, path)
    assert read_config(path)["z_depot_mm"] == 12.0
```

- [ ] **Étape 3 : Vérifier que les tests échouent**

```bash
cd webapp && python -m pytest tests/test_config.py -v
```
Attendu : FAIL `ModuleNotFoundError`

- [ ] **Étape 4 : Implémenter `webapp/services/config.py`**

`read_config(path)` : si `path` absent → utiliser `Path(__file__).parent.parent / "config.json"`. Lire JSON, fusionner les valeurs par défaut pour les clés manquantes.
`write_config(data, path)` : même défaut de chemin, écrire JSON indenté 2 espaces.

- [ ] **Étape 5 : Implémenter `webapp/api/config.py`**

`GET /api/config` → retourne `read_config()`.
`PUT /api/config` → body Pydantic avec tous les champs optionnels (`z_depot_mm: float | None`, etc.), fusionne avec config existante, appelle `write_config()`.

- [ ] **Étape 6 : Lancer les tests**

```bash
cd webapp && python -m pytest tests/test_config.py -v
```
Attendu : PASS

- [ ] **Étape 7 : Vérifier l'API manuellement**

```bash
curl http://localhost:8000/api/config
curl -X PUT http://localhost:8000/api/config \
  -H "Content-Type: application/json" -d '{"z_depot_mm": 7.0}'
curl http://localhost:8000/api/config   # doit retourner z_depot_mm=7.0
```

- [ ] **Étape 8 : Commit**

```bash
git add webapp/config.json webapp/services/config.py webapp/api/config.py webapp/tests/
git commit -m "feat(webapp): service config + API GET/PUT /api/config"
```

---

## Task 2 : Service robot (wrapper JanomeEthernet)

**Files:**
- Rewrite: `webapp/services/robot.py`
- Create: `webapp/tests/test_service_robot.py`

**Interfaces:**
- Consumes: `banc.janome_ethernet.JanomeEthernet`, `banc.simulation.FauxJanomeEthernet`
- Produces:
  - `ServiceRobot(ip: str | None = None, sim: bool = False)`
  - `ServiceRobot.executer_chemin(points: list[tuple[float,float]], z_mm: float, vitesse_mm_s: float, callback: Callable[[int,float,float], None], stop_event: threading.Event) -> None`
  - `ServiceRobot.arret_urgence() -> None`
  - `ServiceRobot.statut() -> dict`
  - `ServiceRobot.close() -> None`

- [ ] **Étape 1 : Écrire les tests**

```python
# webapp/tests/test_service_robot.py
import threading
from services.robot import ServiceRobot

def test_executer_chemin_sim_appelle_callback():
    robot = ServiceRobot(sim=True)
    appels = []
    robot.executer_chemin(
        [(10.0, 20.0), (30.0, 40.0)],
        z_mm=5.0, vitesse_mm_s=50.0,
        callback=lambda i, x, y: appels.append((i, x, y)),
        stop_event=threading.Event()
    )
    assert len(appels) == 2
    assert appels[0] == (0, 10.0, 20.0)

def test_arret_urgence_ne_leve_pas():
    robot = ServiceRobot(sim=True)
    robot.arret_urgence()

def test_stop_event_coupe_execution():
    robot = ServiceRobot(sim=True)
    stop = threading.Event()
    appels = []
    def cb(i, x, y):
        appels.append(i)
        if i == 0:
            stop.set()
    robot.executer_chemin(
        [(0,0),(10,0),(20,0),(30,0)],
        z_mm=5.0, vitesse_mm_s=50.0,
        callback=cb, stop_event=stop
    )
    assert len(appels) == 1
```

- [ ] **Étape 2 : Vérifier que les tests échouent**

```bash
cd webapp && python -m pytest tests/test_service_robot.py -v
```

- [ ] **Étape 3 : Réécrire `webapp/services/robot.py`**

`__init__` : si `sim=True`, instancier `JanomeEthernet(sock=FauxJanomeEthernet())` et mettre `mouvements_autorises = True`. Sinon, `JanomeEthernet(ip=ip)`.

`executer_chemin` : pour chaque point `(x, y)`, si `stop_event.is_set()` → break, sinon `robot.aller_a(x, y, z_mm)` puis `callback(i, x, y)`.

`arret_urgence` : `robot.arret_temporaire()`.

`statut` : retourne `robot.statut()`.

- [ ] **Étape 4 : Lancer les tests**

```bash
cd webapp && python -m pytest tests/test_service_robot.py -v
```
Attendu : PASS

- [ ] **Étape 5 : Commit**

```bash
git add webapp/services/robot.py webapp/tests/test_service_robot.py
git commit -m "feat(webapp): service robot wrapper JanomeEthernet, sim + stop_event"
```

---

## Task 3 : Douglas-Peucker + générateurs de formes

**Files:**
- Create: `webapp/services/trajectoire.py`
- Modify: `webapp/tests/test_trajectoire.py` (créer)

**Interfaces:**
- Produces:
  - `douglas_peucker(points: list[tuple[float,float]], tolerance: float) -> list[tuple[float,float]]`
  - `clamp_points(points, x_min, x_max, y_min, y_max) -> list[tuple[float,float]]`
  - `gen_ligne(longueur_mm, angle_deg, x0, y0, pas_mm=1.0) -> list[tuple[float,float]]`
  - `gen_rectangle(largeur, hauteur, x0, y0, pas_mm=1.0) -> list[tuple[float,float]]`
  - `gen_cercle(cx, cy, rayon, pas_mm=1.0) -> list[tuple[float,float]]`
  - `gen_spirale(cx, cy, r_min, r_max, pas_rad, pas_mm=1.0) -> list[tuple[float,float]]`
  - `gen_sinusoide(longueur_mm, amplitude_mm, freq_par_mm, x0, y0, pas_mm=1.0) -> list[tuple[float,float]]`

- [ ] **Étape 1 : Écrire les tests**

```python
# webapp/tests/test_trajectoire.py
from services.trajectoire import (
    douglas_peucker, clamp_points,
    gen_ligne, gen_cercle, gen_rectangle
)

def test_douglas_peucker_reduit_ligne_droite():
    pts = [(float(i), 0.0) for i in range(100)]
    assert len(douglas_peucker(pts, 0.1)) == 2

def test_douglas_peucker_conserve_points_anguleux():
    pts = [(0,0),(50,0),(50,50),(100,50)]
    assert len(douglas_peucker(pts, 0.1)) == 4

def test_gen_ligne_longueur():
    pts = gen_ligne(100.0, 0.0, 0.0, 0.0)
    assert pts[0] == (0.0, 0.0)
    assert abs(pts[-1][0] - 100.0) < 1.5

def test_gen_cercle_ferme():
    pts = gen_cercle(200.0, 200.0, 50.0)
    dx, dy = pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]
    assert (dx**2 + dy**2) ** 0.5 < 2.0

def test_clamp_points():
    pts = [(-10.0, 500.0), (200.0, 200.0)]
    result = clamp_points(pts, 0, 400, 0, 400)
    assert result[0] == (0.0, 400.0)
    assert result[1] == (200.0, 200.0)
```

- [ ] **Étape 2 : Vérifier que les tests échouent**

```bash
cd webapp && python -m pytest tests/test_trajectoire.py -v
```

- [ ] **Étape 3 : Implémenter `webapp/services/trajectoire.py` (partie formes)**

`douglas_peucker` : algorithme récursif. Distance perpendiculaire d'un point P à segment AB = `||(P-A) × (B-A)|| / ||B-A||`. Si max distance < tolerance → garder seulement A et B. Sinon couper au point max et récurser.

Générateurs : chacun retourne `list[tuple[float, float]]`. Pas de dépendance externe.

- [ ] **Étape 4 : Lancer les tests**

```bash
cd webapp && python -m pytest tests/test_trajectoire.py -v
```
Attendu : PASS

- [ ] **Étape 5 : Commit**

```bash
git add webapp/services/trajectoire.py webapp/tests/test_trajectoire.py
git commit -m "feat(webapp): Douglas-Peucker + générateurs formes géométriques"
```

---

## Task 4 : Exécution cordon + SSE

**Files:**
- Modify: `webapp/services/trajectoire.py` (ajouter `executer_cordon`)
- Create: `webapp/api/trajectoire.py`

**Interfaces:**
- Consumes: `ServiceRobot.executer_chemin(...)`, `ServiceDoseur.relay.flash_on`, `ServiceDoseur.relay.eteindre`, `ServiceDoseur.arret_urgence()`, `douglas_peucker`, `clamp_points`, `read_config`
- Produces:
  - `executer_cordon(points_bruts, robot, doseur, cfg, on_point, on_fin, on_erreur, stop_event) -> None`
  - `POST /api/trajectoire` body `{"points": [[x,y],...]}` → 200 ou 409
  - `POST /api/stop` → 200 `{"ok": true}`
  - `GET /api/events` → `text/event-stream`
  - `GET /api/statut` → `{"en_cours": bool, "robot": dict | null}`

- [ ] **Étape 1 : Écrire les tests**

```python
# webapp/tests/test_trajectoire.py (ajouter)
from fastapi.testclient import TestClient

def make_client(sim=True):
    # patch les services pour utiliser sim=True
    import webapp.api.trajectoire as mod
    # ...monkeypatch ServiceRobot(sim=True) et ServiceDoseur(sim=True)
    from main import app
    return TestClient(app)

def test_post_trajectoire_409_si_en_cours():
    # Simuler _en_cours=True, vérifier 409
    import webapp.api.trajectoire as mod
    mod._en_cours = True
    client = TestClient(__import__('main').app)
    r = client.post("/api/trajectoire", json={"points": [[0,0],[10,0]]})
    assert r.status_code == 409
    mod._en_cours = False

def test_statut_retourne_en_cours_false_par_defaut():
    from fastapi.testclient import TestClient
    import main
    client = TestClient(main.app)
    r = client.get("/api/statut")
    assert r.status_code == 200
    assert r.json()["en_cours"] is False
```

- [ ] **Étape 2 : Implémenter `executer_cordon` dans `webapp/services/trajectoire.py`**

Signature :
```python
def executer_cordon(
    points_bruts: list[tuple[float,float]],
    robot: "ServiceRobot",
    doseur: "ServiceDoseur",
    cfg: dict,
    on_point: Callable[[int, float, float], None],
    on_fin: Callable[[], None],
    on_erreur: Callable[[str], None],
    stop_event: threading.Event,
) -> None
```

Logique :
1. `clamp_points` avec limites du cfg, puis `douglas_peucker` avec `cfg["simplification_tolerance_mm"]`
2. Lancer `threading.Thread` flash glissant : boucle `relay.flash_on(1, 5.0)` + `time.sleep(4)` tant que `not stop_event.is_set()`
3. `robot.executer_chemin(points, z_mm, vitesse_mm_s, callback=on_point, stop_event=stop_event)`
4. `stop_event.set()` → thread flash se termine → `relay.eteindre(1)` + `doseur.retraire(cfg["materiau"]["duree_retrait_s"])` + `on_fin()`
5. Toute `Exception` → `doseur.arret_urgence()` + `on_erreur(str(e))`

- [ ] **Étape 3 : Implémenter `webapp/api/trajectoire.py`**

État module :
```python
_en_cours: bool = False
_stop_event: threading.Event = threading.Event()
_queue: asyncio.Queue = asyncio.Queue()
```

`POST /api/trajectoire` : si `_en_cours` → `HTTPException(409)`. Sinon, vider la queue, mettre `_en_cours=True`, `BackgroundTasks.add_task(_lancer_en_fond, points)`.

`_lancer_en_fond(points)` : appelle `executer_cordon(...)` avec `on_point` qui met `{"type":"point","index":i,"x":x,"y":y}` dans `_queue`, `on_fin` qui met `{"type":"fin"}` et remet `_en_cours=False`, `on_erreur` pareil.

`POST /api/stop` : `_stop_event.set()`, appelle `doseur.arret_urgence()` et `robot.arret_urgence()`.

`GET /api/events` : `StreamingResponse` avec async generator qui consomme `_queue` jusqu'à `type=fin` ou `type=erreur`.

`GET /api/statut` : `{"en_cours": _en_cours, "robot": robot.statut() if robot else None}`.

- [ ] **Étape 4 : Lancer les tests**

```bash
cd webapp && python -m pytest tests/ -v
```
Attendu : tous PASS.

- [ ] **Étape 5 : Vérifier SSE manuellement**

```bash
curl -N http://localhost:8000/api/events &
curl -X POST http://localhost:8000/api/trajectoire \
  -H "Content-Type: application/json" \
  -d '{"points":[[0,0],[100,0],[100,100]]}'
```
Attendu : 3 events `point` puis `fin`.

- [ ] **Étape 6 : Commit**

```bash
git add webapp/services/trajectoire.py webapp/api/trajectoire.py
git commit -m "feat(webapp): exécution cordon + SSE + flash glissant option B"
```

---

## Task 5 : Wiring main.py

**Files:**
- Modify: `webapp/main.py`

**Interfaces:**
- Consumes: `api.config.router`, `api.trajectoire.router`

- [ ] **Étape 1 : Modifier `webapp/main.py`**

Supprimer la ligne `sys.path.insert(0, ... / "robot-janome")` (ce dossier n'existe pas).
Ajouter les imports et includes :
```python
from api.config import router as config_router
from api.trajectoire import router as trajectoire_router
app.include_router(config_router, prefix="/api", tags=["config"])
app.include_router(trajectoire_router, prefix="/api", tags=["trajectoire"])
```

- [ ] **Étape 2 : Vérifier**

```bash
curl http://localhost:8000/api/config
curl http://localhost:8000/api/statut
```
Attendu : 200 JSON.

- [ ] **Étape 3 : Lancer tous les tests**

```bash
cd webapp && python -m pytest tests/ -v
```
Attendu : tous PASS.

- [ ] **Étape 4 : Commit**

```bash
git add webapp/main.py
git commit -m "feat(webapp): wiring routers /api/config et /api/trajectoire"
```

---

## Task 6 : Accueil + CSS commun

**Files:**
- Rewrite: `webapp/static/index.html`
- Create: `webapp/static/style.css`

**Interfaces:**
- Produces: page `/` avec liens vers `/setup.html`, `/demo.html`, `/test.html`
- Produces: classes CSS réutilisables par les 3 autres pages

- [ ] **Étape 1 : Créer `webapp/static/style.css`**

Variables : `--bg:#1a1a2e`, `--surface:#16213e`, `--accent:#0f3460`, `--red:#e94560`, `--text:#eee`, `--muted:#888`. Classes : `.btn`, `.btn-danger`, `.btn-large`, `.card`, `.label`, `.input`, `.footer-arret`. Responsive flex, pas de scroll horizontal sur iPad portrait (375px et 768px).

- [ ] **Étape 2 : Réécrire `webapp/static/index.html`**

Titre "VFR Robot — Banc de dosage". Trois cartes `.card` cliquables : Setup `/setup.html`, Démo `/demo.html`, Test `/test.html`. Footer fixe avec bouton ARRÊT `.btn-danger` qui appelle `POST /api/stop`.

- [ ] **Étape 3 : Vérifier sur navigateur et iPad**

Ouvrir `http://localhost:8000`. Tap sur les cartes → navigation correcte. Pas de scroll horizontal.

- [ ] **Étape 4 : Commit**

```bash
git add webapp/static/index.html webapp/static/style.css
git commit -m "feat(webapp): page accueil + CSS commun"
```

---

## Task 7 : Module canvas.js

**Files:**
- Create: `webapp/static/canvas.js`

**Interfaces:**
- Produces : classe `CanvasVFR` (module ES6) :
  - `constructor(canvasEl: HTMLCanvasElement, largeur_mm: number, hauteur_mm: number)`
  - `startDraw() / stopDraw()` — active/désactive le dessin main levée
  - `getPoints() -> Array<[number,number]>` — points en mm
  - `setPoints(pts: Array<[number,number]>) -> void` — affiche une trajectoire sans dessin
  - `clear() -> void`
  - `markProgress(index: number) -> void` — colore segments 0..index en vert
  - `pxToMm(x_px, y_px) -> {x_mm, y_mm}` — applique clamp [0,400]

- [ ] **Étape 1 : Implémenter `webapp/static/canvas.js`**

Transform : `{scale, tx, ty}`, appliqué via `ctx.setTransform(scale,0,0,scale,tx,ty)`.

Pinch-to-zoom : sur `pointerdown`, si `e.isPrimary===false` stocker le second pointeur. Sur `pointermove`, calculer distance entre les deux pointeurs, ajuster `scale` proportionnellement, clamp scale ∈ [0.5, 10]. Ne pas ajouter de point de dessin pendant le pinch.

Pan : glisser avec deux doigts ou molette.

Dessin main levée (`startDraw`) : sur `pointermove` avec `isPrimary===true` et `e.buttons > 0`, convertir via `pxToMm` et pousser dans `_points`.

Grille : lignes tous les 50 mm en `rgba(255,255,255,0.08)`.

Trajectoire : segments rouge `#e94560`, épaisseur 2px. Segments exécutés (jusqu'à `markProgress(index)`) : vert `#2ecc71`.

- [ ] **Étape 2 : Vérifier sur iPad**

Ouvrir n'importe quelle page qui charge `canvas.js`. Tester pinch-to-zoom, pan, dessin au doigt. Vérifier que `getPoints()` retourne valeurs dans [0, 400].

- [ ] **Étape 3 : Commit**

```bash
git add webapp/static/canvas.js
git commit -m "feat(webapp): module CanvasVFR (zoom/pan Pointer Events, dessin, SSE feedback)"
```

---

## Task 8 : Page setup

**Files:**
- Create: `webapp/static/setup.html`
- Create: `webapp/static/setup.js`

**Interfaces:**
- Consumes: `GET /api/config`, `PUT /api/config`, `style.css`

- [ ] **Étape 1 : Créer `webapp/static/setup.html`**

Sections avec `.card` : **Robot** (Z dépôt mm, vitesse mm/s, limites x_min/x_max/y_min/y_max), **Matériau** (nom, viscosité mPa·s, densité g/cm³, tension débit V, durée retrait s, pause avant retrait s), **Algorithme** (tolérance simplification mm). Boutons "Enregistrer" et "Réinitialiser". Lien retour accueil. Footer ARRÊT.

- [ ] **Étape 2 : Créer `webapp/static/setup.js`**

Au chargement : `GET /api/config` → remplir tous les champs par leur `id`. Sur "Enregistrer" : construire le dict depuis les champs, `PUT /api/config`, afficher "Enregistré ✓". Sur "Réinitialiser" : `location.reload()`.

- [ ] **Étape 3 : Vérifier**

Ouvrir `/setup.html`. Modifier Z=8.5, Enregistrer. Recharger → vérifier Z=8.5 dans le champ.

- [ ] **Étape 4 : Commit**

```bash
git add webapp/static/setup.html webapp/static/setup.js
git commit -m "feat(webapp): page setup technicien (Z, matériau, vitesse)"
```

---

## Task 9 : Page démo

**Files:**
- Rewrite: `webapp/static/app.js`
- Create: `webapp/static/demo.html`

**Interfaces:**
- Consumes: `CanvasVFR` depuis `canvas.js`
- Consumes: `POST /api/trajectoire`, `POST /api/stop`, `GET /api/events`

- [ ] **Étape 1 : Créer `webapp/static/demo.html`**

Canvas plein écran (flex 1, hauteur = `100dvh - footer`). Barre basse fixe : bouton **Effacer**, bouton **Lancer** (`.btn-large`, vert), bouton **ARRÊT** (`.btn-danger`). Lien discret "⚙" vers `/setup.html` en coin haut-droit. Aucun autre élément technique visible.

- [ ] **Étape 2 : Réécrire `webapp/static/app.js`**

Instancie `CanvasVFR`, appelle `startDraw()`. Sur "Effacer" : `canvas.clear()`. Sur "Lancer" :
1. `canvas.stopDraw()`, désactiver bouton
2. `POST /api/trajectoire` avec `{"points": canvas.getPoints()}`
3. Ouvrir `new EventSource('/api/events')` : sur `message` → `canvas.markProgress(data.index)`, sur `fin`/`erreur` → réactiver bouton, fermer EventSource

Sur "ARRÊT" : `POST /api/stop`, `canvas.stopDraw()`, réactiver bouton.

- [ ] **Étape 3 : Vérifier sur iPad**

Dessiner un tracé, appuyer Lancer. Segments se colorent en vert au fur et à mesure (mode sim : mouvements instantanés). Bouton ARRÊT interrompt bien.

- [ ] **Étape 4 : Commit**

```bash
git add webapp/static/demo.html webapp/static/app.js
git commit -m "feat(webapp): page démo client (dessin main levée + SSE feedback)"
```

---

## Task 10 : Page test opérateur

**Files:**
- Create: `webapp/static/test.html`
- Create: `webapp/static/test.js`

**Interfaces:**
- Consumes: `CanvasVFR` depuis `canvas.js`
- Consumes: `POST /api/trajectoire`, `POST /api/stop`, `GET /api/events`

- [ ] **Étape 1 : Créer `webapp/static/test.html`**

Layout deux colonnes (formulaire gauche / canvas droite). Sur iPad portrait : empilé. Sélecteur de forme : `<select>` avec options Ligne / Rectangle / Cercle / Spirale / Sinusoïde. Div de paramètres avec `data-forme` pour afficher/masquer par JS. Boutons : "Prévisualiser", "Lancer", "ARRÊT". Lien retour accueil.

- [ ] **Étape 2 : Créer `webapp/static/test.js`**

Générateurs JS miroir des générateurs Python (mêmes formules) :
`genLigne(longueur, angle, x0, y0, pas=1)`, `genRectangle(l, h, x0, y0, pas=1)`, `genCercle(cx, cy, r, pas=1)`, `genSpirale(cx, cy, rMin, rMax, pasRad, pas=1)`, `genSinusoide(longueur, amp, freq, x0, y0, pas=1)`.

Sur "Prévisualiser" : lire les paramètres, appeler le générateur JS, `canvas.setPoints(pts)`.
Sur "Lancer" : même flow que page démo (POST /api/trajectoire + EventSource).
Sur sélecteur change : afficher/masquer les divs de paramètres correspondants.

- [ ] **Étape 3 : Vérifier**

Choisir Cercle, rayon 50, centre 200/200. Prévisualiser → cercle sur le canvas. Choisir Sinusoïde, longueur 200, amplitude 20, fréquence 0.05 → prévisualiser. Lancer en mode sim → segments verts.

- [ ] **Étape 4 : Commit**

```bash
git add webapp/static/test.html webapp/static/test.js
git commit -m "feat(webapp): page test opérateur (formes géométriques + preview)"
```
