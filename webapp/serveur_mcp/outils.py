"""Outils du MCP : logique pure, sans dépendance au SDK. Chaque fonction prend un `Contexte` et renvoie un dict JSON.

Aucun outil ne lance, n'arme, ne connecte ni ne déplace quoi que ce soit : ils lisent et écrivent des recettes
(`services/recettes.py`) et ne touchent jamais au matériel. Les erreurs sont des `ErreurMCP` (message en anglais).
"""
from __future__ import annotations

import re
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from serveur_mcp import debit, formes, verification
from serveur_mcp.erreurs import ErreurMCP
from serveur_mcp.index import Index
from services import recettes
from services.recettes import ErreurRecette

CHAMPS_MODIFIABLES = ("nom", "materiau", "reglages", "description", "application", "produit", "diametre_cordon_mm", "tags")
CHAMPS_ELEMENT = ("profil", "vitesse_mm_s", "hauteur_mm", "recouvrement_mm", "params")
_ID_ELEMENT = re.compile(r"e(\d+)$")


@dataclass
class Contexte:
    dossier: Path
    lire_config: Callable[[], dict]
    index: Index
    dossier_pieces: Path | None = None           # STL gardés par l'app ; défaut : voisin des recettes
    dossier_impression: Path | None = None       # copie à envoyer à l'imprimante 3D
    dossier_images: Path | None = None           # images de fond ; défaut : voisin des recettes

    def __post_init__(self):
        self.dossier_pieces = self.dossier_pieces or self.dossier.parent / "pieces"
        self.dossier_impression = self.dossier_impression or self.dossier.parent / "a-imprimer"
        self.dossier_images = self.dossier_images or self.dossier.parent / "images"


@contextmanager
def _erreurs():
    try:
        yield
    except ErreurRecette as e:                       # inclut RecetteIntrouvable
        raise ErreurMCP(str(e)) from None


def _sortie(r: dict, **extra) -> dict:
    return {"id": r["id"], "version": r["version"], **extra}


def lister_recettes(ctx: Contexte) -> dict:
    return {"recettes": [{"id": r["id"], "nom": r["nom"], "application": r["application"], "produit": r["produit"],
                          "statut": r["statut"], "nb_elements": r["nb_elements"], "nb_videos": len(r["videos"]),
                          "modifie": r["modifie"]} for r in recettes.lister(ctx.dossier)]}


def _lire_brut(ctx: Contexte, id_: str) -> dict:
    with _erreurs():
        return recettes.lire(id_, ctx.dossier)


def lire_recette(ctx: Contexte, id_: str) -> dict:
    """Recette complète, SAUF l'URL des vidéos « client » (masquée : elle ne doit jamais arriver jusqu'à une réponse à un autre client)."""
    r = _lire_brut(ctx, id_)
    r.pop("dossier", None)                           # le rangement de l'opérateur (souvent un client) ne sort jamais du serveur
    r["videos"] = [{**v, "url": None} if v.get("visibilite") == "client" else v for v in r.get("videos", [])]
    return r


def creer_recette(ctx: Contexte, nom: str, materiau: str = "", reglages: dict | None = None, description: str = "",
                  application: str = "", produit: str = "", diametre_cordon_mm: float | None = None,
                  tags: list[str] | None = None) -> dict:
    """Crée une recette vide (les éléments s'ajoutent ensuite). Réglages par défaut tirés de la configuration du banc."""
    cfg = ctx.lire_config()
    defaut = {"vitesse_mm_s": cfg["vitesse_avance_mm_s"], "debit_v": cfg["materiau"]["tension_debit_V"],
              "duree_point_s": 0.5, "hauteur_mm": cfg["hauteur_depot_mm"],
              "hauteur_deplacement_mm": cfg["hauteur_deplacement_mm"]}
    corps = {"nom": nom, "materiau": materiau, "reglages": {**defaut, **(reglages or {})}, "elements": []}
    for cle, v in (("description", description), ("application", application), ("produit", produit),
                   ("diametre_cordon_mm", diametre_cordon_mm), ("tags", tags)):
        if v not in ("", None):
            corps[cle] = v
    with _erreurs():
        return _sortie(recettes.creer(corps, ctx.dossier))


