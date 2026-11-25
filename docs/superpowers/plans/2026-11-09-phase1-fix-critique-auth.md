# Phase 1 — Fix critique + Auth

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** L'app démarre, initialise robot et doseur depuis variables d'env, toutes les routes `/robot/*` fonctionnent, l'accueil affiche l'état de connexion, un PIN protège l'interface avec anti-brute-force.

**Architecture:** Services créés dans le lifespan FastAPI et propagés aux routers via des setters (`set_robot`, `set_doseur`, `init_services`). Auth via `SessionMiddleware` Starlette (déjà dans FastAPI) + PIN haché sha256+salt dans `webapp/data/auth.json`. Brute-force en mémoire par IP.

**Tech Stack:** FastAPI, Starlette SessionMiddleware, hashlib+secrets (stdlib), python-multipart, HTML5 vanilla.

**Spec:** `docs/superpowers/specs/2026-11-09-webapp-produit-design.md`

---

## Global Constraints

- Python 3.10+. Seule nouvelle dépendance : `python-multipart>=0.0.9` (pour `Form(...)`).
- Toutes les règles sécurité de `banc-dosage/CLAUDE.md` : arrêt urgence à la fermeture, jamais dosage+retrait simultanés.
- Brute-force : 5 tentatives / 900 s par IP → HTTP 429.
- Session cookie expiry : 28800 s (8 h).
- Routes robot retournent 503 si service non initialisé (jamais 501).
- Tests existants (`pytest -q`) doivent rester verts après chaque task.

## Review Focus

- **PIN absent de auth.json ou fichier manquant** → login doit retourner 503 "PIN non configuré", pas 500.
- **IP derrière proxy** (`X-Forwarded-For`) → le brute-force compte l'IP réelle, pas `127.0.0.1`.
- **POST /robot/connecter après lifespan** → doit mettre à jour l'instance dans trajectoire via `init_services`.
- **SESSION_SECRET vide** → ValueError au démarrage, pas au premier login.
- **ROBOT_SIM=true + POST /robot/armer** → `mouvements_autorises = True`, vérifié par `est_arme`.

---

## File Map

| Fichier | Action | Responsabilité |
|---|---|---|
| `webapp/services/auth.py` | Créer | Hash PIN, vérification, compteur brute-force |
| `webapp/api/auth.py` | Créer | Routes POST /login, GET /logout |
| `webapp/static/login.html` | Créer | Page PIN (formulaire HTML vanilla) |
| `webapp/main.py` | Réécrire | Lifespan, SessionMiddleware, middleware auth, montage routers |
| `webapp/api/robot.py` | Réécrire | Toutes routes robot branchées sur service réel + `set_robot` |
| `webapp/services/robot.py` | Modifier | Ajouter `home()`, `armer()`, `desarmer()`, prop `est_arme` |
| `webapp/api/doseur.py` | Modifier | Ajouter `set_doseur(d)` |
| `webapp/api/trajectoire.py` | Modifier | Supprimer armer/desarmer/robot-position dupliqués, étendre `/statut` |
| `webapp/static/index.html` | Modifier | Card Connexion + badges état robot/doseur |
| `webapp/static/connexion.html` | Créer | UI init robot (IP/sim) + doseur (port/sim) |
| `webapp/static/connexion.js` | Créer | Appels API connexion + rafraîchissement statut |
| `webapp/requirements.txt` | Modifier | Ajouter python-multipart |
| `webapp/tests/test_auth.py` | Créer | Tests service auth + brute-force |
| `webapp/tests/test_robot_api.py` | Créer | Tests routes robot + statut |

---

### Task 1 : Service auth + routes login/logout + page login

**Files:**
- Create: `webapp/services/auth.py`
- Create: `webapp/api/auth.py`
- Create: `webapp/static/login.html`
- Test: `webapp/tests/test_auth.py`

