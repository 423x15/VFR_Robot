# Serveur MCP « recettes »

Permet à Claude (Claude Desktop ou Claude Code) de **créer des recettes de dosage en simulation** à partir d'une demande en langage naturel, de les vérifier, et de **retrouver les recettes proches déjà faites** (avec leurs vidéos publiques). L'équipe ouvre ensuite la recette dans la page Recettes et la lance elle-même, comme n'importe quelle recette.
Conception : [`superpowers/specs/2026-12-09-mcp-recettes-design.md`](superpowers/specs/2026-12-09-mcp-recettes-design.md). Statut : 🔶 simulation / tests ; aucun essai au robot réel (il n'y a rien à essayer : voir ci-dessous).

## Ce que le MCP ne peut pas faire
Aucun outil ne lance, n'arme, ne connecte ni ne déplace le robot ou le doseur. Le paquet `webapp/serveur_mcp/` n'importe ni `services.robot`, `services.doseur`, `services.trajectoire`, ni l'API HTTP, ni les modules réseau ; un test (`tests/test_mcp_imports.py`) le vérifie : analyse statique des imports du paquet, et import réel du paquet dans un sous-processus qui contrôle qu'aucun module robot/doseur/API n'est chargé (le réseau n'est vérifié que statiquement : le SDK MCP lui-même en charge). Il lit et écrit seulement les fichiers de `webapp/data/recettes/`. Pas de suppression de recette non plus (à faire dans l'interface). Tout est local : aucune donnée ne sort du PC.

## Installation (sur le poste qui lance Claude)
**Sans rien connaître : la page Recipes › Live with Claude** affiche un texte à copier dans l'onglet Code de l'app Claude ; Claude fait l'installation (Mac : `Lancer-MCP-VFR.command --install` ; Windows : `Lancer-MCP-VFR.bat --install`).

**À la main (macOS) : double-cliquer sur [`Lancer-MCP-VFR.command`](../Lancer-MCP-VFR.command).** Il utilise le `.venv` du projet, y installe `webapp/requirements-mcp.txt` (SDK `mcp` **< 2** : la 2.x a renommé FastMCP et casse le serveur, + `fastembed`), télécharge le modèle d'embedding (~220 Mo, une fois, rangé dans `webapp/data/modeles/`), enregistre le serveur dans Claude Code (`claude mcp add … --scope user`) et affiche le bloc à coller pour Claude Desktop. Le même fichier sert ensuite de commande à Claude : lancé sans terminal, il démarre le serveur MCP sur stdio (rien n'est affiché, la sortie standard est réservée au protocole).

**À la main (Windows) : double-cliquer sur [`Lancer-MCP-VFR.bat`](../Lancer-MCP-VFR.bat)** (**non essayé sur un PC Windows**). Il crée un environnement séparé `.venv-mcp`, installe les mêmes dépendances, télécharge le modèle, enregistre le serveur dans Claude Code et affiche le bloc pour Claude Desktop. Contrairement au `.command`, il ne sert qu'à installer : Claude lance ensuite directement le Python de `.venv-mcp`. À relancer après une mise à jour qui ajoute une dépendance.

L'app de pilotage n'a besoin de rien de tout cela (`requirements.txt` est inchangé). Après le premier téléchargement, tout tourne hors ligne.

**Claude Desktop** (`claude_desktop_config.json`, menu Claude > Settings > Developer > Edit Config) :
```json
{ "mcpServers": { "vfr-recettes": { "command": "/chemin/vers/VFR_Robot/Lancer-MCP-VFR.command" } } }
```
À la main, sans le lanceur : `cd webapp && ../.venv/bin/python -m serveur_mcp` (le répertoire de travail doit être `webapp/`).

## Voir Claude construire (vue Live)
Dans l'app : **Recipes › Live** (`#/recettes/live`). La page attend, puis affiche la recette que Claude est en train de construire (une recette plus ancienne reste à un clic : « Show the last recipe »), relue chaque seconde (`GET /api/recettes/derniere`), avec la dernière forme ajoutée en orange et sa courbe de débit. Si la recette a une pièce, la vue est en 3D : la pièce se construit forme par forme (`GET /api/piece/{id}/etapes`), puis les cordons se posent dessus. Lecture seule ; « Open in Workshop » charge la recette comme depuis la liste. Sans aucune recette, la page explique comment connecter Claude (aussi via « How to connect Claude » ; texte dans `front/js/pages/recettes/live-modele.js`). Après une mise à jour du code, relancer l'app (`Lancer-VFR-Robot.command`) pour que la route existe.