def modifier_recette(ctx: Contexte, id_: str, champs: dict) -> dict:
    inconnus = [c for c in champs if c not in CHAMPS_MODIFIABLES]
    if inconnus:
        raise ErreurMCP(f"Field(s) not editable here: {', '.join(inconnus)}. Editable: {', '.join(CHAMPS_MODIFIABLES)}.")

    def transformer(corps: dict) -> dict:
        for c, v in champs.items():
            corps[c] = {**corps.get("reglages", {}), **v} if c == "reglages" and isinstance(v, dict) else v
        return corps
    with _erreurs():
        return _sortie(recettes.mettre_a_jour(id_, transformer, ctx.dossier))


def prochain_id(elements: list[dict]) -> str:
    numeros = [int(m.group(1)) for e in elements if (m := _ID_ELEMENT.match(str(e.get("id", ""))))]
    return f"e{max(numeros, default=0) + 1}"


def _avec_recouvrement(e: dict, valeur) -> dict:
    """Longueur de recouvrement à la jonction d'une forme fermée ; None = automatique."""
    if valeur is None:
        return {k: v for k, v in e.items() if k != "recouvrement_mm"}
    if not formes.est_fermee(e):
        raise ErreurMCP("A seam overlap only applies to a closed shape (circle, rectangle, closed path).")
    if isinstance(valeur, bool) or not isinstance(valeur, (int, float)) or not 0 <= valeur <= 100000:
        raise ErreurMCP("recouvrement_mm is a length in mm, 0 or more (0 = no overlap).")
    return {**e, "recouvrement_mm": valeur}


def ajouter_element(ctx: Contexte, id_: str, forme: str, params: dict, profil: dict | None = None,
                    vitesse_mm_s: float | None = None, hauteur_mm: float | None = None,
                    recouvrement_mm: float | None = None) -> dict:
    nouvel = {}

    def transformer(corps: dict) -> dict:
        nouvel["id"] = prochain_id(corps["elements"])
        element = formes.construire_element(forme, params, nouvel["id"], profil_=profil, vitesse_mm_s=vitesse_mm_s,
                                            hauteur_mm=hauteur_mm)
        if recouvrement_mm is not None:
            element = _avec_recouvrement(element, recouvrement_mm)
        corps["elements"] = [*corps["elements"], element]
        return corps
    with _erreurs():
        r = recettes.mettre_a_jour(id_, transformer, ctx.dossier)
    return _sortie(r, element_id=nouvel["id"], nb_elements=len(r["elements"]))


def _forme_outil(e: dict) -> str:
    """Nom de la forme côté outils pour un élément stocké (l'inverse de `construire_element`)."""
    if e.get("type") == "point":
        return "point"
    f = e.get("forme")
    if f == "courbe" and (e.get("params") or {}).get("modele") == "rectangle":
        return "rectangle"
    if f == "libre":
        return "polyligne"
    if f in ("ligne", "cercle", "spirale", "sinusoide"):
        return f
    raise ErreurMCP("This element's shape cannot be changed by parameters here: edit it in the Workshop.")


def modifier_element(ctx: Contexte, id_: str, element_id: str, champs: dict) -> dict:
    inconnus = [c for c in champs if c not in CHAMPS_ELEMENT]
    if inconnus:
        raise ErreurMCP(f"Field(s) not editable: {', '.join(inconnus)}. Editable: {', '.join(CHAMPS_ELEMENT)}.")

    def transformer(corps: dict) -> dict:
        elements = list(corps["elements"])
        k = next((i for i, e in enumerate(elements) if e.get("id") == element_id), None)
        if k is None:
            raise ErreurMCP(f"Element “{element_id}” not found in this recipe.")
        e = elements[k]
        if e["type"] == "point":
            if set(champs) - {"params"}:
                raise ErreurMCP("A dot only takes new “params” (x, y, duree_s, debit_v).")
            if "params" in champs:
                e = formes.construire_element("point", champs["params"], e["id"])
        else:
            if "params" in champs:
                nouveau = {**formes.construire_element(_forme_outil(e), champs["params"], e["id"]),
                           "profil": e.get("profil"), "vitesse_mm_s": e.get("vitesse_mm_s"), "hauteur_mm": e.get("hauteur_mm")}
                if e.get("remplissage") and formes.est_fermee(nouveau):
                    nouveau["remplissage"] = e["remplissage"]
                if "recouvrement_mm" in e:
                    nouveau["recouvrement_mm"] = e["recouvrement_mm"]
                e = nouveau
            reglages = {c: champs[c] for c in ("profil", "vitesse_mm_s", "hauteur_mm") if c in champs}
            if reglages:
                p, v, h = formes.valider_reglages_cordon(reglages.get("profil"), reglages.get("vitesse_mm_s"), reglages.get("hauteur_mm"))
                valides = {"profil": p, "vitesse_mm_s": v, "hauteur_mm": h}
                e = {**e, **{c: valides[c] for c in reglages}}
            if "recouvrement_mm" in champs:
                e = _avec_recouvrement(e, champs["recouvrement_mm"])
        elements[k] = e
        corps["elements"] = elements
        return corps
    with _erreurs():
        return _sortie(recettes.mettre_a_jour(id_, transformer, ctx.dossier))