**Interfaces:**
- Produces:
  - `services.auth.hacher_pin(pin: str) -> str` — format `"sha256:<salt_hex>:<hash_hex>"`
  - `services.auth.verifier_pin(pin: str, stocke: str) -> bool`
  - `services.auth.compter_tentative(ip: str) -> None`
  - `services.auth.est_bloque(ip: str) -> bool` — True si ≥5 timestamps dans les 900 s
  - `services.auth.reinitialiser_compteur(ip: str) -> None`
  - `services.auth.lire_pin_stocke() -> str | None`
  - `services.auth.ecrire_pin(pin: str) -> None`
  - `api.auth.router` — POST `/login`, GET `/logout`

- [ ] **Étape 1 : Écrire les tests**

```python
# webapp/tests/test_auth.py
from services.auth import (
    hacher_pin, verifier_pin,
    compter_tentative, est_bloque, reinitialiser_compteur,
)

def test_hash_round_trip():
    stocke = hacher_pin("1234")
    assert verifier_pin("1234", stocke)
    assert not verifier_pin("5678", stocke)

def test_hash_format():
    stocke = hacher_pin("0000")
    parts = stocke.split(":")
    assert parts[0] == "sha256"
    assert len(parts) == 3

def test_brute_force_bloque_apres_5():
    reinitialiser_compteur("1.2.3.4")
    for _ in range(5):
        compter_tentative("1.2.3.4")
    assert est_bloque("1.2.3.4")

def test_brute_force_non_bloque_avant_5():
    reinitialiser_compteur("2.3.4.5")
    for _ in range(4):
        compter_tentative("2.3.4.5")
    assert not est_bloque("2.3.4.5")

def test_deux_ip_independantes():
    reinitialiser_compteur("10.0.0.1")
    reinitialiser_compteur("10.0.0.2")
    for _ in range(5):
        compter_tentative("10.0.0.1")
    assert est_bloque("10.0.0.1")
    assert not est_bloque("10.0.0.2")
```

- [ ] **Étape 2 : Vérifier échec**
```bash
cd webapp && python -m pytest tests/test_auth.py -v
```
Attendu : FAIL `ModuleNotFoundError: services.auth`

- [ ] **Étape 3 : Implémenter `webapp/services/auth.py`**

Signatures et invariants :
```python
import hashlib, secrets, time, json
from pathlib import Path

_DATA = Path(__file__).parent.parent / "data"
_AUTH_FILE = _DATA / "auth.json"
_tentatives: dict[str, list[float]] = {}
_FENETRE_S = 900
_MAX_TENTATIVES = 5

def hacher_pin(pin: str) -> str:
    # salt = secrets.token_hex(16)
    # hash = hashlib.sha256((salt + pin).encode()).hexdigest()
    # retourne f"sha256:{salt}:{hash}"

def verifier_pin(pin: str, stocke: str) -> bool:
    # parse stocke → salt, hash_stocke
    # recalcule sha256(salt+pin), compare

def compter_tentative(ip: str) -> None:
    # purge timestamps > _FENETRE_S, puis append time.time()

def est_bloque(ip: str) -> bool:
    # compte timestamps dans la fenêtre

def reinitialiser_compteur(ip: str) -> None:
    # _tentatives[ip] = []

def lire_pin_stocke() -> str | None:
    # retourne None si fichier absent ou clé "pin" manquante

def ecrire_pin(pin: str) -> None:
    # crée _DATA si absent, écrit {"pin": hacher_pin(pin)}
```

- [ ] **Étape 4 : Vérifier tests services**
```bash
cd webapp && python -m pytest tests/test_auth.py -v
```
Attendu : 5 PASS

- [ ] **Étape 5 : Implémenter `webapp/api/auth.py`**

