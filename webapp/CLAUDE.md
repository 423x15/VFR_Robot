# Webapp VFR Robot — contexte pour Claude Code

> Documentation complète et à jour : [`../docs/README.md`](../docs/README.md) (API : `docs/06-webapp-api.md`, tracé : `docs/05-trace-cordon.md`).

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
  R2 home.
- **Page de démarrage** `/demarrage.html` (lien en tête de l'accueil) : check-list dont chaque état est lu
  sur la réalité (`GET /robot/preparation`) : réseau du PC, ping, connexion, mode External Run + canal
  Ethernet, init R0, armement, doseur ; bandeau vert quand tout est OK. Les boutons qui font bouger le
  robot (init, armer, ramener au départ) exigent la case « zone dégagée / main sur l'arrêt d'urgence ».
  Case « Simulation » pour essayer sans matériel. Logique dans `services/preparation.py`.
- **Tracé de chemin** : `executer_chemin` = approche du 1er point en M1 (sans dosage), puis le dosage
  démarre (`au_depart`), puis lignes M2 / arcs M3 (`segmenter_chemin`, arcs ≤ 170°, tolérance 0,3 mm),
  Z constant = `z_depot_mm`, vitesse ≤ 100 mm/s (validé seulement à 10 mm/s). Le robot s'arrête brièvement
  entre deux segments. Après un arrêt (R4) le robot reste en pause : `POST /robot/annuler` le ramène au départ.
- Câblage : `POST /robot/connecter` et `POST /doseur/connecter` appellent `init_services()` de
  `api/trajectoire.py`. Aucun script de lancement `--sim` n'existe : connecter via ces routes.
- Tests : `TestClient` exige `httpx` (non installé) → 4 tests de `test_trajectoire.py` échouent ;
  les routes robot sont testées en appelant les fonctions directement.
- Port par défaut : 8000. Le port série se passe en variable d'environnement ou config.

## Tracé continu (M7), dosage et arrêt — état au 2026-11-18
- `executer_chemin` utilise **M7** (`JanomeEthernet.chemin_continu`, ≤ 249 points cibles par commande, lignes = points de
  passage, arcs = point d'arc + point d'arrivée) ; `trace_continu_m7: false` dans `config.json` = retour à un M2/M3 par segment.
  Chemin : ré-échantillonné à 1 mm, lissé (`lisser`, coins conservés), segmenté (tolérance `simplification_tolerance_mm` 0,8).
- Approche du 1er point et retour 0/0/0 en M2 lent (`vitesse_approche_mm_s`), pas en M1 (trop brutal). `POST /robot/retour-origine`
  (bouton « ↩ 0/0/0 » des pages Test/Démo) sort de la pause par R3 puis retourne en 0/0/0.
- Progression affichée = position ESTIMÉE par le serveur (événement SSE `pos`), recalée à chaque fin de tronçon.
- Dosage : flashs courts (0,6 s) renouvelés toutes les 0,25 s ; premier flash immédiat + `pre_dosage_s` d'avance. Consigne de débit sur **AO1**.
- `/api/stop` : doseur coupé en premier, R4 dans un thread. Le robot répond à R4 avec ~6 s de retard (non élucidé).

- Repère : l axe Y du robot est inversé par rapport au canvas (`inverser_y: true`, confirmé au banc) ; arrêt du dosage à l arrivée estimée (`decalage_arret_dosage_s`), confirmé efficace.
