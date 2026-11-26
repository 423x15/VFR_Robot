# Exécution multi-éléments — conformité au design (plan 4, 2026-11-26)

Méthode : tests automatiques (`pytest` 220, `node --test` 192) + essais dans Chrome contre le vrai serveur, **robot et doseur simulés** (calibration réelle du banc dans `config.json`). **Aucun essai avec le robot réel** : tout ce qui n'est vérifié qu'en simulation est dans `docs/superpowers/BANC-A-TESTER.md`.

## Contrat et déroulé (design § Contrat, § Déroulé serveur)

| Exigence | État | Preuve |
|---|---|---|
| `POST /api/execution` (cordons, points, `z_deplacement_mm`, `sans_dosage`) | conforme | `test_route_execution_*` |
| Refus **avant tout mouvement** : hors plateau/course (n° d'élément), Z de déplacement ≥ Z de dépôt, tension/vitesse/durée/débit hors bornes, liste vide, plateau non calibré | conforme | 15 cas de `test_valider_projet_refuse` ; route 422 ; Chrome : message affiché, rien ne bouge |
| 403 robot non armé, 409 déjà en cours, 503 services absents | conforme | tests de route |
| Ordre des éléments, Z de déplacement entre éléments (montée puis XY), pas de retour 0/0/0 intermédiaire, **un seul retour à la fin** | conforme (simulation) | `test_projet_ordre_z_de_deplacement_et_un_seul_retour` |
| Réglages par élément (vitesse, Z dépôt) appliqués | conforme | `test_projet_reglages_…` |
| Point : placer, descendre, `attendre_suckback`, débit, doser `duree_s`, couper, retrait, débit de repos, remonter | conforme (simulation) | `test_point_sequence_complete` |
| Essai à blanc : mêmes mouvements, aucun `doser`/`retraire`/`regler_debit` | conforme | `test_point_a_blanc…`, `test_projet_a_blanc…` |
| Arrêt : dosage coupé tout de suite, plus de mouvement, jamais de `fin` | conforme (simulation) | `test_point_arret_pendant_le_dosage…`, `test_projet_arret_…` ; Chrome : ARRÊT en plein point |
| Erreur robot / défaut doseur : boucle interrompue, doseur coupé, message | conforme | `test_projet_erreur_robot…`, `test_projet_defaut_doseur…` |
| Débit le long du cordon : tension par point calculée côté interface (`tensionA`) puis interpolée par le serveur | conforme (logique) ; **position réelle non vérifiée** | `atelier-execution.test.mjs` ; décalage lié à la position estimée → banc |
| `POST /api/trajectoire` et cordon seul inchangés | conforme | 182 tests existants verts après extraction de `_repere` |

## Interface (design § Interface)

| Exigence | État | Preuve |
|---|---|---|
| Boutons actifs seulement si robot connecté **et armé**, doseur connecté sans défaut, plateau calibré, ≥ 1 élément, zone dégagée, rien en cours ; raison en infobulle | conforme | 9 cas de `etatBoutons` ; Chrome : suit la case |
| Case « Zone dégagée, main sur l'arrêt d'urgence » | conforme | |
| Lancer en deux temps (4 s) ; Essai à blanc direct | conforme | Chrome |
| Progression « Élément k / n · type », jauge, élément en cours mis en avant, position du robot en direct | conforme | Chrome (3 éléments) |
| Verrou du plateau, des outils et du panneau pendant l'exécution | conforme | Chrome (+ raccourcis ignorés) |
| ARRÊT inchangé, message « arrêt … », déverrouillage | conforme | Chrome |
| Page rechargée pendant l'exécution : suivie jusqu'à la fin | conforme | Chrome |
| Enregistrer dans Recettes | inactif (écran Recettes) | |

## Écarts / décisions (voir le ledger du plan)
- Lancer exige un **plateau calibré** (sinon le repère de l'Atelier ne correspond pas au repère historique du tracé) ; l'essai à blanc exige aussi le doseur (le serveur le demande).
- `/api/stop` remet l'état « en cours » à faux tout de suite alors que le fil d'exécution peut tourner encore un instant (même schéma que `/api/trajectoire`) : à observer au banc.
- Correctif connexe : les événements SSE émis avant toute connexion étaient perdus au premier lancement depuis le démarrage du serveur.

## Non vérifié (banc)
Tout le comportement physique : montée/descente en Z, volume d'un point, retrait entre éléments, suck-back et DI2 réels, position du changement de débit, décalage de la position estimée, délai de R4. Voir `docs/superpowers/BANC-A-TESTER.md`.