def retirer_element(ctx: Contexte, id_: str, element_id: str) -> dict:
    """Retire une forme d'une recette (jamais la recette elle-même)."""
    def transformer(corps: dict) -> dict:
        restants = [e for e in corps["elements"] if e.get("id") != element_id]
        if len(restants) == len(corps["elements"]):
            raise ErreurMCP(f"Element “{element_id}” not found in this recipe.")
        corps["elements"] = restants
        return corps
    with _erreurs():
        r = recettes.mettre_a_jour(id_, transformer, ctx.dossier)
    return _sortie(r, nb_elements=len(r["elements"]))


def remplir_forme(ctx: Contexte, id_: str, element_id: str, actif: bool = True, ecart_mm: float | None = None,
                  angle_deg: float | None = None, contour: bool | None = None) -> dict:
    """Remplit (ou vide, `actif=False`) une forme fermée, comme la case « Fill this shape » de l'Atelier."""
    def transformer(corps: dict) -> dict:
        elements = list(corps["elements"])
        k = next((i for i, e in enumerate(elements) if e.get("id") == element_id), None)
        if k is None:
            raise ErreurMCP(f"Element “{element_id}” not found in this recipe.")
        e = elements[k]
        if not formes.est_fermee(e):
            raise ErreurMCP("Only a closed shape can be filled: cercle, rectangle, or a polyligne whose last point is the first one.")
        reglages = formes.remplissage(e.get("remplissage"), ecart_mm, angle_deg, contour) if actif else None
        if reglages and (raison := formes.raison_non_remplissable(e, reglages)):
            raise ErreurMCP(raison)
        elements[k] = {**e, "remplissage": reglages}
        corps["elements"] = elements
        return corps
    with _erreurs():
        return _sortie(recettes.mettre_a_jour(id_, transformer, ctx.dossier), element_id=element_id)


def ajouter_video(ctx: Contexte, id_: str, url: str, visibilite: str, note: str = "") -> dict:
    def transformer(corps: dict) -> dict:
        corps["videos"] = [*corps.get("videos", []), {"url": url, "visibilite": visibilite, "note": note}]
        return corps
    with _erreurs():
        return _sortie(recettes.mettre_a_jour(id_, transformer, ctx.dossier))


def verifier_recette(ctx: Contexte, id_: str) -> dict:
    return verification.verifier(_lire_brut(ctx, id_), ctx.lire_config())


def estimer_tension(ctx: Contexte, diametre_mm: float, vitesse_mm_s: float) -> dict:
    return debit.estimer_tension(diametre_mm, vitesse_mm_s, ctx.lire_config().get("doseur") or {})


def chercher_recettes_proches(ctx: Contexte, demande: str, n: int = 3) -> dict:
    """Les `n` recettes les plus proches de la demande (décrite SANS nom de client). Les URL de vidéos « client »
    ne sont jamais renvoyées, seulement leur nombre."""
    resultats = []
    for trouve in ctx.index.chercher(demande, n=n):
        try:
            r = recettes.lire(trouve["id"], ctx.dossier)
        except ErreurRecette:
            continue
        videos = r.get("videos", [])
        resultats.append({
            "id": r["id"], "nom": r["nom"], "score": round(trouve["score"], 3), "application": r.get("application", ""),
            "produit": r.get("produit", ""), "diametre_cordon_mm": r.get("diametre_cordon_mm"),
            "statut": recettes.resume(r)["statut"],
            "videos_a_envoyer": [v["url"] for v in videos if v.get("visibilite") == "publique"],
            "videos_privees": sum(1 for v in videos if v.get("visibilite") == "client")})
    message = ("Closest recipes first. Customer videos exist for some recipes: do not send them."
               if any(r["videos_privees"] for r in resultats) else "Closest recipes first.") if resultats \
        else "No similar recipe found."
    return {"resultats": resultats, "message": message}


