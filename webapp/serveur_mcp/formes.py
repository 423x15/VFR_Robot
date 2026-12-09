"""Générateurs de formes et d'éléments de l'Atelier, côté Python.

Reproduit la géométrie de `front/js/pages/atelier/formes.js` (cercle, spirale, sinusoïde) et de `courbe.js` pour un
rectangle à coins vifs, ainsi que la forme des éléments de `modele.js` : un élément généré ici se rouvre dans l'Atelier
et garde ses poignées. Repère du plateau : [u, v] en mm. Refuse les formes dégénérées (jamais de NaN dans une recette).
"""
from __future__ import annotations

import math

from serveur_mcp.erreurs import ErreurMCP
from services.recettes import COORD_MAX

SEGMENTS_CERCLE = 64                 # comme formes.js
POINTS_PAR_PERIODE = 40
RAYON_MAX_MM = 500.0
TOURS_MAX = 20
PERIODES_MAX = 50
AMPLITUDE_MAX_MM = 100.0
VITESSE_MIN_MM_S, VITESSE_MAX_MM_S = 1.0, 100.0
HAUTEUR_MIN_MM, HAUTEUR_MAX_MM = 0.2, 100.0
DUREE_POINT_MIN_S, DUREE_POINT_MAX_S = 0.1, 60.0     # = services.trajectoire (le relais travaille au dixième de seconde)
PERIODE_MIN_MM, PERIODE_MAX_MM = 1.0, 1000.0
FORMES = ("ligne", "rectangle", "cercle", "spirale", "sinusoide", "polyligne", "point")
ECART_MIN_MM, ECART_MAX_MM, ECART_DEFAUT_MM = 1.0, 20.0, 2.0     # = remplissage.js
FERMETURE_MM = 0.5                                              # = remplissage.js
_EPS = 1e-9


def _nombre(v, nom: str) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise ErreurMCP(f"“{nom}” must be a finite number.")
    return float(v)


def _borne(v, nom: str, bas: float, haut: float) -> float:
    n = _nombre(v, nom)
    if not (bas <= n <= haut):
        raise ErreurMCP(f"“{nom}” must be between {bas:g} and {haut:g}.")
    return n


def _positif(v, nom: str, maxi: float) -> float:
    n = _nombre(v, nom)
    if not (n > _EPS):
        raise ErreurMCP(f"“{nom}” must be greater than 0.")
    if n > maxi:
        raise ErreurMCP(f"“{nom}” must not exceed {maxi:g}.")
    return n


def _pt(p, nom: str) -> list[float]:
    if not isinstance(p, (list, tuple)) or len(p) != 2:
        raise ErreurMCP(f"“{nom}” must be a point [u, v] in mm.")
    u, v = _nombre(p[0], nom), _nombre(p[1], nom)
    if abs(u) > COORD_MAX or abs(v) > COORD_MAX:
        raise ErreurMCP(f"“{nom}” is out of reach (±{COORD_MAX:g} mm).")
    return [u, v]


# ---- chemins -------------------------------------------------------------------------------------------------------

def chemin_ligne(p0, p1) -> list[list[float]]:
    a, b = _pt(p0, "start"), _pt(p1, "end")
    if math.dist(a, b) <= _EPS:
        raise ErreurMCP("A line needs two different points.")
    return [a, b]


def chemin_rectangle(coin, largeur_mm, profondeur_mm) -> list[list[float]]:
    """Contour fermé à coins vifs, échantillonné tous les mm (premier point = dernier), comme `echantillonnerCourbe`."""
    return _echantillonner_ferme(_coins_rectangle(coin, largeur_mm, profondeur_mm))


def _coins_rectangle(coin, largeur_mm, profondeur_mm) -> list[list[float]]:
    u, v = _pt(coin, "corner")
    w, d = _positif(largeur_mm, "width_mm", 2 * COORD_MAX), _positif(profondeur_mm, "depth_mm", 2 * COORD_MAX)
    return [[u, v], [u + w, v], [u + w, v + d], [u, v + d]]