```python
from fastapi import APIRouter, Request, Form
from fastapi.responses import RedirectResponse
from services.auth import verifier_pin, lire_pin_stocke, compter_tentative, est_bloque, reinitialiser_compteur

router = APIRouter()

def _ip(request: Request) -> str:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"

@router.post("/login")
async def login(request: Request, pin: str = Form(...)):
    ip = _ip(request)
    if est_bloque(ip):
        return RedirectResponse("/login.html?erreur=bloque", status_code=303)
    stocke = lire_pin_stocke()
    if stocke is None:
        return RedirectResponse("/login.html?erreur=config", status_code=303)
    if not verifier_pin(pin, stocke):
        compter_tentative(ip)
        return RedirectResponse("/login.html?erreur=1", status_code=303)
    reinitialiser_compteur(ip)
    request.session["auth"] = True
    return RedirectResponse("/", status_code=303)

@router.get("/logout")
async def logout(request: Request):
    request.session.clear()
    return RedirectResponse("/login.html", status_code=303)
```

- [ ] **Étape 6 : Créer `webapp/static/login.html`**

Formulaire `<form method="POST" action="/login">` : champ `<input type="password" name="pin">`, bouton Connexion. Si `?erreur=1` dans l'URL → afficher "Code incorrect" en rouge. Si `?erreur=bloque` → "Trop de tentatives, réessayez dans 15 min". CSS depuis `style.css`. Pas de JS nécessaire.

- [ ] **Étape 7 : Commit**
```bash
git add webapp/services/auth.py webapp/api/auth.py webapp/static/login.html webapp/tests/test_auth.py
git commit -m "feat: auth PIN + brute-force 5 tentatives/15 min par IP"
```

---

### Task 2 : main.py — lifespan + SessionMiddleware + init services

**Files:**
- Modify (réécrire): `webapp/main.py`
- Modify: `webapp/api/doseur.py`
- Modify: `webapp/requirements.txt`

**Interfaces:**
- Consumes: `api.auth.router`, `services.auth.lire_pin_stocke`
- Consumes: `api.robot.set_robot`, `api.doseur.set_doseur`, `api.trajectoire.init_services`
- Produces: app FastAPI démarrée avec middleware auth + services injectés

- [ ] **Étape 1 : Ajouter `set_doseur` dans `webapp/api/doseur.py`**

Après `_doseur = None` :
```python
def set_doseur(d) -> None:
    global _doseur
    _doseur = d
```

- [ ] **Étape 2 : Ajouter `python-multipart>=0.0.9` dans `webapp/requirements.txt`**

- [ ] **Étape 3 : Réécrire `webapp/main.py`**

```python
import os, sys
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, Request
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.sessions import SessionMiddleware

sys.path.insert(0, str(Path(__file__).parent.parent / "banc-dosage"))

from api.auth import router as auth_router
from api.doseur import router as doseur_router, set_doseur
from api.robot import router as robot_router, set_robot
from api.config import router as config_router
from api.trajectoire import router as trajectoire_router, init_services

SECRET_KEY = os.getenv("SESSION_SECRET", "")

@asynccontextmanager
async def lifespan(app: FastAPI):
    if not SECRET_KEY:
        raise ValueError("SESSION_SECRET env var manquante")

    robot_ip  = os.getenv("ROBOT_IP")
    robot_sim = os.getenv("ROBOT_SIM", "").lower() in ("1", "true")
    robot = None
    if robot_ip or robot_sim:
        from services.robot import ServiceRobot
        robot = ServiceRobot(ip=robot_ip, sim=robot_sim)

    doseur_port = os.getenv("DOSEUR_PORT")
    doseur_sim  = os.getenv("DOSEUR_SIM", "").lower() in ("1", "true")
    doseur = None
    if doseur_port or doseur_sim:
        from services.doseur import ServiceDoseur
        doseur = ServiceDoseur(port=doseur_port, sim=doseur_sim)

    set_robot(robot)
    set_doseur(doseur)
    init_services(robot, doseur)

    yield

    if doseur:
        try:
            doseur.fermer()
        except Exception:
            pass

app = FastAPI(title="VFR Robot", version="0.2.0", lifespan=lifespan)
app.add_middleware(SessionMiddleware, secret_key=SECRET_KEY, max_age=28800)

_CHEMINS_PUBLICS = {"/login", "/logout", "/login.html", "/style.css"}

@app.middleware("http")
async def auth_middleware(request: Request, call_next):
    path = request.url.path
    if path in _CHEMINS_PUBLICS or path.endswith(".css") or path.endswith(".ico"):
        return await call_next(request)
    if not request.session.get("auth"):
        return RedirectResponse("/login.html", status_code=303)
    return await call_next(request)

app.include_router(auth_router, tags=["auth"])
app.include_router(doseur_router, prefix="/doseur", tags=["doseur"])
app.include_router(robot_router, prefix="/robot", tags=["robot"])
app.include_router(config_router, prefix="/api", tags=["config"])
app.include_router(trajectoire_router, prefix="/api", tags=["trajectoire"])

app.mount("/", StaticFiles(directory=str(Path(__file__).parent / "static"), html=True), name="static")
```