def decrire_format_recette() -> dict:
    return {
        "rappel": ("Write `description` WITHOUT any customer name or identifying detail (anonymize it): it is what the search "
                   "compares, and the public video is shown to other customers. Do not put a customer name in `nom` either."),
        "repere": "Table frame in mm: u to the right, v toward the operator, origin = rear-left corner of the table.",
        "formes": {
            "ligne": {"debut": "[u, v]", "fin": "[u, v]"},
            "rectangle": {"coin": "[u, v] (corner)", "largeur_mm": ">0 (along u)", "profondeur_mm": ">0 (along v)"},
            "cercle": {"centre": "[u, v]", "rayon_mm": "0-500"},
            "spirale": {"centre": "[u, v]", "rayon_mm": "0-500", "tours": "0-20"},
            "sinusoide": {"debut": "[u, v]", "fin": "[u, v]", "amplitude_mm": "0-100", "periodes": "whole number 1-50"},
            "polyligne": {"points": "[[u, v], ...] at least 2 points (freehand bead)"},
            "point": {"x": "mm", "y": "mm", "duree_s": "0.1-60 (optional)", "debit_v": "0-10 (optional)"},
        },
        "profils_de_debit": {
            "constant": {"debit_v": "0-10"}, "rampe": {"debut_v": "0-10", "fin_v": "0-10"},
            "sinus": {"min_v": "0-10", "max_v": "0-10", "periode_mm": "1-1000 (spatial period along the bead)"},
            "perso": {"noeuds": "[[fraction 0-1, volts 0-10], ...] increasing fractions, at least 2"},
        },
        "reglages_d_element": {"vitesse_mm_s": "1-100 (stored, but the Workshop runs every bead at the Bench speed)",
                               "hauteur_mm": "0.2-100 (dispense height above the surface)",
                               "recouvrement_mm": ("closed shapes only: length where the end of the bead overlaps its start, "
                                                   "with the flow ramping up then down. Omit for automatic (set on the "
                                                   "Bench), 0 = off, at most one full loop")},
        "remplissage": ("To cover an area (glue area, potting), draw its outline as a closed shape then call remplir_forme: "
                        "never fake a fill with a spiral or a zigzag polyline. ecart_mm 1-20 (line spacing, default 2), "
                        "angle_deg (line direction), contour (draw the outline first, default true). A closed shape lying "
                        "inside a filled one is a hole, unless it is filled too."),
        "repetition": {"outil": "repeter",
                       "regle": "copies of the listed elements (default all) on colonnes x lignes (1 to 100 each), shifted by pas_u_mm / pas_v_mm (may be negative, at least 0.5 mm); the original stays; copies are appended after all existing elements, row by row",
                       "refus": "a copy outside the table (when it is calibrated) or inside a filled shape, more than 500 elements, a filled shape without the hole it contains, a recipe with a part"},
        "transformation": {"outil": "transformer_dessin",
                           "regle": "scale around the centre of the selection, then shift; uniform, no rotation; elements = ids (default all, and the picture follows)",
                           "inchange": "flow, speeds, heights, fill spacing and seam overlap (process settings), only geometry moves",
                           "refus": "result outside the table; recipe with a part (use placer_piece)"},
        "texte": {"outil": "ajouter_texte", "police": "single-stroke capitals: A-Z (lowercase and accents are converted), 0-9 and . , ! ? : - ' + / ( )",
                  "reglages": "hauteur_mm 5-200 (default 30) = height of the capitals; u, v = centre of the whole text; at most 80 characters; \\n = new line",
                  "resultat": "one bead per stroke (named Text “H” in the Workshop), one dot for each . or !"},
        "pieces": {
            "ordre": "creer_piece, creer_recette, placer_piece, ajouter_cordon_sur_piece, verifier_recette",
            "formes": {
                "boite": "centre [u, v], largeur_mm, profondeur_mm, rayon_coin_mm (optional), paroi_mm (optional: ring)",
                "cylindre": "centre [u, v], rayon_mm, paroi_mm (optional: ring)",
                "extrusion": "points [[u, v], ...] around the outline",
            },
            "communs": "z_bas_mm (>= 0), hauteur_mm, operation ajouter (default) or retirer",
            "conseils": ("Overlap shapes that must stick together. A groove = a cut boite or cylindre with paroi_mm, "
                         "starting below the top surface. Walls of at least 0.8 mm print well. A face with two or more "
                         "holes or bosses cannot be followed: bead the faces of the bosses instead."),
        },
        "limites": "A recipe holds at most 500 elements. Flow is a voltage between 0 and 10 V.",
    }
