# Pièces STL depuis le MCP — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Claude crée un STL à imprimer et une recette qui s'ouvre avec la pièce posée et les cordons dessus.

**Architecture:** `serveur_mcp/pieces.py` assemble des formes avec `manifold3d` et réutilise l'analyse de `services/piece.py` ; les outils écrivent dans `data/pieces/` et dans le champ `piece` de la recette. Côté Atelier, `reglerPose` emporte les éléments posés sur la pièce.

**Tech Stack:** Python 3.12, manifold3d, FastMCP, JS natif (`node --test`).

**Spec:** [`../specs/2026-12-09-mcp-pieces-stl-design.md`](../specs/2026-12-09-mcp-pieces-stl-design.md)

## Global Constraints
- `manifold3d` dans `webapp/requirements-mcp.txt` seulement (+ CI) ; importé tardivement, message lisible s'il manque.
- `tests/test_mcp_imports.py` reste vert sans modification.
- Texte visible en anglais ; commentaires en français.
- Repère des formes : u à droite, v vers l'opérateur, z vers le haut, dessous à z = 0. STL : x = u, y = −v.

## Review Focus
1. Pièce asymétrique (centre de boîte ≠ origine des formes) : le cordon tombe quand même sur la face (tâche 2).
2. Glisser la pièce par-dessus un élément posé à côté : il n'est pas emporté (tâche 4).
3. `manifold3d` absent : message qui dit quoi installer, le reste du MCP marche (tâche 1).
4. `ajouter_cordon_sur_piece` sur une recette sans pièce, ou face inconnue / non gérée : refus lisible (tâche 2).
5. Pièce posée à cheval sur le bord du plateau : refus (tâche 2).

---

### Task 1: Générer la pièce
**Files:** Create `webapp/serveur_mcp/pieces.py`, `webapp/tests/test_mcp_pieces.py` ; Modify `serveur_mcp/outils.py` (`Contexte`), `requirements-mcp.txt`, `.github/workflows/tests.yml`.

**Interfaces (produces):**
- `pieces.assembler(formes: list[dict], plateau: tuple[float, float] | None) -> tuple[list[Triangle], list[str]]` (triangles STL, avertissements)
- `Contexte.dossier_pieces`, `Contexte.dossier_impression` (facultatifs ; défaut : voisins de `dossier`)
- `pieces.creer_piece(ctx, nom: str, formes: list[dict]) -> {id_piece, nom, dimensions_mm, fichier_a_imprimer, faces, avertissements}` ; face = `{face, hauteur_mm, nature, largeur_gorge_mm, centre, taille_mm, aire_mm2}`
- Forme : `{"type": "boite"|"cylindre"|"extrusion", "operation": "ajouter"|"retirer" (défaut ajouter), "z_bas_mm", "hauteur_mm"}` + boite `centre, largeur_mm, profondeur_mm, rayon_coin_mm?, paroi_mm?` ; cylindre `centre, rayon_mm, paroi_mm?` ; extrusion `points`.

- [ ] Tests : boîtier à gorge (boîte 80×50×20, gorge = boîte creusée `paroi_mm` 3) → dimensions, maillage fermé, face anneau de largeur 3 à la hauteur 18 ; cylindres posés sur une plaque → faces `solid` aux bons centres ; fichier relu par `stl.lire_stl` aux deux emplacements ; refus : liste vide, forme inconnue, « retirer » tout, deux morceaux, rien à z = 0, plus grand que le plateau ; avertissement paroi < 0,8 ; `manifold3d` absent → `ErreurMCP` « requirements-mcp.txt ».
- [ ] Rouge, implémenter, vert, commit `feat(mcp): créer une pièce STL en assemblant des formes`.

### Task 2: Poser la pièce, tracer dessus, vérifier
**Files:** Modify `serveur_mcp/pieces.py`, `serveur_mcp/verification.py` ; Test `tests/test_mcp_pieces.py`.

**Interfaces (produces):**
- `pieces.placer_piece(ctx, id_recette, id_piece, u=None, v=None, angle_deg=0.0) -> {id, version, pose, faces}` (faces en repère plateau ; centre du plateau par défaut)
- `pieces.ajouter_cordon_sur_piece(ctx, id_recette, face: int, operation="outline"|"centerline", retrait_mm=0.0, profil=None) -> {id, version, element_id, longueur_mm, largeur_gorge_mm}`
- Champ recette `piece` = `{id, nom, pose{u,v,angle_deg}, z0: None, marge: 5, hauteur_max, empreinte, point_haut}` (ce que `pieceValide` exige côté front).

- [ ] Tests : champ complet relu par `recettes.lire` ; ligne médiane de la gorge à 90° aux coordonnées attendues ; pièce asymétrique ; refus (pièce inconnue, hors plateau, recette sans pièce, face inconnue) ; `verifier` avertit d'un élément hors de l'empreinte.
- [ ] Rouge, implémenter, vert, commit `feat(mcp): poser la pièce dans la recette et y tracer les cordons`.

### Task 3: Exposer les outils
**Files:** Modify `serveur_mcp/serveur.py`, `serveur_mcp/outils.py` (`decrire_format_recette`), `tests/test_mcp_serveur.py`, `docs/14-serveur-mcp.md`.

- [ ] Test : `ATTENDUS` + `creer_piece, placer_piece, ajouter_cordon_sur_piece` ; enchaînement complet par `call_tool`.
- [ ] Rouge, implémenter (docstrings en anglais, instructions : ordre pièce → recette → placer → cordons → vérifier ; jamais de nom de client), vert, commit.

### Task 4: Les éléments suivent la pièce
**Files:** Modify `front/js/pages/atelier/piece.js`, `front/js/pages/atelier/projet.js` ; Test `front/tests/atelier-piece.test.mjs`.

**Interfaces:** `piece.js` : `elementSurPiece(element, piece) -> bool` (tous ses points dans l'empreinte, tolérance 0,5 mm) ; `repositionner([u,v], anciennePose, nouvellePose) -> [u,v]`.

- [ ] Tests : translation (paramètres `centre` / `points_cles` suivent) ; rotation 90° ; spirale tournée → forme `libre` ; élément hors pièce immobile ; un geste en plusieurs pas n'emporte pas un élément rencontré en route ; Ctrl+Z ramène tout.
- [ ] La liste des éléments emportés est figée au début du geste (`geste.suiveurs`).
- [ ] Rouge, implémenter, vert, commit `feat(atelier): les éléments posés sur la pièce la suivent`.

### Task 5: Essai de bout en bout
- [ ] Créer par les outils un dos de téléphone à trois caméras dans un dossier de données isolé, ouvrir la recette dans l'app en simulation, vérifier pièce + cordons + déplacement.
- [ ] Toutes les suites : `python -m pytest -q`, `node --test "front/tests/*.test.mjs"`.
- [ ] Relecture du diff par un sous-agent, une passe de corrections.
