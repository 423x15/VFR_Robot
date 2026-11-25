# VFR Robot Webapp — Produit complet

Date : 2026-11-09  
Auteur : lalanne  

---

## Intent & Why

L'app pilote un banc de dosage ViscoTec (eco-PEN + robot Janome JR3303N-BC) depuis un PC Windows. L'objectif est d'en faire un vrai produit utilisable par un opérateur ViscoTec France lors de démos clients et d'essais de qualification matériau.

Aujourd'hui la webapp est un prototype : dessin main levée + formes géométriques + profil débit. Elle ne tourne pas vraiment (services non initialisés au démarrage, robot = 501 partout).

---

## Goals

1. L'opérateur importe une pièce 3D (STEP/STL), visualise en 3D, choisit une face, dessine un cordon dessus, le robot l'exécute.
2. Les programmes (trajectoire + profil débit + matériau) sont sauvegardés, listés, rejoués.
3. Claude (via MCP) peut créer et lancer des programmes depuis une instruction en langage naturel.
4. L'app démarre, initialise le hardware, et donne l'état connexion clairement.

## Non-goals

- Pas de multi-utilisateurs, pas de gestion de rôles.
- Pas de simulation offline des trajectoires 3D (on voit la pièce, on dessine, on lance).
- Pas de CAD édition — la pièce est importée telle quelle, lecture seule.
- Pas de base de données : stockage JSON fichiers pour l'instant.

## Anti-goals

- Interface surchargée : chaque page a un seul objectif.
- Dépendances JS lourdes : Three.js via CDN, pas de bundler.

---

## Contraintes

- Stack : FastAPI + JS vanilla + Three.js CDN. Pas de React, pas de build step.
- Python 3.10+. Dépendances minimales, demander avant d'en ajouter.
- STEP parsing côté serveur : `cadquery` (ou `build123d`). **Dépendance lourde (~500 MB)** — STL-only d'abord, STEP en option secondaire.
- MCP server : `mcp` Python SDK (Anthropic).
- Stockage : répertoire `webapp/data/` — sous-dossiers `pieces/`, `programmes/`.
- Toutes les règles de sécurité de `banc-dosage/CLAUDE.md` s'appliquent (arrêt urgence, verrouillage dosage/retrait, flash glissant).
- **Authentification** : code secret (PIN ou passphrase) stocké haché en config. Middleware FastAPI bloque toutes les routes sauf `/login`. Limite brute-force : 5 tentatives / 15 min par IP (compteur en mémoire, reset au redémarrage). Pas de JWT/session complexe — cookie de session signé (FastAPI + `itsdangerous`), expiry 8h.
- **Trajectoires temps réel (M1/M2/M3)** : format de position non connu (annexe A manquante). `ServiceRobot.aller_a()` reste un stub qui lève `NotImplementedError` en mode matériel. L'app tourne en mode sim complet. Implémentation réelle quand le manuel JR3000N sera disponible.

---

## Architecture

### Pages (frontend)

| Page | URL | Rôle |
|---|---|---|
| Accueil | `/` | Navigation + état connexion hardware |
| Connexion | `/connexion.html` | Init robot (IP ou sim), doseur (port ou sim) |
| Pièces | `/pieces.html` | Bibliothèque pièces 3D importées |
| Éditeur pièce | `/piece.html?id=...` | Viewer 3D + dessin cordon sur face + calibration Z |
| Programmes | `/programmes.html` | Bibliothèque programmes sauvegardés |
| Démo | `/demo.html` | Dessin main levée (existant) |
| Test | `/test.html` | Formes géométriques (existant) |
| Setup | `/setup.html` | Paramètres hardware (existant) |

### Services backend (Python)

```
webapp/
  main.py                     — startup : init services depuis config/env
  services/
    robot.py                  — ServiceRobot (existant, à compléter)
    doseur.py                 — ServiceDoseur (existant)
    trajectoire.py            — algorithmes (existant)
    pieces.py                 — NOUVEAU : parse STEP/STL, store, faces
    programmes.py             — NOUVEAU : CRUD programmes JSON
    calibration.py            — NOUVEAU : plan Z depuis points robot
  api/
    robot.py                  — fix stubs → implémentation réelle
    doseur.py                 — existant
    trajectoire.py            — existant
    pieces.py                 — NOUVEAU
    programmes.py             — NOUVEAU
    calibration.py            — NOUVEAU
    mcp_server.py             — NOUVEAU : MCP tools
```

---

## Endpoints — liste complète

### Hardware (fix stubs)

```
POST /robot/connecter        body: {ip, sim}   → init JanomeEthernet
GET  /robot/etat             → B1 statut complet (mode, canal, code état)
POST /robot/home             → R0 servos on
POST /robot/armer            → mouvements_autorises = True
POST /robot/desarmer
GET  /robot/position         → position actuelle
POST /robot/arret            → R4 arrêt temporaire
```

```
POST /doseur/connecter       body: {port, sim}  — existant
GET  /doseur/etat            — existant
POST /doseur/arret           — existant
```

```
GET  /api/statut             → {robot: {connecte, arme, etat_b1}, doseur: {connecte}}
```

### Pièces 3D

```
POST /api/pieces             multipart: fichier STEP/STL
                             → parse, store mesh GLB, store metadata JSON
                             → retourne {id, nom, nb_faces}

GET  /api/pieces             → liste [{id, nom, format, nb_faces, created_at}]

GET  /api/pieces/{id}        → metadata + faces [{face_id, normale, centre, aire}]

GET  /api/pieces/{id}/mesh   → fichier GLB (Three.js GLTFLoader)

DELETE /api/pieces/{id}
```

