# MCP : pièces à imprimer (STL) — conception

Date : 2026-12-09. Statut : **à approuver** avant tout code. Complète [`2026-12-09-mcp-recettes-design.md`](2026-12-09-mcp-recettes-design.md).

## Pourquoi
Un client décrit son besoin (« déposer un cordon d'époxy autour des caméras d'un téléphone »). Aujourd'hui Claude prépare la recette, mais Alexis doit encore trouver ou dessiner un STL pour avoir quelque chose à filmer.

But : à partir de la description, Claude produit **le STL à imprimer** et **la recette complète** (pièce posée sur le plateau, cordons dessus, débit réglé). Alexis imprime, pose la pièce, ouvre la recette et filme.

## Objectifs
- Claude crée une pièce simple (dos de téléphone avec caméras, boîtier à gorge, capot, disque) en assemblant des formes.
- Le STL est disponible comme fichier à envoyer à l'imprimante.
- La recette s'ouvre dans l'Atelier avec la pièce et les cordons déjà en place.
- Les cordons tombent exactement sur la pièce (gorge ou contour d'une face), sans calcul à la main.

**Réussi si**, en simulation : « un cordon autour des trois caméras d'un dos de téléphone » donne un STL fermé, ouvrable dans un trancheur, et une recette qui s'ouvre avec la pièce et trois cordons sur les caméras, essai à blanc accepté.

## Non-objectifs
- Pas de CAO : pas de congés 3D, de filetages, de surfaces courbes ni d'import STEP.
- Pas de reproduction fidèle d'un produit : une maquette reconnaissable suffit.
- Pas de pilotage de l'imprimante 3D (ni tranchage ni envoi).
- Vitesse propre à la recette et masse volumique enregistrée dans la recette : **plus tard** (voir « Reporté »).

## Anti-objectifs (échec même si « ça marche »)
- Le MCP gagne un chemin vers le robot ou le doseur (le test d'imports reste vert, sans exception ajoutée).
- Une pièce non fermée ou en plusieurs morceaux est enregistrée sans message.
- Un cordon à côté de la pièce, ou sur une face non gérée « à peu près » : on refuse.
- Un nom de client dans le nom du fichier STL.

## Approches considérées
| Approche | Pour | Contre |
|---|---|---|
| **Formes assemblées avec `manifold3d` (retenue par Alexis)** | Ajouter ou creuser des formes couvre la plupart des demandes ; maillage fermé | Une dépendance de plus, côté MCP |
| Gabarits fixes | Aucune dépendance, très fiable | Chaque nouveau besoin demande du code |
| OpenSCAD / CadQuery, Claude écrit le script | Le plus puissant | Lourd à installer, exécute du code généré |

## Contraintes
- `manifold3d` va dans `webapp/requirements-mcp.txt` seulement (4.0.0 est la dernière version publiée au 2026-12-09 ; installation et API **à vérifier** à l'implémentation). Le PC du banc sans MCP n'en a pas besoin.
- Réutiliser `services/stl.py`, `services/piece.py`, `services/relief.py` (purs) et `services/recettes.py`. `services/trajectoire_relief.py` reste interdit au MCP (il importe l'exécution).
- Texte visible en anglais.
- Comme les autres outils, le MCP écrit sur la machine où il tourne : la recette n'apparaît que dans l'app de cette machine.

## Outils ajoutés

### `creer_piece(nom, formes)`
`formes` est une liste appliquée dans l'ordre. Chaque entrée ajoute (`ajouter`) ou creuse (`retirer`) :
- **boite** : centre `[u, v]`, `largeur_mm`, `profondeur_mm`, `rayon_coin_mm` facultatif ;
- **cylindre** : centre `[u, v]`, `rayon_mm` ;
- **extrusion** : contour libre `[[u, v], …]`.

Toutes ont `z_bas_mm` et `hauteur_mm`. `paroi_mm` facultatif transforme une boîte ou un cylindre en anneau : c'est ainsi qu'on fait une gorge ou une collerette en une seule forme.

Repère : u à droite, v vers l'opérateur (comme le plateau), z vers le haut, dessous de la pièce à z = 0.

Réponse : identifiant de la pièce, dimensions, chemin du STL à imprimer, et la **liste des faces** utilisables (hauteur, nature, largeur de gorge, centre et taille de chaque face, pour que Claude choisisse sans deviner).

Refus, avec un message qui dit quoi corriger : résultat vide, en plusieurs morceaux, plus grand que le plateau, rien posé à z = 0. Avertissement : paroi de moins de 0,8 mm (difficile à imprimer).

### `placer_piece(id_recette, id_piece, u, v, angle_deg)`
Pose la pièce dans la recette, au centre du plateau par défaut. Écrit le champ `piece` complet attendu par l'Atelier (`id`, `nom`, `pose`, `z0: null`, `marge`, `hauteur_max`, `empreinte`, `point_haut`). Refus si l'empreinte sort du plateau.

### `ajouter_cordon_sur_piece(id_recette, face, operation, retrait_mm, profil)`
`operation` : `centerline` (milieu d'une gorge) ou `outline` (contour d'une face, en retrait). Calcul par `services/piece.py`, puis placement selon la pose. L'élément créé est un cordon libre ordinaire, retouchable dans l'Atelier.

Pour un tracé libre ou des points sur la pièce, `ajouter_element` existe déjà.

### Outils existants
`verifier_recette` signale en plus un cordon ou un point hors de l'empreinte de la pièce. `decrire_format_recette` décrit les formes. Les instructions du serveur disent l'ordre : créer la pièce, créer la recette, placer, cordons, vérifier.

## Fichier à imprimer
Copie dans `~/Downloads/VFR parts/<nom>-<identifiant>.stl` (choix du constructeur, faute de préférence), et original dans `webapp/data/pieces/<identifiant>.stl` comme les pièces importées. Claude donne le chemin dans sa réponse.

## Changement dans l'interface : les cordons suivent la pièce
Aujourd'hui, déplacer ou tourner la pièce dans l'Atelier laisse les cordons où ils étaient. Or la pièce imprimée sera posée à la main, rarement à l'endroit prévu : il faut pouvoir ajuster sa position à l'écran sans tout redessiner.

Proposition : déplacer ou tourner la pièce emporte les éléments situés dans son empreinte ; « Undo » annule les deux ensemble. Les éléments hors de la pièce ne bougent pas. Une forme paramétrique qu'on ne peut pas tourner telle quelle devient un cordon libre.

## Reporté (second temps)
- **Vitesse dans la recette** : l'Atelier impose celle du Bench (décision du 2026-12-07). À rediscuter.
- **Masse volumique dans la recette** : elle n'est aujourd'hui que dans le Bench.
- **Tension calculée** : `estimer_tension` ne répond rien tant que `doseur.debit_max_ml_min` est vide dans la config. Il suffit de le saisir ; aucun code à écrire.

## Tests
pytest, test d'abord : chaque forme et `paroi_mm` ; chaque refus ; STL relu par `services/stl.py`, maillage fermé ; faces d'un boîtier à gorge créé par l'outil, ligne médiane aux dimensions attendues ; pose et cordon en repère plateau ; recette relue par `services/recettes.py` ; imports interdits. `node --test` : les éléments suivent la pièce (translation, rotation, annulation, élément hors pièce inchangé). Navigateur : ouvrir la recette générée, voir la pièce et les cordons, essai à blanc simulé.

## Limites connues
- La collision de l'aiguille avec la pièce n'est pas contrôlée par le MCP : l'Atelier la montre à l'ouverture.
- La position réelle de la pièce se vérifie au robot (« Check position with robot »).
- Aucun essai au robot réel ni impression prévus par ce travail : l'impression d'une première pièce reste à faire par Alexis.

## Laissé au constructeur
Découpage des fichiers, nombre de segments des arrondis, noms exacts des champs de réponse, libellés des messages, installation de `manifold3d` en CI.
