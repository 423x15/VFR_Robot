# Conformité — simulation de l'aiguille (2026-12-04)

Conception : [`../specs/2026-12-04-simulation-aiguille-design.md`](../specs/2026-12-04-simulation-aiguille-design.md) · plan : [`../plans/2026-12-04-simulation-aiguille.md`](../plans/2026-12-04-simulation-aiguille.md). Tout en simulation.

| Objectif | Preuve | État |
|---|---|---|
| Forme réglable et visible | `aiguille.test.mjs`, `test_aiguille.py` ; navigateur (Bench › Needle, rechargement) | ✅ simulation |
| Même forme pour le dessin et les refus ; paroi sous un corps large refusée, partie nommée | `test_paroi_sous_un_corps_large`, `test_le_cone_est_nomme` ; navigateur | ✅ simulation |
| Trajet animé = mouvements envoyés au robot | `test_trajet_egal_aux_mouvements_du_robot` (robot factice) | ✅ simulation |
| Aucun lancement sans aiguille enregistrée ni avec une autre que celle du réglage | `test_api_aiguille.py` ; navigateur (essai à blanc accepté puis hauteur annulée) | ✅ simulation |
| Animation avec refus, liste touchable | `aiguille.test.mjs` ; navigateur (souris) | ✅ simulation |
| Aperçu d'un dessin courant en moins de 2 s | pièce générée de 53 000 triangles : tenu ; pièces locales ≤ 9 000 triangles : ≤ 0,15 s ; **188 000 triangles : 4,5 s** | 🔶 non tenu sur cette pièce |
| iPad (doigt, stylet) | non essayé | ❌ |
| Robot réel | non essayé (`BANC-A-TESTER`) | ❌ |

## Limites
- L'animation montre le trajet prévu, valable seulement si la pièce est à la pose affichée et l'aiguille conforme aux cotes.
- Trajet depuis et vers 0/0/0 non dessiné ; « Go home » après STOP inchangé.
- Forme ronde et centrée uniquement. Durées indicatives.
