"""Répéter un motif en grille : copies d'éléments décalées de `pas_u_mm` (colonnes) et `pas_v_mm` (rangées)."""
from __future__ import annotations

from serveur_mcp import formes, outils
from serveur_mcp.erreurs import ErreurMCP
from serveur_mcp.images import _plateau
from serveur_mcp.transformation import _REFUS_PIECE, _boite, _element, _points, _trous_separes
from services import recettes

NB_MAX = 100                       # colonnes ou rangées au plus


def _entier(v, nom: str) -> int:
    if isinstance(v, bool) or not isinstance(v, int) or not 1 <= v <= NB_MAX:
        raise ErreurMCP(f"“{nom}” must be a whole number between 1 and {NB_MAX}.")
    return v


def repeter(ctx, id_: str, elements: list[str] | None, colonnes: int = 1, lignes: int = 1, pas_u_mm: float = 0,
            pas_v_mm: float = 0) -> dict:
    """Copie `elements` (tout le dessin si None) sur une grille de `colonnes` × `lignes` : l'original reste en place, les
    copies suivent rangée par rangée. `pas_u_mm` vers la droite, `pas_v_mm` vers l'opérateur (négatifs permis)."""
    nu, nv = _entier(colonnes, "colonnes"), _entier(lignes, "lignes")
    if nu * nv < 2:
        raise ErreurMCP("Nothing to repeat: colonnes × lignes must be at least 2.")
    pu, pv = formes._nombre(pas_u_mm, "pas_u_mm"), formes._nombre(pas_v_mm, "pas_v_mm")
    if nu > 1 and pu == 0:
        raise ErreurMCP("“pas_u_mm” must not be 0 when there are several columns.")
    if nv > 1 and pv == 0:
        raise ErreurMCP("“pas_v_mm” must not be 0 when there are several rows.")
    if elements is not None and not (isinstance(elements, list) and elements and all(isinstance(x, str) for x in elements)):
        raise ErreurMCP("“elements” must list at least one element id (omit it to repeat the whole drawing).")
    plateau = _plateau(ctx)
    nouveaux_ids: list[str] = []
    cadre: list[float] = []

    def transformer(corps: dict) -> dict:
        if corps.get("piece"):
            raise ErreurMCP(_REFUS_PIECE)
        tous = corps["elements"]
        if any(not e.get("id") for e in tous):
            raise ErreurMCP("An element has no id: open the recipe in the Workshop and save it again.")
        voulus = None if elements is None else set(elements)
        for x in voulus or ():
            if not any(e["id"] == x for e in tous):
                raise ErreurMCP(f"Element “{x}” not found in this recipe.")
        choisis = [e for e in tous if voulus is None or e["id"] in voulus]
        if not choisis:
            raise ErreurMCP("The recipe has no element to repeat.")
        if (refus := _trous_separes(tous, {e["id"] for e in choisis})):
            raise ErreurMCP(refus)
        total = len(tous) + len(choisis) * (nu * nv - 1)
        if total > recettes.NB_ELEMENTS_MAX:
            raise ErreurMCP(f"A recipe holds at most {recettes.NB_ELEMENTS_MAX} elements: this would make {total}.")
        numero = int(outils.prochain_id(tous)[1:])
        copies = []
        for j in range(nv):
            for i in range(nu):
                if i == 0 and j == 0:
                    continue
                T = lambda p, i=i, j=j: [round(p[0] + i * pu, 4), round(p[1] + j * pv, 4)]          # noqa: E731
                for e in choisis:
                    copies.append({**_element(e, T, 1.0), "id": f"e{numero + len(copies)}"})
        pts = [p for e in [*choisis, *copies] for p in _points(e)]
        if any(abs(c) > recettes.COORD_MAX for p in pts for c in p):
            raise ErreurMCP(f"The result is out of reach (±{recettes.COORD_MAX:g} mm).")
        if plateau and any(not (-1e-6 <= a <= plateau[0] + 1e-6 and -1e-6 <= b <= plateau[1] + 1e-6) for a, b in pts):
            raise ErreurMCP(f"The copies would go outside the table ({plateau[0]:g} × {plateau[1]:g} mm): "
                            "use fewer columns or rows, or a smaller step.")
        nouveaux_ids[:] = [e["id"] for e in copies]
        cadre[:] = _boite(pts)
        corps["elements"] = [*tous, *copies]
        return corps
    with outils._erreurs():
        r = recettes.mettre_a_jour(id_, transformer, ctx.dossier)
    return {"id": r["id"], "version": r["version"], "nb_copies": nu * nv - 1, "element_ids": nouveaux_ids,
            "nb_elements": len(r["elements"]), "cadre_mm": cadre,
            "message": "Done. Copies run row by row after the originals: check the order and the result with apercu_recette."}
