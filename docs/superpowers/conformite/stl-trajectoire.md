# Conformité — STL vers trajectoire (2026-12-03)

Conception : [`../specs/2026-12-03-stl-trajectoire-design.md`](../specs/2026-12-03-stl-trajectoire-design.md) · plan : [`../plans/2026-12-03-stl-trajectoire.md`](../plans/2026-12-03-stl-trajectoire.md). Tout en simulation.

| Objectif | Preuve | État |
|---|---|---|
| Importer un STL et lister les faces horizontales | `test_stl.py`, `test_piece.py`, `test_api_piece.py` ; navigateur sur la pièce test | ✅ simulation |
| Voir la pièce en 3D et cliquer une face | navigateur (souris) ; **tactile iPad non essayé** | 🔶 |
| Ligne médiane à ≤ 0,1 mm de la théorie | `test_ligne_mediane` (coins arrondis et vifs) | ✅ |
| Placer, pivoter, corriger après coup | `atelier-piece.test.mjs` ; navigateur (angle) | ✅ simulation |
| Pas de Z hérité | `atelier-piece.test.mjs` ; navigateur (Run et Dry run grisés) | ✅ simulation |
| Franchissement et pointe pas trop basse refusés par le serveur | `test_hauteur_piece.py`, `test_api_piece.py` ; navigateur (422) | ✅ simulation |
| Essai à blanc jusqu'au bout | `test_execution_d_un_cordon_de_piece_jusqu_au_bout` ; navigateur | ✅ simulation |
| Fichier de pièce jamais commité | `webapp/data/` ignoré par git | ✅ |
| STL réels (exportés par une CAO) | non essayé | ❌ |
| Robot réel | non essayé (`BANC-A-TESTER`, « Pièces STL ») | ❌ |

Écart assumé : pas de bascule « 3D | Table » ; le cordon est créé au centre du plateau puis placé là.