- [ ] **Étape 4 : Vérifier démarrage sim**
```bash
cd webapp && SESSION_SECRET=test-secret ROBOT_SIM=true DOSEUR_SIM=true uvicorn main:app
```
Attendu : démarrage sans erreur, `INFO: Application startup complete.`

- [ ] **Étape 5 : Vérifier démarrage sans hardware**
```bash
cd webapp && SESSION_SECRET=test-secret uvicorn main:app
```
Attendu : démarre sans crash.

- [ ] **Étape 6 : Vérifier SESSION_SECRET manquante**
```bash
cd webapp && uvicorn main:app
```
Attendu : `ValueError: SESSION_SECRET env var manquante`

- [ ] **Étape 7 : Tests existants**
```bash
cd webapp && SESSION_SECRET=x python -m pytest -q
```
Attendu : tous PASS.

- [ ] **Étape 8 : Commit**
```bash
git add webapp/main.py webapp/api/doseur.py webapp/requirements.txt
git commit -m "feat: lifespan FastAPI + SessionMiddleware + init services depuis env vars"
```

---

### Task 3 : ServiceRobot + api/robot.py — fix stubs

**Files:**
- Modify: `webapp/services/robot.py`
- Modify (réécrire): `webapp/api/robot.py`
- Modify: `webapp/api/trajectoire.py` (supprimer doublons)
- Test: `webapp/tests/test_robot_api.py`

**Interfaces:**
- Consumes: `ServiceRobot` (services/robot.py), `api.trajectoire.init_services`
- Produces:
  - `api.robot.set_robot(r) -> None`
  - `services.robot.ServiceRobot.home() -> None`
  - `services.robot.ServiceRobot.armer() -> None`
  - `services.robot.ServiceRobot.desarmer() -> None`
  - `services.robot.ServiceRobot.est_arme: bool` (property)
  - Routes : `POST /robot/connecter`, `GET /robot/etat`, `POST /robot/home`, `POST /robot/armer`, `POST /robot/desarmer`, `GET /robot/position`, `POST /robot/arret`

- [ ] **Étape 1 : Ajouter méthodes dans `webapp/services/robot.py`**

```python
def home(self) -> None:
    self._robot.servos_on()

def armer(self) -> None:
    self._robot.mouvements_autorises = True

def desarmer(self) -> None:
    self._robot.mouvements_autorises = False

@property
def est_arme(self) -> bool:
    return bool(getattr(self._robot, "mouvements_autorises", False))
```

- [ ] **Étape 2 : Écrire `webapp/tests/test_robot_api.py`**

