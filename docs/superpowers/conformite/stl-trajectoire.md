# Conformité — STL vers trajectoire (2026-12-03)

> **Remplacé le jour même** par le dessin sur pièce en relief : [`relief-dessin.md`](relief-dessin.md). Le cordon « pièce plate » a été retiré.

Conception : [`../specs/2026-12-03-stl-trajectoire-design.md`](../specs/2026-12-03-stl-trajectoire-design.md) · plan : [`../plans/2026-12-03-stl-trajectoire.md`](../plans/2026-12-03-stl-trajectoire.md). Tout en simulation.

| Objectif | Preuve | État |
|---|---|---|
| Importer un STL et lister les faces horizontales | `test_stl.py`, `test_piece.py`, `test_api_piece.py` ; navigateur sur la pièce test | ✅ simulation |
| Voir la pièce en 3D et cliquer une face | navigateur (souris) ; **tactile iPad non essayé** | 🔶 |
| Ligne médiane calculée à ≤ 0,1 mm de la théorie | `test_ligne_mediane` (coins arrondis et vifs) | ✅ |
| Chemin découpé pour le robot à ≤ 0,2 mm de la ligne calculée | `test_le_chemin_envoye_au_robot_suit_la_ligne_mediane` (la relecture avait mesuré 0,8 à 1,2 mm avant correction) | ✅ simulation |
| Un autre élément ne descend pas dans la pièce (empreinte + 5 mm) | `test_les_autres_elements_ne_descendent_pas_dans_la_piece` | ✅ simulation |
| Placer, pivoter, corriger après coup | `atelier-piece.test.mjs` ; navigateur (angle) | ✅ simulation |
| Pas de Z hérité | `atelier-piece.test.mjs` ; navigateur (Run et Dry run grisés) | ✅ simulation |
| Franchissement et pointe pas trop basse refusés par le serveur | `test_hauteur_piece.py`, `test_api_piece.py` ; navigateur (422) | ✅ simulation |
| Essai à blanc jusqu'au bout | `test_execution_d_un_cordon_de_piece_jusqu_au_bout` ; navigateur | ✅ simulation |
| Fichier de pièce jamais commité | `webapp/data/` ignoré par git | ✅ |
| STL réels (exportés par une CAO) | non essayé | ❌ |
| Robot réel | non essayé (`BANC-A-TESTER`, « Pièces STL ») | ❌ |

Écart assumé : pas de bascule « 3D | Table » ; le cordon est créé au centre du plateau puis placé là.

## Limites connues
- Le serveur ne connaît la pièce que **tant que son cordon est dans le dessin** : cordon supprimé, annulé, ou autre recette ouverte alors que la pièce est encore posée, plus aucun contrôle. Retirer la pièce du plateau. Le mode démo est refusé tant qu'un cordon de pièce est présent.
- « Go home », JOG et suivi du stylet ne contrôlent pas la pièce.
- Face mince (moins de 4 mm au-dessus du plateau) : la tolérance « trop bas » est la moitié de sa hauteur au lieu de 2 mm.
- Faces à plusieurs trous (couvercle percé) refusées ; outline d'un anneau accepté jusqu'à 0,1 mm de la paroi intérieure.