def _echantillonner_ferme(coins) -> list[list[float]]:
    sortie: list[list[float]] = []
    for i, a in enumerate(coins):
        b = coins[(i + 1) % len(coins)]
        n = max(1, math.ceil(math.dist(a, b)))
        for k in range(0 if i == 0 else 1, n + 1):
            t = k / n
            sortie.append([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    return sortie


def chemin_cercle(centre, rayon_mm) -> list[list[float]]:
    c, r = _pt(centre, "center"), _positif(rayon_mm, "radius_mm", RAYON_MAX_MM)
    chemin = []
    for i in range(SEGMENTS_CERCLE + 1):
        a = 2 * math.pi * i / SEGMENTS_CERCLE - math.pi / 2          # départ en haut
        chemin.append([c[0] + r * math.cos(a), c[1] + r * math.sin(a)])
    return chemin


def chemin_spirale(centre, rayon_mm, tours) -> list[list[float]]:
    c, r = _pt(centre, "center"), _positif(rayon_mm, "radius_mm", RAYON_MAX_MM)
    t_ = _positif(tours, "turns", TOURS_MAX)
    n = max(SEGMENTS_CERCLE, math.ceil(t_ * SEGMENTS_CERCLE))
    chemin = []
    for i in range(n + 1):
        t = i / n
        a = 2 * math.pi * t_ * t
        chemin.append([c[0] + r * t * math.cos(a), c[1] + r * t * math.sin(a)])
    return chemin


def chemin_sinusoide(p0, p1, amplitude_mm, periodes) -> list[list[float]]:
    a, b = _pt(p0, "start"), _pt(p1, "end")
    amp = _borne(amplitude_mm, "amplitude_mm", 0, AMPLITUDE_MAX_MM)
    per = _nombre(periodes, "periods")
    if per != int(per) or not (1 <= per <= PERIODES_MAX):
        raise ErreurMCP(f"“periods” must be a whole number between 1 and {PERIODES_MAX}.")
    per = int(per)
    dx, dy = b[0] - a[0], b[1] - a[1]
    l = math.hypot(dx, dy)
    if l <= _EPS:
        raise ErreurMCP("A sine wave needs two different end points.")
    ex, ey = dx / l, dy / l
    n = per * POINTS_PAR_PERIODE
    chemin = []
    for i in range(n + 1):
        t = i / n
        d = amp * math.sin(2 * math.pi * per * t)
        chemin.append([a[0] + dx * t - ey * d, a[1] + dy * t + ex * d])
    return chemin


# ---- profils de débit ----------------------------------------------------------------------------------------------

def _tension(v, nom: str) -> float:
    return _borne(v, nom, 0.0, 10.0)


def profil(type_: str, **kw) -> dict:
    """Profil de débit d'un cordon (même schéma que `profils.js`). Tensions 0–10 V ; refuse les valeurs hors bornes."""
    champs = {"constant": ("debit_v",), "rampe": ("debut_v", "fin_v"), "sinus": ("min_v", "max_v", "periode_mm"),
              "perso": ("noeuds",)}
    if type_ not in champs:
        raise ErreurMCP("Unknown flow profile: use constant, rampe, sinus or perso.")
    manquants = [c for c in champs[type_] if c not in kw]
    inconnus = [c for c in kw if c not in champs[type_]]
    if manquants or inconnus:
        raise ErreurMCP(f"Profile “{type_}” takes exactly: {', '.join(champs[type_])}.")
    if type_ == "constant":
        return {"type": "constant", "debit_v": _tension(kw["debit_v"], "debit_v")}
    if type_ == "rampe":
        return {"type": "rampe", "debut_v": _tension(kw["debut_v"], "debut_v"), "fin_v": _tension(kw["fin_v"], "fin_v")}
    if type_ == "sinus":
        return {"type": "sinus", "min_v": _tension(kw["min_v"], "min_v"), "max_v": _tension(kw["max_v"], "max_v"),
                "periode_mm": _borne(kw["periode_mm"], "periode_mm", PERIODE_MIN_MM, PERIODE_MAX_MM)}
    noeuds = kw["noeuds"]
    if not (isinstance(noeuds, (list, tuple)) and len(noeuds) >= 2):
        raise ErreurMCP("A custom profile needs at least 2 nodes [fraction, volts].")
    sortie, precedent = [], -1.0
    for n in noeuds:
        if not (isinstance(n, (list, tuple)) and len(n) == 2):
            raise ErreurMCP("Each node must be [fraction, volts].")
        f = _borne(n[0], "node fraction", 0.0, 1.0)
        if f < precedent:
            raise ErreurMCP("Node fractions must be in increasing order.")
        precedent = f
        sortie.append([f, _tension(n[1], "node volts")])
    return {"type": "perso", "noeuds": sortie}


def _profil_depuis_dict(p: dict) -> dict:
    if not isinstance(p, dict) or "type" not in p:
        raise ErreurMCP("A flow profile is an object with a “type”.")
    return profil(p["type"], **{k: v for k, v in p.items() if k != "type"})


# ---- remplissage ---------------------------------------------------------------------------------------------------

def est_fermee(e: dict) -> bool:
    """Même règle que `estFerme` (remplissage.js) : seules ces formes peuvent être remplies."""
    chemin = e.get("chemin") or []
    if e.get("type") != "cordon" or len(chemin) < 2:
        return False
    if e.get("forme") == "cercle":
        return True
    if e.get("forme") == "courbe":
        return bool((e.get("params") or {}).get("ferme"))
    return len(chemin) >= 4 and math.dist(chemin[0], chemin[-1]) <= FERMETURE_MM


def remplissage(actuel: dict | None, ecart_mm=None, angle_deg=None, contour=None) -> dict:
    """Réglages de remplissage stockés sur l'élément ; `None` = garder l'existant, sinon la valeur par défaut de l'Atelier.
    Les passes elles-mêmes sont calculées par l'Atelier."""
    r = actuel or {"ecart_mm": ECART_DEFAUT_MM, "angle_deg": 0.0, "contour": True}
    return {"motif": "zigzag",
            "ecart_mm": _borne(r.get("ecart_mm") if ecart_mm is None else ecart_mm, "ecart_mm", ECART_MIN_MM, ECART_MAX_MM),
            "angle_deg": _nombre(r.get("angle_deg") if angle_deg is None else angle_deg, "angle_deg") % 180,
            "contour": bool(r.get("contour", True) if contour is None else contour)}


def _se_croise(poly) -> bool:
    def cote(a, b, c):
        o = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        return 1 if o > 1e-12 else -1 if o < -1e-12 else 0
    n = len(poly)
    for i in range(n):
        a, b = poly[i], poly[(i + 1) % n]
        for j in range(i + 2, n - 1 if i == 0 else n):
            c, d = poly[j], poly[(j + 1) % n]
            if cote(a, b, c) * cote(a, b, d) < 0 and cote(c, d, a) * cote(c, d, b) < 0:
                return True
    return False


def raison_non_remplissable(e: dict, r: dict) -> str | None:
    """Pourquoi l'Atelier ne saurait pas remplir cette forme (il ne doserait alors que le contour), ou None.
    Reprend les refus de remplissage.js ; la taille est une condition nécessaire, pas le calcul complet des passes."""
    poly: list = []
    for q in e["chemin"]:
        if not poly or math.dist(q, poly[-1]) > 1e-9:
            poly.append(q)
    while len(poly) > 2 and math.dist(poly[0], poly[-1]) <= FERMETURE_MM:
        poly.pop()
    if len(poly) >= 3 and _se_croise(poly):
        return "This shape crosses itself: it cannot be filled."
    a = math.radians(r.get("angle_deg", 0))
    xs = [u * math.cos(a) + v * math.sin(a) for u, v in poly]
    ys = [-u * math.sin(a) + v * math.cos(a) for u, v in poly]
    marge = r.get("ecart_mm", ECART_DEFAUT_MM) * (1 if r.get("contour", True) else 0.5)
    if len(poly) < 3 or max(ys) - min(ys) < 2 * marge - 1e-9 or max(xs) - min(xs) < 2 * marge + 0.5:
        return "Too small to fill at this spacing: use a smaller ecart_mm or a bigger shape."
    return None


# ---- éléments ------------------------------------------------------------------------------------------------------

def valider_reglages_cordon(profil_, vitesse_mm_s, hauteur_mm) -> tuple:
    """(profil, vitesse, hauteur) validés ; `None` = hérité de la recette."""
    return (_profil_depuis_dict(profil_) if profil_ is not None else None,
            _borne(vitesse_mm_s, "vitesse_mm_s", VITESSE_MIN_MM_S, VITESSE_MAX_MM_S) if vitesse_mm_s is not None else None,
            _borne(hauteur_mm, "hauteur_mm", HAUTEUR_MIN_MM, HAUTEUR_MAX_MM) if hauteur_mm is not None else None)


def _cordon(id_, forme, chemin, params, profil_, vitesse_mm_s, hauteur_mm) -> dict:
    p, v, h = valider_reglages_cordon(profil_, vitesse_mm_s, hauteur_mm)
    return {"id": id_, "type": "cordon", "forme": forme, "params": params, "chemin": chemin,
            "profil": p, "vitesse_mm_s": v, "hauteur_mm": h}


def _exiger(params, *cles) -> None:
    if not isinstance(params, dict):
        raise ErreurMCP("“params” must be an object.")
    manquants = [c for c in cles if c not in params]
    if manquants:
        raise ErreurMCP(f"Missing parameter(s): {', '.join(manquants)}.")


def construire_element(forme: str, params: dict, id_: str, profil_: dict | None = None,
                       vitesse_mm_s: float | None = None, hauteur_mm: float | None = None) -> dict:
    """Élément de l'Atelier (cordon ou point). `params` par forme : voir `decrire_format_recette`."""
    if forme not in FORMES:
        raise ErreurMCP(f"Unknown shape “{forme}”: use {', '.join(FORMES)}.")
    reglages = (profil_, vitesse_mm_s, hauteur_mm)
    if forme == "point":
        _exiger(params, "x", "y")
        x, y = _pt([params["x"], params["y"]], "point")
        duree, debit = params.get("duree_s"), params.get("debit_v")
        return {"id": id_, "type": "point", "x": x, "y": y,
                "duree_s": _borne(duree, "duree_s", DUREE_POINT_MIN_S, DUREE_POINT_MAX_S) if duree is not None else None,
                "debit_v": _tension(debit, "debit_v") if debit is not None else None}
    if forme == "ligne":
        _exiger(params, "debut", "fin")
        chemin = chemin_ligne(params["debut"], params["fin"])
        return _cordon(id_, "ligne", chemin, {"longueur": math.dist(*chemin)}, *reglages)
    if forme == "rectangle":
        _exiger(params, "coin", "largeur_mm", "profondeur_mm")
        coins = _coins_rectangle(params["coin"], params["largeur_mm"], params["profondeur_mm"])
        cles = [{"u": u, "v": v, "rayon_mm": 0} for u, v in coins]
        return _cordon(id_, "courbe", _echantillonner_ferme(coins),
                       {"points_cles": cles, "ferme": True, "modele": "rectangle",
                        "largeur": float(params["largeur_mm"]), "hauteur": float(params["profondeur_mm"])}, *reglages)
    if forme == "cercle":
        _exiger(params, "centre", "rayon_mm")
        chemin = chemin_cercle(params["centre"], params["rayon_mm"])
        return _cordon(id_, "cercle", chemin, {"rayon": float(params["rayon_mm"]), "centre": _pt(params["centre"], "center")}, *reglages)
    if forme == "spirale":
        _exiger(params, "centre", "rayon_mm", "tours")
        chemin = chemin_spirale(params["centre"], params["rayon_mm"], params["tours"])
        return _cordon(id_, "spirale", chemin, {"rayon": float(params["rayon_mm"]), "tours": float(params["tours"]),
                                               "centre": _pt(params["centre"], "center")}, *reglages)
    if forme == "sinusoide":
        _exiger(params, "debut", "fin", "amplitude_mm", "periodes")
        chemin = chemin_sinusoide(params["debut"], params["fin"], params["amplitude_mm"], params["periodes"])
        return _cordon(id_, "sinusoide", chemin, {"longueur": math.dist(_pt(params["debut"], "start"), _pt(params["fin"], "end")),
                                                  "amplitude": float(params["amplitude_mm"]), "periodes": int(params["periodes"])}, *reglages)
    _exiger(params, "points")
    pts = params["points"]
    if not isinstance(pts, (list, tuple)) or len(pts) < 2:
        raise ErreurMCP("A polyline needs at least 2 points.")
    return _cordon(id_, "libre", [_pt(p, "point") for p in pts], {}, *reglages)