```python
import pytest
from fastapi.testclient import TestClient

@pytest.fixture
def client_sim(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", "test")
    monkeypatch.setenv("ROBOT_SIM", "true")
    monkeypatch.setenv("DOSEUR_SIM", "true")
    # Recharger les modules pour que les env vars soient prises en compte
    import importlib, api.robot, api.doseur, api.trajectoire
    for mod in (api.robot, api.doseur, api.trajectoire):
        importlib.reload(mod)
    import main
    importlib.reload(main)
    client = TestClient(main.app)
    with client:
        client.cookies.update({})
        # Forcer session auth via POST /login nécessite PIN ; on injecte directement
        # en utilisant les internals Starlette — alternative : mocker auth_middleware
        yield client

def test_robot_non_init_renvoie_503(monkeypatch):
    monkeypatch.setenv("SESSION_SECRET", "test")
    from api.robot import set_robot, router
    set_robot(None)
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    app2 = FastAPI()
    app2.include_router(router, prefix="/robot")
    c = TestClient(app2, raise_server_exceptions=False)
    assert c.get("/robot/etat").status_code == 503
    assert c.post("/robot/home").status_code == 503
    assert c.post("/robot/armer").status_code == 503
    assert c.get("/robot/position").status_code == 503

def test_robot_armer_desarmer_sim():
    from services.robot import ServiceRobot
    r = ServiceRobot(sim=True)
    assert not r.est_arme
    r.armer()
    assert r.est_arme
    r.desarmer()
    assert not r.est_arme

def test_robot_home_sim():
    from services.robot import ServiceRobot
    r = ServiceRobot(sim=True)
    r.home()  # ne doit pas lever d'exception

def test_robot_position_sim():
    from services.robot import ServiceRobot
    r = ServiceRobot(sim=True)
    pos = r.position()
    assert isinstance(pos, dict)
```

- [ ] **Étape 3 : Vérifier échec**
```bash
cd webapp && SESSION_SECRET=x python -m pytest tests/test_robot_api.py -v
```
Attendu : FAIL sur `test_robot_armer_desarmer_sim` (méthodes pas encore ajoutées).

- [ ] **Étape 4 : Réécrire `webapp/api/robot.py`**

```python
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter()
_robot = None

def set_robot(r) -> None:
    global _robot
    _robot = r

def _get():
    if _robot is None:
        raise HTTPException(503, "Robot non initialisé — POST /robot/connecter ou ROBOT_SIM=true")
    return _robot

class ConnexionRobotParams(BaseModel):
    ip: str | None = None
    sim: bool = False

@router.post("/connecter")
def connecter(params: ConnexionRobotParams):
    global _robot
    from services.robot import ServiceRobot
    from api.trajectoire import init_services
    from api.doseur import _doseur
    try:
        _robot = ServiceRobot(ip=params.ip, sim=params.sim)
        init_services(_robot, _doseur)
    except Exception as e:
        raise HTTPException(400, str(e))
    return {"ok": True}

@router.get("/etat")
def etat():
    try:
        return _get().statut()
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(502, str(e))

@router.post("/home")
def home():
    try:
        _get().home()
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(502, str(e))
    return {"ok": True}

@router.post("/armer")
def armer():
    r = _get()
    r.armer()
    return {"ok": True, "arme": True}

@router.post("/desarmer")
def desarmer():
    r = _get()
    r.desarmer()
    return {"ok": True, "arme": False}

@router.get("/position")
def position():
    return _get().position()

@router.post("/arret")
def arret():
    if _robot is not None:
        _robot.arret_urgence()
    return {"ok": True}
```

- [ ] **Étape 5 : Supprimer doublons dans `webapp/api/trajectoire.py`**

Supprimer les routes et fonctions suivantes (maintenant dans `api/robot.py`) :
- `POST /armer` (fonction `armer()`)
- `POST /desarmer` (fonction `desarmer()`)
- `GET /robot/position` (fonction `robot_position()`)

Garder : `POST /trajectoire`, `POST /stop`, `GET /events`, `GET /statut`, `init_services`.

- [ ] **Étape 6 : Vérifier tests**
```bash
cd webapp && SESSION_SECRET=x python -m pytest tests/test_robot_api.py -v
```
Attendu : tous PASS.

- [ ] **Étape 7 : Tests existants**
```bash
cd webapp && SESSION_SECRET=x python -m pytest -q
```
Attendu : tous PASS.

- [ ] **Étape 8 : Commit**
```bash
git add webapp/services/robot.py webapp/api/robot.py webapp/api/trajectoire.py webapp/tests/test_robot_api.py
git commit -m "feat: routes /robot/* fonctionnelles, stubs 501 supprimés"
```

