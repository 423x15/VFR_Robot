# Exécution multi-éléments (plan 4) — design

Complète la spec `2026-11-25-refonte-frontend-design.md` (§ 5 Exécution, § 7.1 barre du bas, § 11 backend). Écrit le 2026-11-26 d'après la conversation avec l'utilisateur.

## Intention
Rendre actifs **Lancer** et **Essai à blanc** de l'Atelier : exécuter la liste d'éléments dessinée (points de dosage et cordons) avec déplacements à vide au Z de déplacement, sur le pipeline qui a déjà fait ses preuves au banc (`executer_cordon`, tracé M7, dosage par flashs, suck-back, défaut DI2).

## Décision de l'utilisateur
**Tout est fait et testé en simulation d'abord** (pour finir la webapp). Chaque point qui ne se prouve qu'avec le robot réel est consigné dans **un seul fichier**, `docs/superpowers/BANC-A-TESTER.md`, que l'utilisateur déroulera plus tard au banc. Aucune exigence de séance au banc pour livrer ; le code n'enlève aucune des protections existantes (robot armé, case « zone dégagée », ARRÊT), donc l'exécution sur le robot réel n'est pas bloquée par le code mais reste **non validée** tant que le fichier n'est pas déroulé.

## Objectifs / non-objectifs / anti-objectifs
- **Objectifs** : liste d'éléments exécutée dans l'ordre ; Z de déplacement entre éléments ; point de dosage (placer, descendre, doser `duree_s`, retrait, remonter) ; cordon avec profil de débit le long du parcours ; essai à blanc (mêmes mouvements, aucun dosage) ; progression par élément ; ARRÊT inchangé.
- **Non-objectifs** : reprise après arrêt (R4 = annulation, constaté) ; optimisation de l'ordre ; vitesse à vide réglable ; recettes (plan 5) ; mode démo (plan 6).
- **Anti-objectifs** : toucher au comportement d'un cordon seul déjà validé (la route `POST /api/trajectoire` reste telle quelle) ; une pointe qui traîne dans la matière (jamais de déplacement XY en dessous du Z de déplacement entre éléments) ; un dosage qui démarre sans que le robot soit arrivé.

## Approches
| | Approche | Verdict |
|---|---|---|
| A | **Le serveur reçoit la liste complète** (réglages déjà résolus) et boucle : par élément, monter, se placer, descendre, exécuter. | **Retenue** : un seul arrêt possible (stop_event), aucune course entre l'interface et le robot, testable avec robot/doseur factices. |
| B | Le front enchaîne N appels `POST /api/trajectoire` | Rejetée : un plantage ou un onglet fermé laisse le robot au milieu, pas de Z de déplacement, pas de points. |
| C | Générer un programme Janome (R1/R3) | Rejetée : non validé, non nécessaire. |

## Contrat (partie jouée par le serveur)
`POST /api/execution` : `{elements, z_deplacement_mm, sans_dosage}`.
- Cordon : `{type:"cordon", points:[[u,v]…], tensions:[V…] (même longueur), vitesse_mm_s, z_depot_mm}` ; coordonnées **repère du plateau** (mm).
- Point : `{type:"point", x, y, duree_s, debit_v, z_depot_mm}`.
- Les tensions par point sont calculées **côté interface** (une seule implémentation : `tensionA`), le serveur les interpole (`interpoler_tensions`, déjà en place).
- Refus **avant le moindre mouvement** : élément hors plateau/course (message avec n° d'élément et de points), `z_deplacement_mm >= z_depot_mm` (Z+ descend), tensions hors 0–10 V, durées/vitesses hors bornes, liste vide, robot non armé (403), exécution déjà en cours (409), services absents (503).
- Événements SSE existants (`pos`, `fin`, `erreur`) + `element` `{index, total, type}` au début de chaque élément. `POST /api/stop` inchangé (doseur coupé, R4).

## Déroulé serveur
Pour chaque élément : (1) monter au Z de déplacement puis XY à ce Z (`_deplacer_doucement(..., z_en_dernier=False)`) ; (2) cordon → `executer_cordon` existant avec ses réglages, **sans** retour 0/0/0 ni `on_fin` intermédiaires ; point → descendre au Z de dépôt, `attendre_suckback`, débit, `doser(duree_s)` attendu en entier, `couper_dosage`, pause + `retraire`, remonter ; (3) en cas d'erreur ou d'arrêt : dosage coupé, boucle interrompue, `erreur`. Après le dernier élément : remonter, retour position initiale (Z d'abord), `fin`.

## Interface
Barre du bas : Lancer et Essai à blanc actifs seulement si robot connecté **et armé**, doseur connecté (sauf essai à blanc), ≥ 1 élément, aucune exécution en cours, **case « Zone dégagée, main sur l'arrêt d'urgence »** cochée. Lancer demande une **confirmation en deux temps** (le bouton devient « Confirmer le lancement », expire en 4 s) ; Essai à blanc part directement. Pendant l'exécution : édition du plateau verrouillée, « Élément 3 / 7 · Cordon », position en direct, ARRÊT inchangé. Enregistrer dans Recettes reste grisé (plan 5).

## Laissé au constructeur
Noms internes ; découpage de `executer_cordon` pour en extraire la conversion de repère (comportement identique, tests existants verts) ; styles du bandeau de progression.
