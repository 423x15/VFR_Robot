"""Vérification d'une recette SANS rien exécuter : plateau, tensions, vitesses, durées, garde-fou de débit.

N'appelle pas `valider_projet` (qui importe le service robot, interdit au MCP) : les mêmes limites sont refaites ici.
"""
from __future__ import annotations

import math

from serveur_mcp import debit, formes
from serveur_mcp.erreurs import ErreurMCP
from services import recettes

VITESSE_MAX_MM_S = 100.0              # = services.robot.VITESSE_MAX_MM_S (un test détecte toute dérive)
VITESSE_MIN_MM_S = 1.0
DUREE_POINT_MIN_S, DUREE_POINT_MAX_S = 0.1, 60.0     # = services.trajectoire (un test détecte toute dérive)


def _fini(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _tensions_du_profil(p: dict) -> list[float]:
    t = p.get("type")
    if t == "rampe":
        return [p.get("debut_v"), p.get("fin_v")]
    if t == "sinus":
        return [p.get("min_v"), p.get("max_v")]
    if t == "perso":
        return [n[1] for n in p.get("noeuds", [])]
    if t == "constant":
        return [p.get("debit_v")]
    return []                          # « peinture » et inconnus : non vérifiés ici


def _hors_bornes(valeurs) -> bool:
    return any(not (_fini(v) and 0 <= v <= 10) for v in valeurs)


def sur_la_piece(element: dict, posee: dict) -> bool:
    """L'élément est-il tout entier dans l'empreinte de la pièce posée (à 0,5 mm près) ?"""
    pose, coins = posee["pose"], posee["empreinte"]
    demi_l, demi_p = max(abs(c[0]) for c in coins) + 0.5, max(abs(c[1]) for c in coins) + 0.5
    a = math.radians(pose["angle_deg"])
    cos, sin = math.cos(a), math.sin(a)
    pts = [[element["x"], element["y"]]] if element.get("type") == "point" else element.get("chemin") or []
    return bool(pts) and all(abs((u - pose["u"]) * cos + (v - pose["v"]) * sin) <= demi_l
                             and abs(-(u - pose["u"]) * sin + (v - pose["v"]) * cos) <= demi_p for u, v in pts)


def _hors_de_la_piece(recette: dict) -> list[str]:
    """Éléments qui sortent de l'empreinte de la pièce posée (avertissement : on peut vouloir doser à côté)."""
    try:
        return [f"element {k}: goes outside the part." for k, e in enumerate(recette.get("elements") or [], start=1)
                if not sur_la_piece(e, recette["piece"])]
    except (KeyError, TypeError, ValueError, IndexError):          # pas de pièce, ou pièce d'une ancienne forme
        return []


def verifier(recette: dict, cfg: dict) -> dict:
    erreurs: list[str] = []
    avertissements: list[str] = []
    elements = recette.get("elements") or []
    reglages = recette.get("reglages") or {}
    calib = cfg.get("calibration") or {}
    largeur, profondeur = calib.get("largeur_mm"), calib.get("profondeur_mm")
    if not elements:
        avertissements.append("The recipe has no element yet.")
    if not (_fini(largeur) and _fini(profondeur)):
        avertissements.append("The table is not calibrated: positions were not checked against the table.")
        largeur = profondeur = None
    if _hors_bornes([reglages.get("debit_v", 0)]):
        erreurs.append("Setting “debit_v” must be between 0 and 10 V.")
    doseur = cfg.get("doseur") or {}
    diametre = recette.get("diametre_cordon_mm")
    for k, e in enumerate(elements, start=1):
        pre = f"element {k}: "
        if e.get("type") == "point":
            pts = [[e.get("x"), e.get("y")]]
            duree = e.get("duree_s") if e.get("duree_s") is not None else reglages.get("duree_point_s")
            if not (_fini(duree) and DUREE_POINT_MIN_S <= duree <= DUREE_POINT_MAX_S):
                erreurs.append(pre + f"dot duration out of limits ({DUREE_POINT_MIN_S} to {DUREE_POINT_MAX_S:g} s).")
            if e.get("debit_v") is not None and _hors_bornes([e["debit_v"]]):
                erreurs.append(pre + "flow out of limits (0 to 10 V).")
        else:
            pts = e.get("chemin") or []
            p = e.get("profil")
            if isinstance(p, dict) and _hors_bornes(_tensions_du_profil(p)):
                erreurs.append(pre + "flow profile out of limits (0 to 10 V).")
            v = e.get("vitesse_mm_s") if e.get("vitesse_mm_s") is not None else reglages.get("vitesse_mm_s")
            reelle = None                      # vitesse à laquelle le cordon tournera vraiment
            if not (_fini(v) and VITESSE_MIN_MM_S <= v <= VITESSE_MAX_MM_S):
                erreurs.append(pre + f"speed out of limits ({VITESSE_MIN_MM_S:g} to {VITESSE_MAX_MM_S:g} mm/s).")
            else:
                # L'Atelier fait tourner tout cordon à la vitesse du Bench, quelle que soit celle de la recette ou de l'élément.
                banc = cfg.get("vitesse_avance_mm_s")
                reelle = banc if _fini(banc) and banc > 0 else v
                if reelle != v:
                    avertissements.append(pre + f"the Workshop runs every bead at the Bench speed ({reelle:g} mm/s), not at {v:g} mm/s.")
            if reelle is not None and _fini(diametre) and doseur.get("debit_max_ml_min") is not None:
                try:
                    est = debit.estimer_tension(diametre, reelle, doseur)
                    avertissements += [pre + "(estimate) " + a for a in est["avertissements"]]
                except ErreurMCP as exc:
                    avertissements.append(pre + str(exc))
        if e.get("remplissage"):
            try:
                raison = formes.raison_non_remplissable(e, e["remplissage"])
            except (KeyError, TypeError, ValueError):
                raison = "unreadable fill settings."
            if raison:
                erreurs.append(pre + raison + " Only the outline would be dosed.")
            avertissements.append(pre + "the estimated duration does not include the fill lines: check the fill in the Workshop.")
        if largeur is not None:
            hors = [i + 1 for i, q in enumerate(pts)
                    if not (_fini(q[0]) and _fini(q[1]) and 0 <= q[0] <= largeur and 0 <= q[1] <= profondeur)]
            if hors:
                erreurs.append(pre + f"{'point' if e.get('type') == 'point' else 'path point(s) n° ' + ', '.join(map(str, hors[:5]))} "
                                     f"outside the table ({largeur:g} × {profondeur:g} mm).")
    avertissements += _hors_de_la_piece(recette)
    try:
        duree_s = recettes.resume({**recette, "elements": elements})["duree_s"]
    except Exception:                  # noqa: BLE001 — une recette bancale se signale par ses erreurs, pas par une exception
        duree_s = 0.0
    return {"ok": not erreurs, "erreurs": erreurs, "avertissements": avertissements, "duree_s": duree_s}