---

### Task 4 : GET /api/statut global + badges accueil

**Files:**
- Modify: `webapp/api/trajectoire.py`
- Modify: `webapp/static/index.html`

**Interfaces:**
- Consumes: `api.robot._robot`, `api.doseur._doseur`
- Produces: `GET /api/statut` → `{en_cours: bool, robot: {connecte, arme, etat} | null, doseur: {connecte} | null}`

- [ ] **Étape 1 : Mettre à jour `GET /statut` dans `webapp/api/trajectoire.py`**

Remplacer la fonction `statut()` existante :
```python
@router.get("/statut")
def statut() -> dict:
    from api.robot import _robot as robot_svc
    from api.doseur import _doseur as doseur_svc

    robot_info = None
    if robot_svc is not None:
        try:
            etat = robot_svc.statut()
        except Exception:
            etat = None
        robot_info = {
            "connecte": True,
            "arme": robot_svc.est_arme,
            "etat": etat,
        }

    doseur_info = {"connecte": True} if doseur_svc is not None else None

    return {"en_cours": _en_cours, "robot": robot_info, "doseur": doseur_info}
```

- [ ] **Étape 2 : Ajouter tests statut dans `webapp/tests/test_robot_api.py`**

```python
def test_statut_sans_hardware():
    from api.robot import set_robot
    from api.doseur import set_doseur
    from api.trajectoire import init_services
    set_robot(None)
    set_doseur(None)
    init_services(None, None)
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from api.trajectoire import router as tr
    app2 = FastAPI()
    app2.include_router(tr, prefix="/api")
    c = TestClient(app2)
    r = c.get("/api/statut")
    assert r.status_code == 200
    d = r.json()
    assert d["robot"] is None
    assert d["doseur"] is None
    assert d["en_cours"] is False

def test_statut_avec_sim():
    from services.robot import ServiceRobot
    from services.doseur import ServiceDoseur
    from api.robot import set_robot
    from api.doseur import set_doseur
    from api.trajectoire import init_services
    r = ServiceRobot(sim=True)
    d = ServiceDoseur(sim=True)
    set_robot(r)
    set_doseur(d)
    init_services(r, d)
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from api.trajectoire import router as tr
    app2 = FastAPI()
    app2.include_router(tr, prefix="/api")
    c = TestClient(app2)
    resp = c.get("/api/statut")
    assert resp.json()["robot"]["connecte"] is True
    assert resp.json()["doseur"]["connecte"] is True
```

- [ ] **Étape 3 : Vérifier tests**
```bash
cd webapp && SESSION_SECRET=x python -m pytest tests/test_robot_api.py::test_statut_sans_hardware tests/test_robot_api.py::test_statut_avec_sim -v
```
Attendu : PASS.

- [ ] **Étape 4 : Mettre à jour `webapp/static/index.html`**

Dans le `.footer-arret`, avant le bouton ARRÊT, ajouter :
```html
<span id="badge-robot" class="badge badge-off">Robot : —</span>
<span id="badge-doseur" class="badge badge-off">Doseur : —</span>
```
Dans `style.css` (ou `<style>` inline) : `.badge-on { color: var(--green) }` `.badge-off { color: var(--muted) }`.

Script inline :
```js
async function majStatut() {
  try {
    const d = await fetch('/api/statut').then(r => r.json());
    const br = document.getElementById('badge-robot');
    const bd = document.getElementById('badge-doseur');
    br.textContent = d.robot ? `Robot : ${d.robot.arme ? 'armé ✓' : 'connecté'}` : 'Robot : —';
    br.className = 'badge ' + (d.robot ? 'badge-on' : 'badge-off');
    bd.textContent = d.doseur ? 'Doseur : connecté' : 'Doseur : —';
    bd.className = 'badge ' + (d.doseur ? 'badge-on' : 'badge-off');
  } catch {}
}
majStatut();
setInterval(majStatut, 3000);
```

