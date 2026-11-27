# Recettes — design (plan 5)

Complète la spec § 7.4 de [`2026-11-25-refonte-frontend-design.md`](2026-11-25-refonte-frontend-design.md). Décisions validées avec l'utilisateur le 2026-11-27.

## Pourquoi
Préparer des démos à l'avance et les rejouer : aujourd'hui le projet de l'Atelier est perdu au rechargement et la page Recettes est vide (« bientôt »).

## Périmètre
- **Oui** : stockage serveur, liste en cartes, Ouvrir / Simuler / Lancer / Exporter / Supprimer, enregistrement depuis l'Atelier, statut « testé en réel » automatique, projet mémorisé dans le navigateur.
- **Non (plus tard)** : import de fichier, filtre « Importées », mode démo salon (plan 6).
- **Anti-objectif** : un second chemin d'exécution. Tout lancement passe par l'Atelier.

## Approches
1. **Passer par l'Atelier (retenue)** : « Simuler » et « Lancer » chargent la recette dans l'Atelier et réutilisent son flux (confirmation en deux temps, progression, ARRÊT, verrous). Un seul chemin à valider au banc.
2. Exécuter depuis la carte : écartée, elle duplique les protections.

## Données
Un fichier `webapp/data/recettes/<id>.json` par recette (écriture atomique ; `id` = slug `[a-z0-9-]` généré à la création, jamais le nom brut) :
```
{ id, nom, materiau, reglages{vitesse_mm_s, z_depot_mm, z_deplacement_mm, debit_v, duree_point_s},
  elements[] (modèle de l'Atelier, repère plateau u/v en mm), cree, modifie,
  version (entier, +1 à chaque enregistrement), teste_reel (bool), teste_version }
```
`statut` dérivé : *Testé en réel* si `teste_reel` et `teste_version == version` ; sinon *Simulation seulement*. (« Importée · non testée » viendra avec l'import.)
`categorie` dérivée : *cordons* si au moins un cordon, sinon *potting*.

## API (`/api/recettes`, protégée par la session comme le reste)
`GET` liste (résumés : id, nom, matériau, nb éléments, durée estimée, statut, catégorie, modifié, éléments pour la vignette) · `GET /{id}` · `POST` crée · `PUT /{id}` enregistre (version +1) · `DELETE /{id}` · `GET /{id}/export` (téléchargement JSON). Validation : nom non vide ≤ 80 car., ≤ 500 éléments, nombres finis, coordonnées bornées ; 404 si absente, 422 sinon.

## Statut « testé en réel » (automatique)
`POST /api/execution` accepte un champ optionnel `recette_id`. Le serveur retient la `version` de la recette au lancement. À la fin **réussie** (`fin`, pas d'erreur, pas d'ARRÊT) d'une exécution **réelle** (robot non simulé, `sans_dosage` faux), il pose `teste_reel = true` et `teste_version = version retenue`, seulement si la version n'a pas changé entre-temps. Tout enregistrement incrémente `version` : le statut retombe. Côté Atelier, `recette_id` n'est envoyé que si le projet n'est **pas modifié** depuis son enregistrement (comparaison du JSON du projet à l'instantané enregistré) ; sinon aucun marquage. Le serveur fait confiance au client (banc à un opérateur).

## Front
- **Page Recettes** (`front/js/pages/recettes.js` + dossier `recettes/`) : barre (recherche, filtres Toutes / Cordons / Potting, **Nouvelle recette**), grille de cartes comme la maquette (vignette SVG du tracé, nom, nb éléments, durée, matériau, pastille de statut, actions).
- **Vignette** : SVG calculé côté client depuis les éléments (aucune image stockée).
- **Ouvrir** : charge la recette dans le magasin de l'Atelier (`projet.charger`), mémorise l'id, navigue vers l'Atelier. **Simuler** = ouvrir puis Essai à blanc ; **Lancer** = ouvrir puis Lancer avec sa confirmation habituelle (l'Atelier ne lance rien sans clic). **Nouvelle recette** = projet vide dans l'Atelier. **Supprimer** : confirmation en deux temps dans la page (pas de `confirm()` natif, qui bloquerait ARRÊT).
- **Atelier** : « Enregistrer dans Recettes » demande un nom (pré-rempli si recette ouverte ; propose Écraser ou Enregistrer sous). Le projet courant est mémorisé dans `localStorage` (survit au rechargement). Indicateur « modifié ».
- **Thème/maquette** : la page suit la maquette (`docs/maquette/maquette.html`, écran Recettes), clair et sombre ; polices et tokens existants, pas d'emoji.

## Laissé au constructeur (mes choix)
Slug = nom normalisé + suffixe court ; durée affichée via `dureeTotale` ; tri par date de modification décroissante ; recherche sur nom et matériau ; format d'export = le JSON tel que stocké.

## Essais au banc à ajouter
Un Lancer réel d'une recette enregistrée pose bien « Testé en réel » à la fin ; un ARRÊT ne le pose pas ; une retouche enregistrée l'efface.
