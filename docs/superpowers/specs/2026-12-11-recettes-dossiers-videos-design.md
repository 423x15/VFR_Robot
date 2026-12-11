# Page Recettes : un seul bouton Open, liens vidéo, dossiers — design court

Date : 2026-12-11. Taille : moyenne (un champ, une route, la page Recettes). Statut : à approuver par Alexis.

## Intention
Les trois boutons Open / Simulate / Run des cartes font la même chose : ils chargent la recette dans l'Atelier, qui garde seul la
confirmation, Run, Dry run et la simulation 3D. Ils n'apportent rien, alors que les actions utiles (Export, Delete) sont minuscules.
Avec beaucoup de recettes, faire défiler toutes les cartes devient pénible : il faut pouvoir les ranger (téléphones, démos de salon, un client…).
Les liens vers les vidéos d'une recette existent dans les données mais ne sont ni visibles ni éditables dans l'interface.

## Buts
- Un seul bouton **Open** par carte (intention `null`) ; Simulate et Run disparaissent de la page.
- Voir et éditer les liens vidéo d'une recette depuis la carte.
- Ranger les recettes dans des dossiers (un niveau), filtrer par dossier.
- Un menu « ⋯ » : Export, Delete, Move to…, Duplicate.

## Non-buts / anti-buts
- Pas de sous-dossiers, pas de dossiers vides, pas de renommage de dossier (v1 : on déplace les recettes vers un autre nom).
- Pas de lancement depuis la page Recettes (un seul chemin d'exécution, par l'Atelier).
- Ranger ou ajouter une vidéo ne doit **jamais** faire perdre « testé sur le robot réel » ni changer la version.
- Le nom d'un dossier (souvent un client) ne doit jamais arriver au MCP, donc à Claude.

## Approches considérées
- **A (retenue)** : champ texte `dossier` sur chaque recette ; les dossiers sont déduits des recettes. Une seule source de vérité.
- B : fichier `dossiers.json` séparé (dossiers vides, ordre) ; deux sources de vérité, orphelins à la suppression ou à l'import.
- C : réutiliser les `tags` ; plusieurs par recette et visibles du MCP, ne convient pas.

## Conception
**Données.** `dossier: str` (facultatif, 1 à 40 caractères après nettoyage, absent ou vide = « Unsorted »). `videos` existe déjà
(10 au plus : `url`, `visibilite` `publique` | `client`, `note`).

**API.** `PATCH /api/recettes/{id}/meta`, corps `{dossier?, videos?}`. Valide avec les règles existantes (`_valider_video`),
écrit sous le verrou, **ne change ni `version`, ni `teste_reel`, ni la date du fichier** (même principe que `marquer_teste`, pour que la vue
Live ne saute pas dessus). `GET /api/recettes` renvoie `dossier` et `videos` dans chaque résumé. Un `PUT` sans le champ le conserve (comportement
actuel de `{**ancienne, **v}`). `dossier` n'entre **pas** dans `CHAMPS_META` : le MCP ne peut ni le lire ni l'écrire.

**MCP.** `lire_recette` retire `dossier` de sa réponse ; `lister_recettes` n'en parle pas ; `modifier_recette` le conserve tel quel. Un test
verrouille ces trois points.

**Front** (`recettes.js`, textes en anglais).
- Rangée de puces sous la barre : `All n`, un dossier par nom (casse ignorée à la comparaison), `Unsorted n` ; combinée avec la recherche et Beads/Potting.
- Carte : vignette, nom, méta, statut, **▶ n** si vidéos, **⋯**, bouton **Open**. Open garde la confirmation « Replace? » existante si un dessin non enregistré existe.
- ▶ (et « Add a video link » dans le menu) ouvre un petit panneau : liens (nouvel onglet), note, visibilité, ajout, suppression. Visibilité par défaut : **Customer-only**.
- Menu ⋯ : Export ; Delete (deux temps, comme aujourd'hui) ; Move to… (dossiers existants, « New folder… », « Unsorted ») ; Duplicate.
- **Duplicate** = `GET` + `POST` (nom « <nom> (copy) », statut « testé » remis à zéro par `creer`) puis `PATCH` meta pour copier `dossier` et `videos`. L'image de fond est partagée par id (le fichier n'est pas dupliqué).

## À la charge du constructeur
- Disposition exacte du panneau vidéo et du menu sur iPad (cibles tactiles assez grandes).
- Texte des messages d'erreur (tous en anglais).
- Documentation : `docs/06-webapp-api.md`, `docs/14-serveur-mcp.md` (rappel : dossier non exposé), journal.

## Vérification prévue
- pytest : PATCH ne change ni version ni statut « testé » ni mtime ; validation des vidéos ; `dossier` invalide refusé ; non-fuite MCP ; PUT conserve `dossier`.
- node : filtrage par dossier, comptes des puces, dédoublonnage de casse.
- Essai par Alexis en simulation avant PR. Rien à essayer sur le robot (aucun chemin d'exécution touché).
