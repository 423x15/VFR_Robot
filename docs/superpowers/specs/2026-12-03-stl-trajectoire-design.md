# Pièce STL → vue 3D → trajectoire (projet 1) : conception

Date : 2026-12-03. Statut : **validée par Alexis le 2026-12-03**. Plan : [`../plans/2026-12-03-stl-trajectoire.md`](../plans/2026-12-03-stl-trajectoire.md). Réalisée en simulation le 2026-12-03 : [`../conformite/stl-trajectoire.md`](../conformite/stl-trajectoire.md).

## Intention
Pour faire de l'edge sealing (puis du potting) sur une pièce, l'importer dans l'app, la voir en 3D, choisir une face et obtenir la trajectoire,
au lieu de la redessiner à la main. Plus tard, un agent texte (« edge sealing on the largest face ») appellera les mêmes fonctions.
Intérêt supposé (à corriger) : démos clients ViscoTec et visibilité du projet.

Découpage décidé : **1. STL → 3D → trajectoire (ce document)** · 2. agent texte · 3. potting (après étalonnage du débit).

## Objectifs
Dans le Workshop : importer un STL, voir la pièce en 3D, cliquer une face horizontale, obtenir un cordon (milieu d'une gorge, ou contour en retrait),
placer la pièce sur le plateau (glisser, pivoter, aussi après coup), enseigner le Z, simuler et lancer comme tout autre cordon.

**Réussi si**, en simulation : sur la pièce test, le cordon du fond de gorge reste à moins de 0,1 mm de la ligne médiane théorique ; l'essai à blanc aboutit ;
un Z de déplacement qui ne franchit pas la pièce est refusé par le serveur.

## Non-objectifs
IA et texte · potting / remplissage · faces inclinées, verticales ou courbes · STEP · Z variable le long du cordon · plusieurs pièces à la fois ·
détection de la position par caméra · vérification du diamètre d'aiguille contre la largeur de gorge (la largeur est affichée).

## Anti-objectifs (échec même si ça « marche »)
- Un cordon issu d'un STL qui descend avec le Z par défaut du plateau, ou un déplacement qui heurte la pièce.
- Une trajectoire fausse sans message : une face non gérée doit être **refusée**, jamais approximée.
- Un fichier de pièce (potentiellement client) commité dans git.

## Contraintes
Robot 3 axes, aiguille verticale, **Z+ descend**. Front JS natif sans build, PC du banc possiblement sans Internet. Tout texte visible en **anglais**.
Tout en simulation d'abord.

## Approches envisagées
| | Principe | Pour | Contre |
|---|---|---|---|
| **A (retenue par Alexis)** | Géométrie en Python, affichage Three.js dans le navigateur | Un seul endroit pour la géométrie, réutilisable par l'agent, testable avec pytest | Aller-retour serveur, une dépendance front |
| B | Tout en JavaScript | Réaction immédiate | L'agent (serveur) ne peut pas réutiliser la géométrie sans la doubler |
| C | Projection 2D sur le plateau, sans 3D | Le moins de travail | Pas de 3D, qui est demandée |

## Pièce test
Boîtier 80 × 50 × 20 mm, gorge sur le dessus : 3 mm de large, 2 mm de profondeur, bord extérieur à 4 mm du bord de la pièce, coins arrondis
(rayon 6 mm à l'extérieur de la gorge, 3 mm à l'intérieur). Ligne médiane : rectangle 69 × 39 mm, rayon 4,5 mm, **≈ 208,3 mm**.
Générée par un script du dépôt (`webapp/tests/`), jamais tirée d'un fichier client. Une variante à coins vifs sert aussi aux tests.

## Géométrie (serveur, sans dépendance nouvelle)
- `services/stl.py` : lecture STL binaire et ASCII. Unité : millimètre. Refus : fichier illisible, vide, > 10 Mo ou > 200 000 triangles.
- `services/piece.py` (pur) : fusion des sommets ; regroupement des triangles voisins coplanaires ; on ne garde que les faces **horizontales tournées vers le haut** ;
  pour chaque face : boucles de bord, aire, hauteur depuis le dessous de la pièce, profondeur sous le sommet de la pièce.
- Deux opérations, qui sont l'interface future de l'agent (avec `lister_faces`) :
  - `ligne_mediane(face)` : face en anneau (une boucle extérieure, une intérieure) de largeur constante ;
  - `contour(face, retrait_mm)` : face à une seule boucle ou bord extérieur d'un anneau, décalé vers l'intérieur.
- Décalage de contour écrit par nous (arêtes décalées, raccord par intersection). Le résultat est **vérifié** : chaque point à la distance voulue des bords
  (tolérance 0,1 mm), sans auto-intersection ; sinon refus avec message. Aucune bibliothèque ajoutée.

## API
- `POST /api/piece` : corps brut = le fichier (pas de dépendance `python-multipart`). Réponse : `{id, nom, dimensions, sommets, triangles, faces}`.
- `POST /api/piece/{id}/trajectoire` : `{face, operation: "centerline"|"outline", retrait_mm}` → boucle(s) en repère pièce, longueur, largeur.
- Stockage `webapp/data/pieces/` (déjà hors git : `webapp/data/` est ignoré). Mêmes protections (PIN, origine) que le reste.

## L'élément dans l'Atelier
Cordon de forme `piece` : `params = {nom, chemin_local, empreinte, pose: {u, v, angle_deg}, hauteur_piece_mm, profondeur_face_mm}`.
Le `chemin` est dérivé de `chemin_local` + `pose` (comme les autres formes paramétriques) : on corrige la position ou l'angle à tout moment, sans rappeler le serveur,
et une recette enregistrée reste utilisable même si le fichier STL a disparu. Déplacer l'élément déplace la pose. L'empreinte de la pièce est dessinée sur le plateau.

## Sécurité du Z
1. **Pas de Z hérité** : un cordon `piece` naît sans Z de dépôt. Dry run, Run et enregistrement du statut « testé » sont refusés tant que le Z n'a pas été saisi
   ou lu sur le robot (« Robot Z » ou « Check with robot »).
2. **Franchissement** : `z_deplacement ≤ z_plateau − hauteur_piece − 5 mm`, où `z_plateau` est le Z de dépôt calibré du Banc. Vérifié **par le serveur**,
   dans `valider_projet` et `POST /api/aller-a` (nouveau champ facultatif `hauteur_piece_mm`). Message en anglais disant quel Z régler.
3. **Pointe pas trop basse** : `z_depot ≤ z_plateau − (hauteur_piece − profondeur_face) + 2 mm`, vérifié par le serveur (second champ `profondeur_face_mm`),
   pour qu'un Z de plateau saisi par erreur ne fasse pas descendre la pointe dans la pièce.
4. Z constant le long du cordon (face horizontale). Un Z enregistré à un arrêt de « Check with robot » s'applique à tout le cordon `piece`.
5. Limite connue : ces contrôles supposent la pièce posée à plat sur le plateau (pas sur un montage surélevé). L'écrire dans le panneau.

## Interface
```
Workshop › [Import part]
┌ vue 3D (tourner, zoomer) : face survolée / choisie surlignée, cordon dessiné ┐ ┌ Part ─────────────────┐
│                                                                              │ │ box.stl 80 × 50 × 20  │
│                                                                              │ │ Faces (list)          │
│  [ 3D | Table ]                                                              │ │ Groove floor · 3 mm   │
└──────────────────────────────────────────────────────────────────────────────┘ │ Path: Centerline      │
                                                                                  │ Length: 208 mm        │
Table : empreinte sur le plateau, glisser + champ « Angle »                       │ [ Create bead ]       │
                                                                                  └───────────────────────┘
```
Après « Create bead », retour à l'Atelier normal : flux, vitesse, hauteur et lancement inchangés. Si les dimensions semblent aberrantes (< 5 mm ou > plateau),
un avertissement rappelle que le fichier est lu en millimètres.

## Dépendance front
Three.js (licence MIT) et `OrbitControls`, **copiés** dans `webapp/front/js/vendor/` (version notée, mention dans `NOTICE.md`), chargés seulement par la vue pièce ;
une `importmap` dans `index.html` résout le nom `three`. Aucun CDN.

## Tests
pytest : lecture binaire / ASCII, fichiers refusés, faces de la pièce test, ligne médiane et contour (valeurs théoriques), faces refusées, routes, refus de franchissement.
`node --test` : pose et chemin dérivé, déplacement, rotation, refus sans Z, recette aller-retour. Navigateur : import, clic sur la face, création, essai à blanc simulé.
Nouveaux essais robot ajoutés à `BANC-A-TESTER.md` (position réelle de la gorge, franchissement, Z enseigné) ; rien n'y sera coché sans essai.

## Laissé à celui qui construit
Découpage des fichiers front, tolérances de regroupement des faces, couleurs et éclairage 3D, libellés exacts, bornes du champ « Angle ».
