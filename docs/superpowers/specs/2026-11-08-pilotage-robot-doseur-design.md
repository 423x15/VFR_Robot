# Design — App pilotage robot + doseur

**Date :** 2026-11-08
**Projet :** VFR_Robot / webapp
**Statut :** brouillon, en attente d'approbation

---

## Intent

Application web pour piloter le robot Janome JR3303N-BC + doseur preeflow eco-PEN
lors de démos clients et tests techniques ViscoTec France.
Deux usages distincts : configuration technicien avant la démo, interface client
simplifiée pendant la démo (iPad donné en main).

---

## Goals

- Mode démo client : dessiner un cordon à main levée sur un canvas tactile iPad →
  robot exécute le tracé + doseur délivre le matériau
- Mode setup technicien : paramétrer Z de dépôt, limites plateau, matériau, vitesse
  une seule fois avant le salon, réglages persistés sur disque
- Mode test opérateur : formes géométriques paramétrables (ligne, cercle, rectangle,
  spirale, sinusoïde) pour qualifier matériaux et recettes
- Feedback visuel temps réel : le tracé se colore pendant l'exécution
- Arrêt d'urgence accessible sur toutes les pages

## Non-goals

- Mode 3D (phase future : import pièce 3D + cordons dessus)
- Multi-matériaux simultanés
- Authentification ou sécurité réseau (LAN local uniquement)
- Gestion des programmes internes du robot (l'app envoie M1 point à point)
- Interface sur PC Windows (iPad uniquement côté client)

## Anti-goals

- Si le client voit des boutons techniques sur la page démo → échec
- Si la page se recharge ou plante en plein milieu d'un cordon → échec
- Over-engineering du frontend (pas de framework JS, pas de build step)

---

## Contraintes

- iPad Safari (iOS), touch events (Pointer Events API)
- FastAPI + vanilla HTML/JS — base existante `webapp/`, à étendre sans changer l'archi
- Pas de base de données → `config.json` sur disque pour les réglages
- Zone de travail physique : 400 × 400 mm
- Backend sur PC Windows, iPad sur même Wi-Fi → `http://192.168.x.x:8000`
- Python 3.10+, dépendances minimales

---

## Architecture

### Pages

| Route | Public | Rôle |
|---|---|---|
| `/` | tous | Accueil avec choix de mode (3 boutons) |
| `/setup` | technicien | Réglages Z, limites, matériau, vitesse |
| `/demo` | client | Canvas dessin + bouton Lancer |
| `/test` | opérateur | Formes paramétrables + pré-remplies |

### Canvas (commun à `/demo` et `/test`)

- Représente le plateau 400 × 400 mm
- Zoom via pinch-to-zoom (Pointer Events) + boutons +/− pour souris
- Pan via glisser-déposer à deux doigts (ou molette)
- Origine (0,0) = coin bas-gauche ou haut-gauche — à décider par le builder
  selon l'origine du robot réel
- Dessin main levée : `pointerdown/pointermove/pointerup`, stocke une liste de
  points `(x_mm, y_mm)` en coordonnées monde
- Conversion pixels → mm : `x_mm = (x_px - pan_x) / zoom * 400 / canvas_width`
- Simplification du tracé : Douglas-Peucker (Python côté backend, tolérance en mm
  paramétrable dans config), pour ne pas envoyer des milliers de M1

### Exécution temps réel (Server-Sent Events)

```
POST /api/trajectoire  →  démarre l'exécution en arrière-plan
GET  /api/events       →  SSE : {"type": "point", "index": 42, "x": 12.5, "y": 30.0}
                                {"type": "fin"}
                                {"type": "erreur", "msg": "..."}
```

Le frontend s'abonne à `/api/events` dès que l'exécution démarre. Chaque point
exécuté déclenche un message EventSource → le canvas colore le segment en vert.

### Endpoints API (nouveaux, en plus de l'existant)

| Méthode | Route | Description |
|---|---|---|
| GET | `/api/config` | Lire config JSON complète |
| PUT | `/api/config` | Sauvegarder config (Z, matériau, vitesse, limites) |
| POST | `/api/trajectoire` | Lancer exécution : `{"points": [[x,y], ...]}` |
| POST | `/api/stop` | Arrêt d'urgence (robot + doseur) |
| GET | `/api/statut` | Statut robot + doseur (polling 500 ms) |
| GET | `/api/events` | SSE flux d'exécution |

### Config persistée (`webapp/config.json`)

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

### Mode test — formes pré-remplies

| Forme | Paramètres |
|---|---|
| Ligne droite | longueur (mm), angle (°), point de départ (x,y) |
| Rectangle | largeur, hauteur, point de départ |
| Cercle | centre (x,y), rayon (mm) |
| Spirale | centre, rayon min, rayon max, pas radial |
| Sinusoïde | longueur (mm), amplitude (mm), fréquence (cycles/mm) |

Chaque forme génère une liste de points (mm) → même pipeline que le dessin main levée.

### Service robot (webapp/services/robot.py)

Remplace le stub actuel. Wrappera `JanomeEthernet` (déjà dans `banc-dosage/banc/`) :

```python
class ServiceRobot:
    def __init__(self, ip: str | None = None, sim: bool = False): ...
    def executer_chemin(self, points: list[tuple[float,float]], z_mm: float,
                        vitesse_mm_s: float, callback) -> None: ...
    def arret_urgence(self) -> None: ...
```

Le `callback(index, x, y)` est appelé après chaque M1 → alimente le SSE.

### Séquence d'un cordon (backend)

1. Recevoir `POST /api/trajectoire` avec liste de points (x,y en mm)
2. Appliquer Douglas-Peucker (tolérance config)
3. Pour chaque point :
   a. `robot.aller_a(x, y, z_depot)` — bloquant, attend M1 terminé
   b. Si premier point : ouvrir le doseur (relay ON début / OFF fin de trajectoire)
   c. `callback(index, x, y)` → SSE
4. Fin : fermer doseur, retrait, retour home optionnel

**Note doseur continu :** cordon à vitesse constante d'abord (ON au début, OFF
à la fin). Vérifier que `banc/relay_d.py` expose un `on()` / `off()` direct.

---

## Laissé au builder

- Choix de l'origine du canvas (haut-gauche vs bas-gauche) selon l'origine robot
- Implémentation Douglas-Peucker (Python, maison ou scipy)
- Design visuel (couleurs, layout) — sobre, professionnel, lisible sur iPad
- Gestion de la concurrence FastAPI (un seul cordon à la fois, verrou côté service)
- Vérifier que `banc/relay_d.py` expose un `on()` / `off()` direct (sinon ajouter)
