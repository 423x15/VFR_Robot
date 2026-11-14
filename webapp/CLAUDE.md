# Webapp VFR Robot — contexte pour Claude Code

## Objectif
Interface web pour piloter depuis un navigateur :
- le doseur preeflow eco-PEN (via banc-dosage/)
- le robot Janome JR3303N-BC (via robot-janome/, en attente manuels)

Cas d'usage principal : dessiner un chemin de dosage sur un canvas, convertir en
instructions robot (coordonnées) + consigne doseur (débit, durée par point).

## Stack
- Backend : FastAPI (Python 3.10+)
- Frontend : HTML5 + JS vanilla, canvas pour le dessin des chemins
- Pas de framework JS, pas de build step

## Structure
```
webapp/
  main.py            point d'entrée FastAPI, monte les routers
  api/
    doseur.py        routes /doseur/* (pilotage doseur)
    robot.py         routes /robot/*  (pilotage robot, stubs)
  services/
    doseur.py        logique doseur (utilise banc-dosage/banc/)
    robot.py         logique robot  (stubs, attente manuels)
  static/
    index.html       UI canvas
    app.js           logique dessin + appels API
  requirements.txt
```

## Dépendances externes
- `banc-dosage/` : contient les pilotes doseur (RelayD, AoB, ModbusRTU)
- `robot-janome/` : contient les pilotes robot (JanomeRS232, stub pour l'instant)

## Règles
- Les services doseur/robot sont indépendants : on doit pouvoir utiliser l'un sans l'autre.
- Toutes les règles de sécurité de banc-dosage/CLAUDE.md s'appliquent côté service doseur.
- **Service robot** (`services/robot.py`, routes `/robot/*`) : seul propriétaire de la connexion TCP
  (le robot n'en accepte qu'une). Actions non bloquantes en thread : `initialiser` (R0),
  `lancer_programme` (R1 vérifié par B1 + R3), `arreter` (R4 = annule le cycle, le robot repart
  au départ). Refus si non armé (403) ou occupé / pas en standby (409). Pendant une action,
  `statut`/`position` renvoient les dernières valeurs (`perime: true`).
- Validé sur le robot réel : R0, R1 (intermittent), R3, R4, B1, N0. **Non validés** (routes en 501) :
  R2 home, M1/M2/M3 déplacements par coordonnées (`executer_chemin` = M1 deviné, ne pas utiliser
  sur le vrai robot sans test avec Alexis présent).
- Câblage : `POST /robot/connecter` et `POST /doseur/connecter` appellent `init_services()` de
  `api/trajectoire.py`. Aucun script de lancement `--sim` n'existe : connecter via ces routes.
- Tests : `TestClient` exige `httpx` (non installé) → 4 tests de `test_trajectoire.py` échouent ;
  les routes robot sont testées en appelant les fonctions directement.
- Port par défaut : 8000. Le port série se passe en variable d'environnement ou config.
