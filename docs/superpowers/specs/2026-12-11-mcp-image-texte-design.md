# MCP : image, aperçu, texte et transformations — conception (2026-12-11)

## Intention
Alexis veut pouvoir demander à Claude des recettes variées en langage naturel, par exemple « mets l'image d'une maison et fais un cordon sur les bords », pour **anticiper les différentes demandes possibles** sans repasser par l'Atelier. Aujourd'hui le MCP ne sait faire ni texte ni image : ces deux outils n'existent que dans l'interface web.

## Objectifs
- Claude trouve une image (avec sa propre recherche), la pose sur le plateau d'une recette et trace des cordons sur ses bords.
- Claude **voit** le résultat et corrige son tracé.
- Claude écrit du texte avec la même police que l'Atelier.
- Claude déplace, agrandit, répète un dessin.
- La recette produite s'ouvre et se modifie dans l'Atelier comme n'importe quelle autre.

## Non-objectifs
- Pas de détection automatique de contours dans le MCP : c'est Claude qui trace (une photo seuillée donne des taches, pas des bords). La détection reste disponible dans l'Atelier.
- Pas de rotation d'un dessin.
- L'aperçu n'est pas un rendu fidèle du dosage : ni largeur réelle de la colle, ni passes de remplissage, ni 3D.
- Pas de bibliothèque d'images dans l'interface.

## Anti-objectifs
- Donner au MCP un accès au robot, au doseur ou au réseau.
- Un dessin qui sort du plateau sans que Claude le sache.
- Un deuxième dessin des lettres qui diverge de celui de l'Atelier.

## Contraintes
- Garanties existantes conservées (`tests/test_mcp_imports.py`) : aucun import matériel ni réseau dans `serveur_mcp/`.
- Les recettes anciennes restent valides ; un enregistrement depuis l'Atelier ne doit pas effacer l'image d'une recette.
- Tout ce que l'utilisateur lit est en anglais.

## Approches
| Approche | Pour | Contre |
|---|---|---|
| **A. Outils Python dans le MCP** (retenue par Alexis) | Même modèle que l'existant, aucun logiciel en plus, application web non requise | Un peu de géométrie en double (JS et Python) |
| B. Le MCP appelle le JavaScript de l'Atelier | Pas de réécriture | Node requis sur chaque machine |
| C. Claude pilote l'interface web | Tout l'Atelier disponible | Lent, fragile, application ouverte obligatoire |

## Livraisons
Trois PR, chacune utilisable seule.

### 1. Image et aperçu
**`importer_image(id_, fichier, u?, v?, largeur_mm?)`**
- `fichier` : chemin d'une image PNG, JPEG ou WebP **sur le PC**. C'est Claude qui la télécharge avant ; le MCP reste sans réseau.
- Par défaut : centrée sur le plateau, 100 mm de large, réduite si elle dépasse (en largeur ou en profondeur).
- Une copie est gardée dans `webapp/data/images/` (non versionné), réduite si très grande ; la recette note `image_fond: {id, u, v, largeur_mm}` (`u`, `v` = centre).
- Une image par recette ; réimporter la remplace. Rappeler avec d'autres valeurs la déplace.
- Renvoie à Claude **l'image telle qu'elle est posée, avec une grille graduée en mm du plateau**, pour qu'il lise les coordonnées directement.
- Refus clairs : fichier absent, pas une image, trop gros.

**`apercu_recette(id_)`**
- Renvoie une image du plateau : image de fond estompée, grille en mm, cordons et points avec leur identifiant (`e1`, `e2`…), contour de la pièce s'il y en a une.
- Les éléments hors plateau sont signalés en rouge et listés en texte.
- Une forme remplie est marquée comme telle ; ses passes ne sont pas dessinées.
- Sans plateau calibré : cadre ajusté au dessin, et c'est dit.

Les instructions du MCP décrivent l'enchaînement : chercher, télécharger, `importer_image`, tracer avec `ajouter_element` (polyligne), `apercu_recette`, corriger, `verifier_recette`.

### 2. Texte, déplacer et redimensionner
**`ajouter_texte(id_, message, hauteur_mm?, u?, v?, profil?)`**
- Même résultat que l'outil Text de l'Atelier : mêmes lettres, mêmes bornes (hauteur 5-200 mm, 80 caractères), un cordon par trait, un point de dosage par « . ».
- `u`, `v` : **centre** du texte (plus simple à demander que le coin) ; centre du plateau par défaut.
- Les caractères sans dessin sont retirés et signalés.
- Les données de la police passent dans un seul fichier lu par l'Atelier et par le MCP ; un test compare les tracés JS et Python.

**`transformer_dessin(id_, decalage_u?, decalage_v?, echelle?, centrer?, elements?)`**
- Tout le dessin, ou les éléments listés ; l'échelle s'applique autour du centre de la sélection.
- Les éléments restent modifiables dans l'Atelier (paramètres mis à jour, pas seulement les points).
- Refus si le résultat sort du plateau, sans rien modifier.
- L'image de fond suit quand on transforme tout le dessin.

### 3. Répéter et image dans l'Atelier
**`repeter(id_, elements, colonnes, lignes, pas_u_mm, pas_v_mm)`** : copies en grille ; refus au-delà de 500 éléments ou hors plateau.

**Atelier** : une recette qui a une image l'affiche en fond, aux mêmes position et taille, avec le panneau Image existant (déplacer, retirer, détecter les contours). Une route en lecture sert le fichier.

## Vérification
Tests pytest sur chaque outil (images synthétiques), parité JS/Python pour le texte, `node --test` pour la partie Atelier. Essai par Alexis de bout en bout avec une vraie demande. Rien à essayer au robot pour le MCP lui-même ; le dosage d'un tracé produit reste à vérifier sur le banc.

## Choix de Claude, à contester
- **Pas de téléchargement par le MCP.** Conséquence : la recherche d'image complète marche dans Claude Code (onglet Code), qui sait télécharger un fichier. Dans Claude Desktop, il faut enregistrer l'image soi-même et donner son chemin.
- Pillow, déjà installé avec `fastembed`, est ajouté explicitement à `requirements-mcp.txt`.

## Laissé au constructeur
Noms des modules, rendu de la grille et des étiquettes, taille des images renvoyées, format du fichier de police, découpage des tâches.
