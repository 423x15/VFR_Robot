# Conformité — dessin sur pièce en relief (2026-12-03)

Conception : [`../specs/2026-12-03-relief-dessin-design.md`](../specs/2026-12-03-relief-dessin-design.md) · plan : [`../plans/2026-12-03-relief-dessin.md`](../plans/2026-12-03-relief-dessin.md). Tout en simulation.

| Objectif | Preuve | État |
|---|---|---|
| Hauteur en tout point, maximum exact sous la pointe | `test_relief.py` | ✅ |
| Tout segment envoyé au robot reste au-dessus de la surface (à 0,2 mm) | `test_aucun_segment_envoye_ne_passe_sous_la_surface` (dôme, plan incliné) | ✅ simulation |
| Paroi, pente > 60°, trou, rainure étroite et profonde refusés | `test_trajectoire_relief.py` | ✅ simulation |
| Z calculés par le serveur ; dosage seulement après un essai à blanc du même dessin | `test_api_relief.py` ; navigateur | ✅ simulation |
| Pièce en relief sur le plateau, dessin avec les outils existants | navigateur (copie isolée) | ✅ simulation |
| Réglage de hauteur au-dessus du point haut, réglage d'aiguille par défaut | navigateur | ✅ simulation |
| Tracés en 3D, points ajoutés en touchant la pièce, « Trace border » | navigateur (souris) ; **iPad non essayé** | 🔶 |
| Pièces réelles d'Alexis | lues par un script : 7 000 à 190 000 triangles, analyse ≤ 2 s ; **aucune dessinée à l'écran** | 🔶 |
| Robot réel | non essayé (`BANC-A-TESTER`) | ❌ |

## Limites
- Le résultat n'est juste que si la pièce réelle est à la pose affichée.
- Largeur d'aiguille fixe (pointe r 0,5 ; corps r 5 à 10 mm) : des refus peuvent être injustifiés avec une aiguille fine et longue.
- « Go home », JOG et suivi du stylet ignorent la pièce. Pièce retirée du projet mais restée sur le plateau : plus aucun contrôle.
- Une face dont le maillage n'est pas fermé n'a pas de « Trace border ».
- La route historique `POST /api/trajectoire` (essai en « L » de la calibration) ignore la pièce.
- **Le serveur ne mémorise pas qu'une pièce est sur le plateau** : un second onglet ou un dessin sans pièce part à plat (à traiter avec la sécurité autour de l'aiguille).
- **Après STOP**, le retour commence par R3 avant toute montée en Z : trajectoire inconnue au-dessus d'une pièce.
- L'écart de dosage augmente avec la pente (pointe de rayon 0,5 : environ +0,3 mm à 30°, +0,9 mm à 60°) et près des petites marches.
- Un maillage non fermé est refusé.
