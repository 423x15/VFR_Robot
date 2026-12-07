# Conformité — zéro du plateau, hauteurs en mm, vue 3D (2026-12-07)

Conception : [`../specs/2026-12-07-zero-plateau-vue-3d-design.md`](../specs/2026-12-07-zero-plateau-vue-3d-design.md) · plan : [`../plans/2026-12-07-zero-plateau-vue-3d.md`](../plans/2026-12-07-zero-plateau-vue-3d.md). Tout en simulation.

| Objectif | Preuve | État |
|---|---|---|
| Plan du plateau à trois coins, inclinaison, remesure, effacé avec l'aiguille | `test_plateau.py`, `test_api_aiguille.py`, `calibration.test.mjs` ; navigateur (Bench) | ✅ simulation |
| Plancher : pas rabotés, pas X/Y et suivi refusés sur plateau incliné, JOG refusé/coupé à 20 mm, aller-à et Lancer refusés sous le plateau | `test_plancher.py` | ✅ simulation |
| Hauteurs en mm → Z (plateau, épaisseur, pièce STL, hauteur par point, tolérance d'inclinaison) | `test_hauteurs.py`, `test_api_hauteurs.py` | ✅ simulation |
| Atelier en hauteurs ; anciens Z convertis (ou Lancer refusé sans zéro) | `migration-hauteurs.test.mjs`, tests Atelier ; navigateur | ✅ simulation |
| Pavé partagé en pas (10 / 1 / 0,1 mm) par défaut | navigateur (Bench) | ✅ simulation |
| Vue 3D sans pièce, cordons colorés posés sur la surface, apparition à la lecture, écart affiché | `scene3d.test.mjs` ; navigateur (souris) | ✅ simulation · **iPad non essayé** |
| Robot réel | `BANC-A-TESTER.md`, section du 2026-12-07 | ❌ |

## Limites
- Le zéro est un plan à trois points : un plateau voilé (non plan) n'est pas corrigé.
- La remesure du zéro seul existe côté API (`POST /api/calibration/zero`) ; l'écran refait les trois coins (X, Y et Z), même effort pour l'opérateur.
- Le dépassement réel du JOG après coupure n'est pas mesuré : la bande de 20 mm est une valeur de départ.
- Sur un élément à cheval sur un plateau incliné de moins de 0,1 mm, le Z est constant (côté le plus haut) pour garder le tracé M7 avec arcs validé au banc.
- La recette enregistrée garde son statut « testé en réel » tant qu'elle n'est pas réenregistrée après conversion ; le bandeau de conversion demande une vérification.
- `z0`, `marge` et `confirmerHauteur` de la pièce restent dans le modèle du front (contrôle au point haut seulement) : à nettoyer.
