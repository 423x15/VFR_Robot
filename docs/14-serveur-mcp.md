# Serveur MCP « recettes »

Permet à Claude (Claude Desktop ou Claude Code) de **créer des recettes de dosage en simulation** à partir d'une demande en langage naturel, d'une image ou d'une photo, de les vérifier, et de **retrouver les recettes proches déjà faites** (avec leurs vidéos publiques). L'équipe ouvre ensuite la recette dans la page Recettes et la lance elle-même, comme n'importe quelle recette.
Conception : [`superpowers/specs/2026-12-09-mcp-recettes-design.md`](superpowers/specs/2026-12-09-mcp-recettes-design.md). Statut : 🔶 simulation / tests ; aucun essai au robot réel (il n'y a rien à essayer : voir ci-dessous).

## Ce que le MCP ne peut pas faire
Aucun outil ne lance, n'arme, ne connecte ni ne déplace le robot ou le doseur. Le paquet `webapp/serveur_mcp/` n'importe ni `services.robot`, `services.doseur`, `services.trajectoire`, ni l'API HTTP, ni les modules réseau ; un test (`tests/test_mcp_imports.py`) le vérifie : analyse statique des imports du paquet, et import réel du paquet dans un sous-processus qui contrôle qu'aucun module robot/doseur/API n'est chargé (le réseau n'est vérifié que statiquement : le SDK MCP lui-même en charge). Il écrit seulement les fichiers des recettes, pièces et images (`webapp/data/`, plus la copie des STL à imprimer) ; `importer_image` lit le fichier image dont on lui donne le chemin. Pas de suppression de recette non plus (à faire dans l'interface). Tout est local : aucune donnée ne sort du PC.

## Installation (sur le poste qui lance Claude)
**Un serveur MCP local est enregistré poste par poste** : le compte Claude ne le synchronise pas (seuls les connecteurs distants le sont). Il faut donc l'installer une fois sur chaque ordinateur qui doit s'en servir, celui qui a le dépôt cloné.

**Méthode simple : double-cliquer sur le lanceur** (`Lancer-MCP-VFR.bat` sous Windows, `.command` sous macOS). Il crée l'environnement Python (`.venv-mcp` sous Windows, `.venv` sous macOS), installe `webapp/requirements-mcp.txt` (SDK `mcp` **< 2** : la 2.x a renommé FastMCP et casse le serveur ; + `fastembed`, `manifold3d`, `pillow`), télécharge le modèle d'embedding (~220 Mo, une fois, dans `webapp/data/modeles/`), puis lance **`webapp/installer_mcp.py`**, qui :
1. vérifie Python (3.10+) et les dépendances ;
2. écrit le serveur lui-même dans `~/.claude.json` (Claude Code, y compris l'onglet Code de l'app) et dans `claude_desktop_config.json` (app Claude ; Windows : `%APPDATA%\Claude`, et, s'ils contiennent déjà la config, `Packages\Claude_*\LocalCache\Roaming\Claude` (Microsoft Store) et `%LOCALAPPDATA%\Claude-Data\<paquet>` : constaté sur un PC, où l'app ne lisait que ce dernier), sans toucher au reste du fichier ; copie `*.vfr-sauvegarde` ; un fichier JSON illisible n'est jamais écrasé ;
3. **démarre vraiment le serveur** (poignée de main MCP) et affiche `[OK]`/`[!!]` pour chaque étape, avec la sortie d'erreur du serveur s'il ne démarre pas.
Plus besoin que la commande `claude` soit dans le PATH ni d'éditer un fichier à la main. `python installer_mcp.py --check` ne change rien et ne fait que le test de démarrage. Après l'installation : quitter Claude complètement, le rouvrir, nouvelle conversation. À relancer après une mise à jour qui ajoute une dépendance. (Windows : lanceur **non essayé sur un vrai PC Windows** ; l'installateur Python, lui, est testé.)

**Depuis Claude** : la page Recipes › Live with Claude propose aussi un texte à coller dans l'onglet Code, qui lance `<lanceur> --install`. Ça ne marche que si la session tourne sur le PC concerné : une session cloud ou Linux ne peut ni exécuter un `.bat` ni écrire dans la configuration de ce PC (le texte lui demande de le dire et de renvoyer vers le double-clic).

**Autres clients MCP (ChatGPT, etc.)** : tout client qui sait lancer un serveur MCP local (stdio) convient ; l'installateur affiche la commande à la fin. Sous macOS, le chemin de `Lancer-MCP-VFR.command` suffit comme commande ; sous Windows : commande `.venv-mcp\\Scripts\\python.exe`, arguments `-m serveur_mcp`, variable d'environnement `PYTHONPATH=<dossier>\\webapp`. Ces clients ont leur propre configuration, que l'installateur ne touche pas.

**macOS : dossier protégé.** L'app Claude n'a pas le droit de lancer un programme situé dans Bureau, Documents ou Téléchargements : son journal (`~/Library/Logs/Claude/mcp-server-vfr-recettes.log`) dit `Operation not permitted`, alors que Claude Code, lancé depuis un terminal, y arrive. Déplacer le projet (par exemple `~/Projects`) puis relancer l'installateur, ou autoriser Claude dans Réglages Système > Confidentialité > Fichiers et dossiers. L'installateur prévient s'il est dans un de ces dossiers.

L'app de pilotage n'a besoin de rien de tout cela (`requirements.txt` est inchangé). Après le premier téléchargement, tout tourne hors ligne.

**Claude Desktop** (`claude_desktop_config.json`, menu Claude > Settings > Developer > Edit Config) :
```json
{ "mcpServers": { "vfr-recettes": { "command": "/chemin/vers/VFR_Robot/Lancer-MCP-VFR.command" } } }
```
À la main, sans le lanceur : `cd webapp && ../.venv/bin/python -m serveur_mcp` (le répertoire de travail doit être `webapp/`).

## Voir Claude construire (vue Live)
Dans l'app : **Recipes › Live** (`#/recettes/live`). La page attend, puis affiche la recette que Claude est en train de construire (une recette plus ancienne reste à un clic : « Show the last recipe »), relue chaque seconde (`GET /api/recettes/derniere`), avec la dernière forme ajoutée en orange et sa courbe de débit. Si la recette a une pièce, la vue est en 3D : la pièce se construit forme par forme (`GET /api/piece/{id}/etapes`), puis les cordons se posent dessus. Lecture seule ; « Open in Workshop » charge la recette comme depuis la liste. Sans aucune recette, la page explique comment connecter Claude (aussi via « How to connect Claude » ; texte dans `front/js/pages/recettes/live-modele.js`). Après une mise à jour du code, relancer l'app (`Lancer-VFR-Robot.command`) pour que la route existe.

## Outils
`lister_recettes`, `lire_recette`, `creer_recette`, `modifier_recette`, `ajouter_element` (une forme à la fois : le tracé se construit par étapes), `modifier_element`, `retirer_element`, `remplir_forme`, `ajouter_video`, `verifier_recette`, `estimer_tension`, `chercher_recettes_proches`, `decrire_format_recette`, `creer_piece`, `placer_piece`, `ajouter_cordon_sur_piece`, `importer_image`, `redresser_image`, `apercu_recette`, `ajouter_texte`, `transformer_dessin`, `repeter`. Formes : ligne, rectangle, cercle, spirale, sinusoïde, polyligne, point ; profils de débit : constant, rampe, sinus (« débit sinusoïdal »), perso.

`remplir_forme` pose l'option « Fill » de l'Atelier sur une forme fermée (écartement, angle, contour) ; les passes sont calculées par le front, donc la durée donnée par `verifier_recette` ne les compte pas (il le signale).

## Dessiner à partir d'une image
« Mets l'image d'une maison et fais un cordon sur les bords » :
1. Claude cherche une image et la télécharge lui-même (le MCP n'a pas de réseau) ;
2. `importer_image` la pose sur le plateau d'une recette (100 mm de large au centre par défaut) et la lui montre avec une grille en mm ; une copie est gardée dans `webapp/data/images/` et la recette note `image_fond` ;
3. Claude zoome zone par zone (`apercu_recette(zone=[u_min, v_min, u_max, v_max])`) et place cordons et points en lisant la grille fine ;
4. il zoome à nouveau sur son tracé, compare et corrige (hors plateau en rouge).

**Photo d'une vraie pièce** (carte électronique…) : « Voici ma carte, elle fait 100 × 62 mm, un point sur chaque borne et un cordon autour de la puce. » Claude repère ses 4 coins et appelle `redresser_image` avec les dimensions réelles : la photo est remise à plat et à l'échelle avant tout tracé. Poser ensuite la pièce sur le plateau et vérifier sa position avec le robot (« Check position with robot »).
Pas de modèle de détection (YOLO) : il faudrait des centaines de photos annotées, il ne reconnaîtrait que les composants appris, et les quelques vues zoomées coûtent peu.

Limites : c'est Claude qui vise à l'œil. Un essai à la main sur une photo de carte (2026-12-11) a donné quelques dixièmes de mm sur des repères nets ; rien n'est mesuré sur une pièce réelle. La pièce doit être plate et la photo nette. L'image s'affiche en fond dans l'Atelier (on peut la déplacer ou la retirer, puis enregistrer) et dans la vue Live (`GET /api/images/{id}` ; pas dans la vue 3D d'une recette avec pièce) ; après une mise à jour du code, relancer l'app. La recherche d'image complète marche dans Claude Code ; dans Claude Desktop, enregistrer l'image soi-même et donner son chemin.
Conception : [`superpowers/specs/2026-12-11-mcp-image-texte-design.md`](superpowers/specs/2026-12-11-mcp-image-texte-design.md).

## Écrire du texte
« Écris VISCOTEC en lettres de 25 mm sous la maison » : `ajouter_texte(id_, message, hauteur_mm, u, v)` pose les lettres de l'outil Text de l'Atelier (capitales à un seul trait, un cordon par trait, un point pour « . » et « ! »), centrées en `u`, `v` (centre du plateau par défaut). Refusé s'il ne tient pas sur le plateau. La police est un fichier unique, `front/js/pages/atelier/police.js`, lu par l'Atelier et par le MCP ; `tests/fixtures/texte-parite.json` (produit par `front/tests/generer-parite-texte.mjs`) vérifie que la mise en page Python donne les mêmes tracés que le JavaScript.
Conception : [`superpowers/specs/2026-12-11-mcp-image-texte-design.md`](superpowers/specs/2026-12-11-mcp-image-texte-design.md).

## Déplacer, agrandir, centrer
« Décale tout de 30 mm à droite et agrandis de 20 % » : `transformer_dessin(id_, decalage_u, decalage_v, echelle, centrer, elements)`. Échelle uniforme (0,05 à 20) autour du centre de ce qu'on déplace, puis décalage ; `centrer` met le dessin au centre du plateau ; `elements` limite à quelques éléments (sinon tout le dessin, et l'image de fond suit). Pas de rotation. Les chemins, les paramètres des formes (centre, rayon, points clés, période du débit sinus…) sont transformés ensemble : tout reste modifiable dans l'Atelier. Débit, vitesses, hauteurs, écart de remplissage et recouvrement de jonction ne changent pas. Refusé, sans rien modifier, si le résultat sort du plateau, ou si la recette a une pièce (utiliser `placer_piece`).
Conception : [`superpowers/specs/2026-12-11-mcp-image-texte-design.md`](superpowers/specs/2026-12-11-mcp-image-texte-design.md).

## Répéter un motif
« Le même joint sur 6 pièces, 3 colonnes sur 2 rangées, tous les 40 et 50 mm » : on dessine le motif une fois, puis `repeter(id_, elements, colonnes, lignes, pas_u_mm, pas_v_mm)` en pose les copies sur la grille (l'original reste en place ; pas négatif permis). Les copies s'exécutent **rangée par rangée, après les originaux** : vérifier l'ordre sur `apercu_recette`. Refusé, sans rien modifier, si une copie sort du plateau, si la recette dépasse 500 éléments, si une forme remplie est copiée sans le trou qu'elle contient, ou si la recette a une pièce.
Conception : [`superpowers/specs/2026-12-11-mcp-image-texte-design.md`](superpowers/specs/2026-12-11-mcp-image-texte-design.md).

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
- **Dossiers** (2026-12-11) : la page Recettes range les recettes par dossier (champ `dossier`, souvent un client). Il n'est **jamais** renvoyé par le MCP (`lire_recette`, `lister_recettes`, `chercher_recettes_proches`) et `modifier_recette` ne peut pas l'écrire ; tests dans `test_mcp_outils.py`.
- Modifier une recette efface son statut « testé en réel » (comportement habituel, la version change).

## Exemples de demandes
« Crée un cordon d'époxy de 2 mm autour d'un carré de 60 mm. » · « Écris-moi un cercle avec un débit sinusoïdal entre 2 et 6 V. » · « Avons-nous déjà fait un potting sur une pièce comme un pneu ? »
