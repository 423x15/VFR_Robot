# Vue Live (PR B) — plan

Conception : `../specs/2026-12-09-mcp-recettes-design.md`, section « Construction en direct ». Maquette validée par Alexis le 2026-12-09.

## But
Voir Claude construire une recette : `#/recettes/live` affiche en grand la **dernière recette modifiée**, mise à jour chaque seconde, la dernière forme ajoutée mise en évidence avec sa courbe de débit. Lecture seule ; « Open in Workshop » réutilise le chargement existant (confirmation en deux temps si un dessin non enregistré serait perdu).

## Contraintes
- Aucun lancement ni écriture depuis cette vue. Le MCP ne change pas (il construit déjà élément par élément).
- Textes visibles en anglais.

## Tâches (TDD, un commit chacune)
1. **Serveur** : `recettes.derniere(dossier) -> dict | None` (fichier le plus récent par date de modification, fichiers illisibles ignorés) ; `GET /api/recettes/derniere` (déclarée avant `/{id_}`, renvoie `null` s'il n'y a rien) ; sondage exclu du journal d'accès.
2. **Logique pure** `front/js/pages/recettes/live-modele.js` : `elementChange(avant, apres)`, `dessinSvg(recette, plateau, idNouveau)`, `courbeSvg(element)`, `age(modifie, maintenant) -> {texte, direct}`, `sonder(lire, rendre, delaiMs) -> arreter()` (jamais deux lectures en même temps, une erreur n'arrête pas la boucle).
3. **Page** : sous-page `live` des Recettes (`router.js`), bouton « Live » dans la barre, `recettes/live.js`, styles dans `recettes.css`.
4. **Essai navigateur** : serveur de simulation, recette construite forme par forme via les outils MCP, vue observée.

## À surveiller
Plateau non calibré ; recette vide (juste créée) ; recette supprimée pendant le suivi ; élément abîmé à la main (la vue ne doit pas se figer) ; sortie de la page (le sondage s'arrête).
