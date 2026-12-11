"""Déplacer, agrandir ou centrer un dessin (tout ou une partie) sans le redessiner.

Similitude : échelle uniforme `k` autour du centre `c` de la boîte de la sélection, puis décalage `d` : T(p) = c + k·(p − c) + d.
Les chemins, les paramètres des formes (centre, rayon, points clés…) et l'image de fond sont transformés ensemble, de sorte
que les éléments restent modifiables dans l'Atelier. Tout ou rien : un résultat hors plateau est refusé.
"""
from __future__ import annotations

import math

from serveur_mcp import formes, outils
from serveur_mcp.erreurs import ErreurMCP
from serveur_mcp.images import _plateau
from services import recettes

ECHELLE_MIN, ECHELLE_MAX = 0.05, 20.0
_LONGUEURS = ("rayon", "longueur", "amplitude", "largeur", "hauteur")      # params à multiplier par l'échelle
_DECIMALES = 4
_REFUS_PIECE = ("This recipe has a part: use placer_piece to move it (the beads on it follow). "
                "Moving or scaling a drawing together with a part is not supported.")


def _points(e: dict) -> list:
    return [[e["x"], e["y"]]] if e.get("type") == "point" else e.get("chemin") or []


def _boite(points: list) -> list[float]:
    us, vs = [p[0] for p in points], [p[1] for p in points]
    return [min(us), min(vs), max(us), max(vs)]


def _dans(p, poly) -> bool:
    """Point dans un polygone (règle pair-impair), comme `dedans` de l'Atelier."""
    c = False
    for i in range(len(poly)):
        (xi, yi), (xj, yj) = poly[i], poly[i - 1]
        if (yi > p[1]) != (yj > p[1]) and p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi:
            c = not c
    return c


def _trous_separes(tous: list[dict], ids: set) -> str | None:
    """Une forme remplie et un trou (forme fermée posée dedans) doivent bouger ensemble : sinon le trou ne coupe plus le fond."""
    for f in tous:
        if not (f.get("remplissage") and formes.est_fermee(f)):
            continue
        for h in tous:
            if h is f or not formes.est_fermee(h) or not h["chemin"]:
                continue
            if (f.get("id") in ids) != (h.get("id") in ids) and _dans(h["chemin"][0], f["chemin"]):
                return (f"Element {h.get('id')} is a hole in the filled shape {f.get('id')}: move or scale them together "
                        f"(add {h.get('id') if f.get('id') in ids else f.get('id')} to “elements”).")
    return None


def _avertissements(avant: list[dict], apres: dict, k: float) -> list[str]:
    """Ce qu'un changement d'échelle laisse tel quel (réglages de procédé) ou casse (forme presque fermée)."""
    notes = []
    if k != 1:
        lies = [e["id"] for e in avant if e.get("recouvrement_mm") is not None]
        if lies:
            notes.append(f"Seam overlap kept at its length in mm on {', '.join(lies)}: check it.")
        remplies = [e["id"] for e in avant if e.get("remplissage")]
        if remplies:
            notes.append(f"Fill spacing unchanged on {', '.join(remplies)}: a smaller shape may be too small to fill.")
        for e in avant:
            if e.get("type") == "cordon" and formes.est_fermee(e) != formes.est_fermee(apres[e["id"]]):
                notes.append(f"{e['id']} was {'closed' if formes.est_fermee(e) else 'open'} and now is "
                             f"{'closed' if formes.est_fermee(apres[e['id']]) else 'open'}: its ends are almost touching, close it exactly.")
    return notes


def _element(e: dict, T, k: float) -> dict:
    """L'élément transformé : chemin, paramètres et profil de débit en longueur."""
    arrondi = lambda x: round(x, _DECIMALES)                           # noqa: E731
    if e["type"] == "point":
        x, y = T([e["x"], e["y"]])
        return {**e, "x": x, "y": y}
    params = dict(e.get("params") or {})
    if isinstance(params.get("centre"), list):
        params["centre"] = T(params["centre"])
    for cle in _LONGUEURS:
        if isinstance(params.get(cle), (int, float)) and not isinstance(params[cle], bool):
            params[cle] = arrondi(params[cle] * k)
    if isinstance(params.get("points_cles"), list):
        params["points_cles"] = [{**p, "u": T([p["u"], p["v"]])[0], "v": T([p["u"], p["v"]])[1],
                                  "rayon_mm": arrondi(p.get("rayon_mm", 0) * k)} for p in params["points_cles"]]
    nouveau = {**e, "chemin": [T(p) for p in e["chemin"]], "params": params}
    profil = e.get("profil")
    if isinstance(profil, dict) and profil.get("type") == "sinus":
        periode = profil["periode_mm"] * k
        if not formes.PERIODE_MIN_MM <= periode <= formes.PERIODE_MAX_MM:
            raise ErreurMCP(f"The sine flow period of {e.get('id')} would become {periode:g} mm: it must stay between "
                            f"{formes.PERIODE_MIN_MM:g} and {formes.PERIODE_MAX_MM:g} mm.")
        nouveau["profil"] = {**profil, "periode_mm": arrondi(periode)}
    return nouveau


