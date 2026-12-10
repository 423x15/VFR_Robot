"""Lecture et écriture de la configuration webapp (config.json)."""
from __future__ import annotations

import json
from pathlib import Path

_DEFAUTS: dict = {
    "robot_ip": "192.168.200.180",
    "z_depot_mm": 5.0,
    # Hauteur de déplacement entre deux éléments (mm). Sur ce robot Z+ fait DESCENDRE la pointe : elle doit être
    # strictement plus petite que z_depot_mm (vérifié à chaque PUT /api/config).
    "z_deplacement_mm": 0.0,
    # Hauteurs par défaut de l'Atelier (mm), au-dessus de la surface : plateau (zéro mesuré), épaisseur ou pièce STL.
    "hauteur_depot_mm": 5.0,
    "hauteur_deplacement_mm": 20.0,
    "vitesse_avance_mm_s": 50.0,
    "vitesse_approche_mm_s": 30.0,
    "pre_dosage_s": 0.2,
    "inverser_x": False,
    "inverser_y": True,
    "decalage_arret_dosage_s": 0.0,
    # Forme de l'aiguille (services/aiguille.py) ; None = jamais saisie : aucun lancement sur pièce.
    "aiguille": None,
    "limites": {"x_min": 0, "x_max": 400, "y_min": 0, "y_max": 400},
    "simplification_tolerance_mm": 0.8,
    # t_R du suck-back du contrôleur (s) = quantité de retour / vitesse de retour x 60 (réglage « SUCK-BACK » du
    # contrôleur). Aucun dosage n'est relancé avant 150 ms + t_R après la fin du précédent (services/doseur.py).
    "suckback_t_r_s": 0.25,
    # Course du JR3303N-BC annoncée par le manuel (à vérifier au banc) ; limites d'un déplacement manuel ou d'un tracé.
    "limites_robot": {"x": [0, 300], "y": [0, 320], "z": [0, 100]},
    # Calibration du plateau (services/calibration.py) ; None = ancien comportement (miroirs inverser_x/y).
    "calibration": None,
    # Touches du pilotage manuel (page manuel.html). Échap est réservée à l'arrêt et ne figure jamais ici.
    # axe/sens : repère du robot (X, Y, Z ; sens +1/-1) ; sens physique à confirmer au banc.
    "touches": [
        {"touche": "ArrowRight", "action": "robot_continu", "params": {"axe": "Y", "sens": 1}},
        {"touche": "ArrowLeft", "action": "robot_continu", "params": {"axe": "Y", "sens": -1}},
        {"touche": "ArrowUp", "action": "robot_continu", "params": {"axe": "X", "sens": -1}},
        {"touche": "ArrowDown", "action": "robot_continu", "params": {"axe": "X", "sens": 1}},
        {"touche": "PageUp", "action": "robot_continu", "params": {"axe": "Z", "sens": -1}},
        {"touche": "PageDown", "action": "robot_continu", "params": {"axe": "Z", "sens": 1}},
        {"touche": "BracketRight", "action": "niveau_suivant", "params": {}},
        {"touche": "BracketLeft", "action": "pas_suivant", "params": {}},
        {"touche": "Space", "action": "doseur_maintenu", "params": {"tension_v": 6.0}},
        {"touche": "KeyR", "action": "doseur_retrait", "params": {}},
        {"touche": "KeyS", "action": "dosage_start", "params": {}},
        {"touche": "KeyT", "action": "dosage_stop", "params": {}},
        {"touche": "Equal", "action": "debit_plus", "params": {}},
        {"touche": "Minus", "action": "debit_moins", "params": {}},
    ],
    # Débit volumique du doseur (ml/min) : maximum à 10 V et minimum régulé de la fiche du stylo ; None = jamais réglé
    # (le serveur MCP n'estime alors aucune tension de débit). Se règle dans config.json pour l'instant.
    "doseur": {"debit_max_ml_min": None, "debit_min_ml_min": None},
    # Rampe de débit à la jonction des formes fermées (Bench › Seam ramp) : longueur automatique du recouvrement et
    # courbure (-4 à +4 ; positive = plus de matière).
    "jonction": {"longueur_mm": 30, "courbure": 0},
    "materiau": {
        "nom": "materiau test",
        "viscosite_mPas": 1000,
        "densite_g_cm3": 1.2,
        "tension_debit_V": 5.0,
        "duree_retrait_s": 0.07,
        "pause_avant_retrait_s": 0.07,
    },
}

_CHEMIN_DEFAUT = Path(__file__).parent.parent / "config.json"


def _fusionner(base: dict, surcharge: dict) -> dict:
    result = dict(base)
    for k, v in surcharge.items():
        if k in result and isinstance(result[k], dict) and isinstance(v, dict):
            result[k] = {**result[k], **v}
        else:
            result[k] = v
    return result


def read_config(path: Path | None = None) -> dict:
    """Lit config.json. Si absent ou clés manquantes, complète avec les défauts."""
    p = Path(path) if path is not None else _CHEMIN_DEFAUT
    if not p.exists():
        return dict(_DEFAUTS)
    data = json.loads(p.read_text(encoding="utf-8"))
    return _fusionner(_DEFAUTS, data)


def write_config(data: dict, path: Path | None = None) -> None:
    """Écrit data dans config.json (JSON indenté 2 espaces)."""
    p = Path(path) if path is not None else _CHEMIN_DEFAUT
    p.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
