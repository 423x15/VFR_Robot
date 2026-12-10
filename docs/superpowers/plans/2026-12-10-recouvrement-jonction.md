# Recouvrement de jonction — plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Test d'abord, un commit par tâche.

**Goal:** jonction propre sur les cordons fermés (rampes de débit complémentaires).

**Architecture:** une fonction pure côté front (`atelier/recouvrement.js`) calcule le trajet déroulé ; `execution.js`
l'envoie tel quel. Le serveur ne change que pour le suivi de débit.

**Spec:** `docs/superpowers/specs/2026-12-10-recouvrement-jonction-design.md`

## Global Constraints
- Tout texte visible en anglais. Aucune dépendance ajoutée.
- `recouvrement_mm` : null/absent = `min(30, tour/4)` ; 0 = désactivé ; borné à `[0, tour]`.
- Côté droit retenu pour la jonction : ≥ 5 mm.
- Suivi de débit : fenêtre de 20 mm ; période 1/30 s si la tension change, sinon 0,1 s.

## Review Focus
- Chemin fermé sans point de fermeture dupliqué (cercle contre courbe fermée) : pas de trou ni de segment nul.
- Petite forme (tour < 20 mm, lettre « o ») : le trajet reste valide.
- Hauteurs par point : elles suivent la même rotation que les points.
- Recette ancienne sans `recouvrement_mm` : réglage automatique.
- Forme ouverte avec une valeur `recouvrement_mm` restée d'avant : ignorée.

## Task 1 — calcul pur
Créer `webapp/front/js/pages/atelier/recouvrement.js`, test `webapp/front/tests/atelier-recouvrement.test.mjs`.
- `recouvrementEffectif(element) -> mm` (0 si pas fermé)
- `positionJonction(chemin) -> s_mm`
- `trajetRecouvrement(element) -> null | { points, abscisses, poids, longueurMm, tourMm, jonctionMm }`
  (`abscisses` = fraction 0–1 sur le tracé d'origine de chaque point ; `poids` = rampe 0–1 ; pas ≤ 1 mm)
- Tests : somme des poids = 1 aux mêmes abscisses ; longueur = tour + L ; L = tour → deux tours ; jonction au milieu du
  grand côté d'un rectangle ; cercle : jonction à 0 ; forme ouverte → null ; L = 0 → null.

## Task 2 — envoi et durée
Modifier `execution.js` (`construireRequete` : points, tensions = profil(abscisse) × poids, hauteurs interpolées) et
`modele.js` (`dureeElement`, `dureeEstimee` comptent L). Tests dans `atelier-execution.test.mjs`, `atelier-modele.test.mjs`.

## Task 3 — serveur
Modifier `webapp/services/trajectoire.py` (`_debit_a_la_position` : fenêtre `FENETRE_SUIVI_MM = 20` ; `_on_position`
renvoie `PERIODE_RAMPE_S = 1/30` quand la tension varie devant) et `webapp/services/robot.py`
(`_suivre_position` : la valeur renvoyée par `progression`, bornée à [0,02 ; 0,1], fixe l'attente suivante).
Test `webapp/tests/test_recouvrement.py` : sur deux tours du même cercle, les tensions écrites montent, tiennent,
puis descendent (jamais de saut à la rampe de fin) ; la période rapide n'est demandée que dans les rampes.

## Task 4 — Atelier
`projet.js` (`BORNES_ELEMENT.recouvrement_mm`), `panneau.js` (onglet Flow : « Seam overlap », curseur + champ mm,
retour à « auto »), `canvas.js` (zone surlignée sur toutes les formes fermées, plus marquée si sélectionnée).

## Task 5 — recettes
`services/recettes.py` valide `recouvrement_mm` (null ou 0–100000) ; `serveur_mcp/outils.py` le conserve quand une forme
est régénérée. Tests `test_recettes.py`, `test_mcp_outils.py`. Docs `05-trace-cordon.md`, `BANC-A-TESTER.md`.