- [ ] **Étape 5 : Commit**
```bash
git add webapp/api/trajectoire.py webapp/static/index.html
git commit -m "feat: statut global robot+doseur + badges accueil temps réel"
```

---

### Task 5 : Page /connexion.html

**Files:**
- Create: `webapp/static/connexion.html`
- Create: `webapp/static/connexion.js`
- Modify: `webapp/static/index.html` (card Connexion)

**Interfaces:**
- Consumes: `POST /robot/connecter`, `POST /robot/armer`, `POST /doseur/connecter`, `GET /api/statut`
- Produces: Page UI pour initialiser robot et doseur depuis le navigateur

- [ ] **Étape 1 : Créer `webapp/static/connexion.html`**

Structure :
```html
<!-- Card Robot -->
<div class="card">
  <h2>Robot</h2>
  <label><input type="radio" name="robot-mode" value="sim" checked> Simulation</label>
  <label><input type="radio" name="robot-mode" value="ip"> Ethernet (IP)</label>
  <div id="robot-ip-row" style="display:none">
    <input class="input" id="robot-ip" type="text" placeholder="192.168.200.180">
  </div>
  <div class="btn-row">
    <button class="btn btn-large" onclick="connecterRobot()">Connecter</button>
    <button class="btn" onclick="armerRobot()">Armer</button>
  </div>
  <div id="robot-msg"></div>
  <div id="badge-robot-local" class="badge badge-off">—</div>
</div>

<!-- Card Doseur -->
<div class="card">
  <h2>Doseur</h2>
  <label><input type="radio" name="doseur-mode" value="sim" checked> Simulation</label>
  <label><input type="radio" name="doseur-mode" value="port"> Port série (COM)</label>
  <div id="doseur-port-row" style="display:none">
    <input class="input" id="doseur-port" type="text" placeholder="COM5">
  </div>
  <div class="btn-row">
    <button class="btn btn-large" onclick="connecterDoseur()">Connecter</button>
  </div>
  <div id="doseur-msg"></div>
  <div id="badge-doseur-local" class="badge badge-off">—</div>
</div>
```

- [ ] **Étape 2 : Créer `webapp/static/connexion.js`**

```js
async function connecterRobot() { ... }   // POST /robot/connecter {ip, sim}
async function armerRobot() { ... }        // POST /robot/armer
async function connecterDoseur() { ... }   // POST /doseur/connecter {port, sim}
async function rafraichirStatut() { ... }  // GET /api/statut → mettre à jour badges
// setInterval(rafraichirStatut, 3000) + appel initial
```

Chaque fonction affiche le retour JSON dans le div `*-msg` correspondant.

- [ ] **Étape 3 : Ajouter card dans `webapp/static/index.html`**

Dans `.cards-grid`, après la card Setup :
```html
<a href="/connexion.html" class="card">
  <h2>🔌 Connexion</h2>
  <p>Connecter et armer robot et doseur avant une session.</p>
</a>
```

- [ ] **Étape 4 : Test navigateur**

```bash
cd webapp && python services/auth.py  # ou python -c "from services.auth import ecrire_pin; ecrire_pin('1234')"
SESSION_SECRET=test-secret uvicorn main:app --reload
```
- Ouvrir `http://localhost:8000` → redirect `/login.html` → saisir "1234" → accueil avec badges "—"
- Cliquer "Connexion" → page connexion → connecter robot en sim → badge passe vert
- Accueil : badge Robot = "connecté"
- Vérifier 5 mauvais PIN depuis même IP → message "Trop de tentatives"

- [ ] **Étape 5 : Commit + push**
```bash
git add webapp/static/connexion.html webapp/static/connexion.js webapp/static/index.html
git commit -m "feat: page connexion hardware + card accueil"
git push
```

---

## Setup initial PIN (instruction opérateur, hors code)

Avant le premier démarrage :
```bash
cd webapp && SESSION_SECRET=x python -c "from services.auth import ecrire_pin; ecrire_pin('VOTRE_PIN')"
```
