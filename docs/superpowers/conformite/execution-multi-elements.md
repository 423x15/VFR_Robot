# Exécution multi-éléments — conformité au design (plan 4, 2026-11-26)

Design : `../specs/2026-11-26-execution-multi-elements-design.md` · essais robot réel : `../BANC-A-TESTER.md` · pipeline : `../../05-trace-cordon.md`.

Méthode : tests automatiques (`pytest` 232, `node --test` 192) + essais dans Chrome contre le vrai serveur, **robot et doseur simulés** (calibration réelle du banc dans `config.json`). **Aucun essai avec le robot réel** : tout ce qui n'est vérifié qu'en simulation est dans `docs/superpowers/BANC-A-TESTER.md`.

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

## Corrigé après la revue finale (Opus)
Dosage/débit qui repartaient après ARRÊT (C1) ; mouvement XY ou descente envoyé après ARRÊT (C2) ; exécutions concurrentes et ancien fil qui écrase l'état (C3) ; exclusion avec JOG / retour / init (I1) ; lancement depuis un robot en pause (I2) ; durée de point < 0,1 s (I3). Chacun avec un test d'abord en échec. Mineurs reportés (aucun ne bloque la simulation) :
- **M1** `executer_projet` coupe seulement le dosage sur exception : AO5 garde la dernière consigne (utiliser `arret_urgence`).
- **M2** ARRÊT pendant la pause avant retrait : `retraire` et le débit de repos peuvent encore partir (~0,15 s).
- **M3** N0 en trame courte : aucun déplacement envoyé, le point est dosé à la position précédente (défaut antérieur au plan).
- **M4** Le contrôle hors plateau ne teste que les sommets (lissage/arcs < 1 mm).
- **M5** SSE : deux onglets se partagent les événements de la même file.
- **M6** Verrou d'interface = `pointer-events` seulement (clavier/Tab) ; élément mis en avant par index si le projet local diffère après rechargement.
- **M7** Un 409 tardif peut remplacer le message « lancé » (atténué par le verrou anti double-clic).

## Écarts / décisions (voir le ledger du plan)
- Lancer exige un **plateau calibré** (sinon le repère de l'Atelier ne correspond pas au repère historique du tracé) ; l'essai à blanc exige aussi le doseur (le serveur le demande).
- `/api/stop` remet `cordon_en_cours` à faux tout de suite, mais `cordon_actif` reste vrai tant que le fil tourne : l'interface reste verrouillée et un nouveau lancement est refusé (409) jusqu'à la fin réelle de l'arrêt.
- Correctif connexe : les événements SSE émis avant toute connexion étaient perdus au premier lancement depuis le démarrage du serveur.

## Non vérifié (banc)
Tout le comportement physique : montée/descente en Z, volume d'un point, retrait entre éléments, suck-back et DI2 réels, position du changement de débit, décalage de la position estimée, délai de R4. Voir `docs/superpowers/BANC-A-TESTER.md`.
