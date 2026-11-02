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
- Le service robot ne fait rien tant que les manuels Janome ne sont pas disponibles.
- Port par défaut : 8000. Le port série se passe en variable d'environnement ou config.