### Calibration Z

```
GET  /api/calibration/{piece_id}
     → {points: [{face_id, x_robot, y_robot, z_robot, x_piece, y_piece}], plan: {a,b,c,d} | null}

POST /api/calibration/{piece_id}/point
     body: {face_id, x_piece, y_piece}
     → lit la position robot courante (GET /robot/position), ajoute le point
     → si ≥ 3 points : calcule le plan par moindres carrés → stocke

DELETE /api/calibration/{piece_id}   → reset
```

La calibration calcule un plan `ax + by + cz = d` depuis ≥ 3 points.
Lors de l'exécution d'une trajectoire sur cette pièce, le Z de chaque point est
corrigé par le plan : `z_robot = (d - a*x - b*y) / c`.

### Programmes

```
GET  /api/programmes         → liste [{id, nom, piece_id|null, created_at}]

POST /api/programmes
     body: {
       nom: str,
       piece_id: str | null,
       face_id: str | null,
       points: [{x, y}],
       tensions: [float] | null,
       profil_debit: {type, params},
       materiau: {...},
       z_depot_mm: float,
       vitesse_avance_mm_s: float
     }
     → {id}

GET  /api/programmes/{id}

PUT  /api/programmes/{id}    body: même structure

DELETE /api/programmes/{id}

POST /api/programmes/{id}/lancer   → déclenche executer_cordon en background
                                   → SSE sur GET /api/events (existant)
```

---

## Pipeline pièce 3D

### Côté serveur — `services/pieces.py`

1. **Upload** : reçoit STEP ou STL.
2. **STL** : parsé avec `trimesh` (léger). Faces groupées par normale proche (seuil ~15°). Export GLB.
3. **STEP** : parsé avec `cadquery`. Faces = entités topologiques. Export GLB via `cadquery.exporters`.
4. **Output** : `data/pieces/{id}/mesh.glb` + `data/pieces/{id}/meta.json` (liste faces : normale, centre, bbox).

### Côté client — `piece.html`

- Three.js GLTFLoader charge le GLB.
- Raycasting sur clic → identifie la face.
- Face sélectionnée → surlignée → bouton "Dessiner sur cette face" → overlay canvas 2D aligné sur la projection orthogonale de la face.
- Coordonnées dessinées → converties en coordonnées robot mm (via matrice de la face).
- Bouton "Enregistrer programme" → POST /api/programmes.

---

## Calibration Z — flux opérateur

1. Ouvrir `/piece.html?id=X` → mode "Calibrer".
2. Sur le viewer 3D : cliquer un point de référence.
3. Déplacer le robot (pendant) jusqu'à ce que la pointe touche ce point réel.
4. Cliquer "Enregistrer position" → POST /api/calibration/{piece_id}/point.
5. Répéter ≥ 3 fois.
6. L'app affiche le résidu du plan calculé → "Valider calibration".

---

## MCP Server — `api/mcp_server.py`

SDK `mcp` Python (Anthropic). Monte sur FastAPI.

### Tools exposés à Claude

| Tool | Description |
|---|---|
| `lister_pieces` | Liste les pièces 3D disponibles |
| `obtenir_faces_piece` | Faces d'une pièce (normale, centre, aire) |
| `lister_programmes` | Bibliothèque de programmes |
| `obtenir_statut_hardware` | Robot connecté ? Armé ? Doseur connecté ? |
| `obtenir_config` | Config actuelle (z_depot, vitesse, matériau) |
| `creer_programme` | Crée un programme depuis params |
| `lancer_programme` | Lance un programme par id |
| `arreter` | Arrêt d'urgence |

### Flux exemple

```
User → Claude : "Fais un cordon de 10 cm sur la face du dessus"
Claude → obtenir_faces_piece(id) → identifie normale ≈ [0,0,1]
Claude → creer_programme(nom="cordon_dessus", piece_id=..., face_id=...,
                          trajectoire={type:"ligne", longueur_mm:100},
                          profil_debit={type:"constant", tension_v:5.0})
Claude → lancer_programme(id)
```

---

## Startup — `main.py` (à refaire)

Au démarrage :
1. Lire env `ROBOT_IP`, `ROBOT_SIM`, `DOSEUR_PORT`, `DOSEUR_SIM`.
2. Si définies → init `ServiceRobot` + `ServiceDoseur`, injecter via `init_services()`.
3. Si non définies → démarrer sans services (UI affiche "non connecté").

---

## Décisions builder (choix du développeur)

- **STEP parsing** : `cadquery` lourd. Proposer STL-only pour démarrer, STEP en option secondaire.
- **GLB export** : `trimesh` pour STL (léger). `cadquery.exporters` pour STEP si ajouté.
- **MCP mount** : SDK `mcp` + `FastApiMcpServer` ou route `/mcp` manuelle.
- **Stockage** : JSON fichiers dans `data/`. SQLite possible plus tard.
- **Three.js** : CDN r160+ (GLTFLoader en module ES).

---

## Ordre d'implémentation

1. **Fix critique** : `main.py` startup + init services + routes `/robot/*` + page `/connexion.html` + état connexion accueil.
2. **Programmes** : CRUD JSON + page `/programmes.html` + lancer depuis bibliothèque.
3. **Pièces 3D STL** : upload + viewer Three.js + picking face + dessin + save programme.
4. **Calibration Z** : service + UI dans `/piece.html`.
5. **STEP** : ajouter cadquery si nécessaire.
6. **MCP server** : tools + doc connexion Claude Desktop.
