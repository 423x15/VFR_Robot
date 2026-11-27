# Recettes — conformité au design (plan 5, 2026-11-27)

Design : `../specs/2026-11-27-recettes-design.md` · plan : `../plans/2026-11-27-recettes.md` · essais robot réel : `../BANC-A-TESTER.md` (section « Recettes »).

Méthode : tests automatiques (`pytest`, `node --test`) + essais dans le navigateur contre le vrai serveur, **robot et doseur simulés**, comparaison côte à côte avec `docs/maquette/maquette.html` (thème sombre, 1280 × 800). **Aucun essai avec le robot réel.**

| Exigence | État | Preuve |
|---|---|---|
| Stockage : un JSON par recette, id slug généré, écriture atomique, id hostile → 404, fichier corrompu ignoré | conforme | `tests/test_recettes.py` (service) |
| API liste / lecture / création / écriture / suppression / export ; 404 et 422 | conforme | `test_api_*` |
| Validation (nom, 500 éléments max, types, nombres finis, réglages numériques) | conforme | `test_validation` |
| Statut « testé en réel » automatique : Lancer réel réussi seulement ; pas après ARRÊT, erreur, essai à blanc, robot simulé, ni si la recette a été enregistrée pendant | conforme (simulation) | `test_marque_teste_…`, `test_pas_de_marquage_…` ; **réel → banc** |
| Page Recettes : recherche, filtres Toutes / Cordons / Potting, Nouvelle recette, cartes (vignette, nom, nb éléments, durée, matériau, statut), Ouvrir / Simuler / Lancer | conforme | navigateur ; `recettes-modele.test.mjs` |
| Ouvrir / Simuler / Lancer passent par l'Atelier, sans lancement automatique | conforme | navigateur (message d'aide, focus sur « Zone dégagée ») |
| Enregistrer depuis l'Atelier (nom, écraser / enregistrer sous), indicateur « Modifié / Non enregistré » | conforme | navigateur ; `atelier-projet.test.mjs` |
| Projet mémorisé au rechargement | conforme | `atelier-memoire.test.mjs` ; navigateur |
| Suppression en deux temps (pas de `confirm()` natif) | conforme | navigateur |
| Exporter | conforme | `test_api_cycle_complet` (en-tête de téléchargement) |

## Revue indépendante (sous-agent Opus) — une passe de corrections
Huit constats, tous corrigés avec un test d'abord : dessin non enregistré perdu après rechargement sur Recettes (le projet partagé est restauré à sa création) ; Ouvrir/Simuler/Lancer remplaçaient le dessin sans confirmation ; mémoire locale d'ancienne forme qui faisait planter l'Atelier (formes validées, recette fusionnée sur les défauts) ; fichier de recette abîmé → 500 (liste robuste, id pris du nom de fichier, formes et bornes validées côté serveur) ; course `marquer_teste` / `enregistrer` (verrou + fichier temporaire unique) ; « testé » posé sur une version non lancée par l'opérateur (`recette_version` exigée et comparée à celle du disque) ; instantané pris après la réponse du serveur ; doseur simulé + robot réel ne marque plus.
Suites : `pytest` 280, `node --test` 214.

## Écarts assumés
- **Filtre « Importées » et statut « Importée · non testée »** : absents (pas d'import de fichier dans cette version) ; le libellé est prêt dans `recettes/modele.js`.
- **Exporter / Supprimer** : ajoutés aux cartes, absents de la maquette (la spec § 7.4 les demande).
- Cartes de 280 px minimum : le badge et les liens passent sur deux lignes à cette largeur (une ligne dès ~300 px).
- Le serveur fait confiance au client pour `recette_id` (banc à un opérateur) ; la garantie « dessin non modifié » est côté Atelier.