## Outils
`lister_recettes`, `lire_recette`, `creer_recette`, `modifier_recette`, `ajouter_element` (une forme à la fois : le tracé se construit par étapes), `modifier_element`, `retirer_element`, `remplir_forme`, `ajouter_video`, `verifier_recette`, `estimer_tension`, `chercher_recettes_proches`, `decrire_format_recette`, `creer_piece`, `placer_piece`, `ajouter_cordon_sur_piece`. Formes : ligne, rectangle, cercle, spirale, sinusoïde, polyligne, point ; profils de débit : constant, rampe, sinus (« débit sinusoïdal »), perso.

`remplir_forme` pose l'option « Fill » de l'Atelier sur une forme fermée (écartement, angle, contour) ; les passes sont calculées par le front, donc la durée donnée par `verifier_recette` ne les compte pas (il le signale).

## Pièces à imprimer
À partir d'une demande sur un objet réel (« un cordon autour des caméras d'un téléphone »), Claude peut fabriquer la maquette :
1. `creer_piece` assemble des boîtes, cylindres et contours extrudés, ajoutés ou creusés, et écrit le STL dans **`Téléchargements/VFR parts/`** (l'app garde l'original dans `webapp/data/pieces/`) ;
2. `placer_piece` la pose sur le plateau de la recette ;
3. `ajouter_cordon_sur_piece` trace le cordon sur une face (contour en retrait, ou milieu d'une gorge).

On imprime le STL, on pose la pièce, on ouvre la recette. Si la pièce n'est pas exactement à l'endroit prévu, la déplacer dans l'Atelier (les cordons la suivent), puis « Check position with robot ».
Limites : formes simples seulement (pas de congés 3D ni de surfaces courbes) ; une face percée de plusieurs trous ne peut pas être suivie ; la collision de l'aiguille se voit dans l'Atelier, le MCP ne la contrôle pas. La bibliothèque 3D (`manifold3d`) est dans `requirements-mcp.txt` : relancer `Lancer-MCP-VFR.command --install` après une mise à jour.
Conception : [`superpowers/specs/2026-12-09-mcp-pieces-stl-design.md`](superpowers/specs/2026-12-09-mcp-pieces-stl-design.md).

## Règles à connaître
- **Anonymiser.** La `description` d'une recette dit ce que l'essai montre, jamais pour qui ; pas de nom de client non plus dans `nom`. Le nom n'entre jamais dans l'embedding, mais la description oui.
- **Deux vidéos possibles par recette** : `publique` (essai générique sur pièce imprimée en 3D, YouTube) et `client` (sur la vraie pièce, envoi en privé). La recherche ne renvoie que les URL publiques ; pour les vidéos `client` elle n'indique que leur nombre, avec la mention de ne pas les envoyer.
- **Recherche** : seules les recettes qui ont une `description` sont indexées. Le seuil de similarité (`SEUIL_DEFAUT` = 0,6, `serveur_mcp/index.py`) a été calibré le 2026-12-09 sur un petit échantillon ; Claude juge ensuite les 2-3 candidats. L'index (`webapp/data/index-recettes/vecteurs.json`, non versionné) est dérivé et se reconstruit seul ; une recette saisie à la main dans l'interface est donc trouvée aussi.
- **Estimation de tension** : approximative (modèle linéaire, non vérifié par une pesée). Elle exige `doseur.debit_max_ml_min` dans `webapp/config.json` (débit du stylo à 10 V, en ml/min ; `debit_min_ml_min` facultatif) ; sans lui, aucun chiffre n'est donné. Exemple : cordon de 2 mm à 10 mm/s = 31,4 µl/s, soit 5,4 × le maximum de l'eco-PEN XS 180 (0,35 ml/min) : `verifier_recette` le signale.
- **Vitesse** : l'Atelier fait tourner tous les cordons à la vitesse du Bench (« Heights and speeds »), quelle que soit celle écrite dans la recette ou l'élément ; `verifier_recette` estime le débit avec la vitesse du Bench et signale l'écart.
- **Lecture** : `lire_recette` masque l'URL des vidéos `client` (elle reste dans le fichier et visible dans l'interface).
- Modifier une recette efface son statut « testé en réel » (comportement habituel, la version change).

## Exemples de demandes
« Crée un cordon d'époxy de 2 mm autour d'un carré de 60 mm. » · « Écris-moi un cercle avec un débit sinusoïdal entre 2 et 6 V. » · « Avons-nous déjà fait un potting sur une pièce comme un pneu ? »