def transformer_dessin(ctx, id_: str, decalage_u: float = 0, decalage_v: float = 0, echelle: float = 1,
                       centrer: bool = False, elements: list[str] | None = None) -> dict:
    """Échelle `echelle` autour du centre de la sélection, puis décalage (ou `centrer` sur le plateau). `elements` = ids
    (tout le dessin par défaut, l'image de fond suit alors)."""
    k = formes._borne(echelle, "echelle", ECHELLE_MIN, ECHELLE_MAX)
    du, dv = formes._nombre(decalage_u, "decalage_u"), formes._nombre(decalage_v, "decalage_v")
    if centrer and (du or dv):
        raise ErreurMCP("“centrer” cannot be combined with decalage_u / decalage_v.")
    if elements is not None and not (isinstance(elements, list) and elements and all(isinstance(x, str) for x in elements)):
        raise ErreurMCP("“elements” must list at least one element id (omit it to move the whole drawing).")
    plateau = _plateau(ctx)
    if centrer and not plateau:
        raise ErreurMCP("The table is not calibrated: “centrer” needs its size.")
    try:
        courante = recettes.lire(id_, ctx.dossier)
    except recettes.ErreurRecette as e:
        raise ErreurMCP(str(e)) from None
    if courante.get("piece"):
        raise ErreurMCP(_REFUS_PIECE)
    for x in elements or []:
        if not any(e.get("id") == x for e in courante["elements"]):
            raise ErreurMCP(f"Element “{x}” not found in this recipe.")
    if not centrer and k == 1 and not du and not dv:
        return {"id": id_, "version": courante["version"], "nb_transformes": 0, "ids": [], "echelle": 1, "decalage": [0, 0],
                "image_deplacee": False, "avertissements": [], "message": "Nothing to do: scale 1 and no offset."}
    resultat: dict = {}

    def transformer(corps: dict) -> dict:
        if corps.get("piece"):                                      # relu sous le verrou : une pièce a pu être posée entre-temps
            raise ErreurMCP(_REFUS_PIECE)
        tous = corps["elements"]
        if any(not e.get("id") for e in tous):
            raise ErreurMCP("An element has no id: open the recipe in the Workshop and save it again.")
        choisis = [e for e in tous] if elements is None else []
        if elements is not None:
            for x in dict.fromkeys(elements):
                e = next((e for e in tous if e.get("id") == x), None)
                if e is None:
                    raise ErreurMCP(f"Element “{x}” not found in this recipe.")
                choisis.append(e)
        if not choisis:
            raise ErreurMCP("The recipe has no element to transform.")
        u0, v0, u1, v1 = _boite([p for e in choisis for p in _points(e)])
        cu, cv = (u0 + u1) / 2, (v0 + v1) / 2
        d = (plateau[0] / 2 - cu, plateau[1] / 2 - cv) if centrer else (du, dv)
        T = lambda p: [round(cu + k * (p[0] - cu) + d[0], _DECIMALES), round(cv + k * (p[1] - cv) + d[1], _DECIMALES)]  # noqa: E731
        ids = {e["id"] for e in choisis}
        if (refus := _trous_separes(tous, ids)):
            raise ErreurMCP(refus)
        nouveaux = {e["id"]: _element(e, T, k) for e in choisis}
        pts = [p for e in nouveaux.values() for p in _points(e)]
        if any(abs(c) > recettes.COORD_MAX for p in pts for c in p):
            raise ErreurMCP(f"The result is out of reach (±{recettes.COORD_MAX:g} mm).")
        if plateau and any(not (-1e-6 <= a <= plateau[0] + 1e-6 and -1e-6 <= b <= plateau[1] + 1e-6) for a, b in pts):
            raise ErreurMCP(f"The result would go outside the table ({plateau[0]:g} × {plateau[1]:g} mm): "
                            "use a smaller scale or another offset.")
        corps["elements"] = [nouveaux.get(e["id"], e) if e.get("id") in ids else e for e in tous]
        fond = corps.get("image_fond")
        resultat["image"] = bool(elements is None and fond)
        if resultat["image"]:
            u, v = T([fond["u"], fond["v"]])
            corps["image_fond"] = {**fond, "u": u, "v": v, "largeur_mm": round(fond["largeur_mm"] * k, _DECIMALES)}
        resultat["notes"] = _avertissements(choisis, nouveaux, k)
        resultat.update(ids=[e["id"] for e in choisis], decalage=[round(d[0], _DECIMALES), round(d[1], _DECIMALES)],
                        cadre=_boite(pts))
        return corps
    with outils._erreurs():
        r = recettes.mettre_a_jour(id_, transformer, ctx.dossier)
    return {"id": r["id"], "version": r["version"], "nb_transformes": len(resultat["ids"]), "ids": resultat["ids"],
            "echelle": k, "decalage": resultat["decalage"], "cadre_mm": resultat["cadre"],
            "image_deplacee": resultat["image"], "avertissements": resultat["notes"],
            "message": "Done. Check it with apercu_recette."}
