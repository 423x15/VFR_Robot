# MCP : déplacer et redimensionner un dessin (livraison 2b) — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (ou subagent-driven-development). Cases `- [ ]` à cocher.

**Goal:** Claude déplace, agrandit ou centre tout un dessin, ou quelques éléments, sans le redessiner (« plus grand », « décale de 20 mm vers la droite », « centre-le »).

**Architecture:** Une similitude (échelle uniforme autour du centre de la sélection, puis translation) appliquée directement aux chemins, aux paramètres des formes et à l'image de fond. Pas de régénération : les éléments restent modifiables dans l'Atelier.

**Spec:** `docs/superpowers/specs/2026-12-11-mcp-image-texte-design.md` (section « 2. … `transformer_dessin` »).

## Global Constraints
- `serveur_mcp/` reste sans import matériel ni réseau (`tests/test_mcp_imports.py`).
- Texte visible (erreurs, descriptions) en anglais ; commentaires et tests en français.
- Pas de rotation. Échelle uniforme entre 0,05 et 20. Tout ou rien : si le résultat sort du plateau (calibré) ou de ±5000 mm, refus et recette inchangée.
- Tests depuis `webapp/` : `../.venv/bin/python -m pytest -q` (825 verts au départ). Comparer les flottants avec tolérance. Un commit par tâche, avec `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Règles de transformation (une forme à la fois)
Pour un point `p`, `T(p) = c + k·(p − c) + d` où `c` = centre de la boîte de la sélection (chemins et points, pas l'image), `k` = échelle, `d` = décalage. Si `centrer`, `d` est tel que le centre de la boîte tombe au centre du plateau (refus si le plateau n'est pas calibré, ou si `decalage_*` est aussi donné).
- Chemin (tous les cordons) et point (`x`, `y`) : `T`.
- `params` : `centre` → `T` ; `rayon`, `longueur`, `amplitude`, `largeur`, `hauteur` → `×k` ; `points_cles[i]` : `u`, `v` → `T`, `rayon_mm` → `×k` (`h_mm` inchangé) ; `tours`, `periodes`, `ferme`, `modele`, `texte` inchangés.
- `profil.sinus` : `periode_mm` → `×k` (borné 1 à 1000 ; refus sinon). Autres profils, vitesses, hauteurs, durées, `remplissage`, `recouvrement_mm` : inchangés (réglages de procédé, pas de géométrie).
- `image_fond` : `T` sur `u`, `v`, `×k` sur `largeur_mm`, seulement si la sélection est tout le dessin.
- Recette avec une pièce : refus (« use placer_piece to move the part: the beads on it follow »).

## Review Focus
- Un élément qui sort du plateau après l'opération : refus complet, recette inchangée (tâche 1).
- Échelle 1 et décalage 0 : rien ne change, et un message le dit (tâche 1).
- `centrer` sans plateau calibré, ou avec un décalage : refus clair (tâche 1).
- Cercle, rectangle, sinusoïde, courbe arrondie, texte, point, forme remplie : toujours cohérents et ouvrables après (tâche 1).

## Tâche 1 — `transformer_dessin`
**Files:** créer `webapp/serveur_mcp/transformation.py`, `webapp/tests/test_mcp_transformation.py`.
**Interfaces — Produces:** `transformer_dessin(ctx, id_: str, decalage_u: float = 0, decalage_v: float = 0, echelle: float = 1, centrer: bool = False, elements: list[str] | None = None) -> dict` → `{id, version, nb_transformes, ids, echelle, decalage: [du, dv], cadre_mm: [u0, v0, u1, v1], image_deplacee: bool, message}`. Consomme `images._plateau`, `outils._erreurs`, `formes._borne`, `recettes.mettre_a_jour`.
- [ ] Tests (rouge d'abord) sur une recette de test (plateau 300 × 200) : cercle `centre [100,100] rayon 10` ×2 autour de lui-même → rayon 20, centre inchangé ; rectangle et ligne décalés de (20, −10) : chemin, `points_cles`, `largeur` cohérents, et `modifier_element` sur le rectangle déplacé donne le même chemin qu'attendu ; sélection de deux éléments sur trois : le troisième et l'image intacts, échelle autour du centre de la sélection ; `elements=None` déplace aussi l'image ; `centrer` ; sinusoïde (`amplitude` ×k) ; courbe arrondie (`rayon_mm` ×k) ; texte (`params.texte` gardé) ; profil sinus `periode_mm` ×k ; remplissage gardé ; recette avec pièce refusée ; les refus de Review Focus laissent `version` inchangée ; id inconnu ; échelle hors 0,05–20.
- [ ] Implémenter, vert, commit.

## Tâche 2 — Exposer et documenter
**Files:** modifier `webapp/serveur_mcp/serveur.py`, `webapp/serveur_mcp/outils.py` (`decrire_format_recette`), `webapp/tests/test_mcp_serveur.py`, `docs/14-serveur-mcp.md`.
- [ ] `ATTENDUS` gagne `transformer_dessin` ; test d'appel ; description anglaise de l'outil (repère : u vers la droite, v vers l'opérateur ; échelle autour du centre de la sélection ; refus s'il sort du plateau) et mention dans `INSTRUCTIONS` (pour déplacer ou agrandir, ne pas redessiner) ; doc ; suite complète verte ; commit.

## Après les tâches
Essai d'Alexis (« décale tout de 30 mm à droite et agrandis de 20 % »), relecture du diff par un sous-agent, une passe de corrections, PR, fusion sur le oui d'Alexis.
