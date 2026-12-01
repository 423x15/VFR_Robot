# Atelier simplifié : outils réduits, panneau contextuel, assistant de hauteur, annuler global — conception

Date : 2026-12-01 · Branche : `feature/retours-z` · Source : `CORRECTIONS-A-FAIRE.md` + échanges avec Alexis du 2026-12-01.

## Intention
Alexis a tout essayé : les fonctions marchent, mais l'Atelier est « un capharnaüm ». Le but de ce lot n'est **pas d'ajouter** :
c'est de **simplifier et guider**. Cas d'usage de référence : poser un téléphone sur le plateau, dessiner un rectangle
autour, arrondir les coins, vérifier avec le robot point par point (on recale l'objet, on règle la hauteur), puis lancer.

Principe : **on crée à gauche, on règle à droite, et à droite on ne voit que l'élément touché.** Les réglages de
fignolage (débit peint, hauteur) ne sont pas des outils à choisir : ils sont dans la vue de l'élément.

## Objectifs
1. Barre de gauche réduite à 6 boutons de création.
2. Panneau de droite en deux vues (liste ↔ élément), sans défilement infini.
3. Courbes : plus de Smooth/Corner, **un rayon par point** (0 = coin vif, défaut).
4. Rectangle : **un seul rayon** commun aux 4 coins.
5. **Assistant de hauteur** pas à pas (« Check with robot »), mis en avant dès qu'une forme est terminée.
6. **Annuler / rétablir global** (Ctrl+Z / Ctrl+Maj+Z, et boutons) pour tout le dessin.

## Non-objectifs (lot suivant)
Poignées de taille du cercle / tours de la spirale ; curseur « dureté » du pinceau ; essais au robot réel (iront dans
`BANC-A-TESTER.md`) ; tout changement serveur.

## Anti-objectifs (échec même si « ça marche »)
- Un robot qui bouge sans un appui explicite de l'utilisateur (ex. assistant lancé automatiquement en fin de tracé).
- Le pavé XY qui revient dans l'Atelier, ou des boutons écrasés illisibles sur iPad (cibles tactiles ≥ 44 px gardées).
- Une ancienne recette (courbes « lisse », repères Z) qui ne s'ouvre plus.
- Du texte visible en français.

## Approches envisagées
- **A — Remanier les modules existants (retenue).** `panneau.js` découpé en vue liste / vue élément ; `apprentissage.js`
  remplacé par l'assistant (réutilise `POST /api/aller-a` et `manuel/pave.js` restreint à Z) ; outils Height et Flow brush
  retirés de la barre ; modèle de courbe simplifié avec migration au chargement. Serveur inchangé. Garde les 349 tests
  du front qui couvrent le modèle ; le changement est surtout d'affichage.
- **B — Réécrire le panneau et la saisie à neuf.** Plus propre en apparence, mais casse la couverture de tests et
  réintroduit des risques déjà réglés (boucles de rappels, glisser, focus). Écartée.
- **C — Garder la structure, juste masquer/replier.** Moins de travail, mais ne règle ni le défilement ni la logique
  « outil Height » qu'Alexis rejette. Écartée.

## Conception

### 1. Barre de gauche
```
Select  V · Dot  P · Bead  C · Curve  U · Line  L · Shape ▸  R
                                                   └ Rectangle R · Circle O · Spiral S · Sine wave N
─────
Demo mode
```
- « Shape » ouvre un petit menu (popover) ; le bouton affiche la dernière forme choisie (ex. « Rectangle ▸ ») et la
  touche du clavier de chaque forme marche toujours directement.
- Retirés : Flow brush (B), Height (H), Import (désactivé). Les touches B et H ne choisissent plus d'outil
  (B garde un rôle : voir § 3, bascule « Paint » de l'élément sélectionné).
- « Freehand bead » devient « Bead » (libellé court ; infobulle « Freehand bead »).

### 2. Panneau de droite : vue liste ↔ vue élément
**Vue liste** (aucune sélection) : `Elements · N`, une ligne compacte par élément (numéro glissable pour réordonner,
nom, durée). En bas, section **Recipe** repliée par défaut (une ligne résumé : `20 mm/s · Z 50 · 3.0 V`, ▸ pour ouvrir
les champs actuels).

**Vue élément** (un élément sélectionné, par le plateau ou la liste) : les autres éléments ne sont pas listés.
```
‹ Back                2 · Rectangle
FLOW     [graphe du profil, nœuds retouchables]
         [Paint]  Constant [3.0] V   Presets ▾ (Ramp, Sine)
HEIGHT   Z 50 mm everywhere            [Check with robot]
SHAPE    Corner radius [8] mm          (rectangle)
         / Amplitude, Periods          (sinusoïde)
         / Open | Closed + point touché (courbe, voir § 4)
─────────────────────────────────────
Defaults: 20 mm/s · Z 50 · 3.0 V   ▸ Edit       (petit, gris)
Move up · Move down · Delete
```
- « ‹ Back » = désélectionner (retour à la liste). Échap reste ARRÊT : jamais utilisé pour revenir.
- **Flow** : le graphe actuel (`graphe.js`) reste ; « Paint » active le pinceau sur **cet** élément (le plateau peint
  au lieu de déplacer ; réglages du pinceau — Flow, Size, Hardness, Strength, Eraser, Undo stroke — affichés sous le
  bouton tant que Paint est actif, alignés). Ramp / Sine passent dans « Presets » ; Custom = retoucher les nœuds du graphe.
- **Defaults** : Speed, Dispense Z, Flow propres à l'élément, repliés en une ligne ; « Edit » les déplie (champs actuels
  avec pastille « hérité »).
- Point (Dot) : Duration et Flow visibles, Height comme ci-dessus.
- Textes d'aide longs → infobulles (`title` + `aria-label` sur les boutons, le libellé reste le nom accessible).

### 3. Pinceau
Même logique de peinture (`peinture.js`, profil `peinture`) ; seul l'accès change (bouton Paint de la vue élément ;
touche B = bascule Paint si un cordon est sélectionné). Le pinceau ne peint que l'élément sélectionné.

### 4. Courbes : un rayon par point
- Modèle : `points_cles: [{u, v, rayon_mm}]` ; plus de `type`. 0 = coin vif. Construction = polyligne dont chaque
  sommet intérieur est arrondi par un arc tangent (code existant des « coin », Bézier supprimé pour les points lisses).
- Plafond du rayon : le raccord n'occupe pas plus de **50 %** d'un segment voisin (au lieu de 45 %), pour que deux
  arrondis voisins puissent se rejoindre. La valeur stockée est **ramenée au plafond** à chaque modification et au
  chargement (fin du « 113,6 mm »).
- Migration au chargement (projet en `localStorage` et recettes) : un point `lisse` devient `rayon_mm: 0` ; un point
  `coin` garde son rayon. La forme d'une ancienne courbe lisse change (assumé, validé avec Alexis).
- Appui sur un point du plateau = le **choisir** (il n'y a plus de bascule Smooth/Corner). Le panneau montre alors
  « Point 3 / 6 » avec : Radius, Add point after, Delete. Sans point choisi : « Tap a point on the table to edit it ».
- Poignée de rayon sur le plateau : inchangée.

### 5. Rectangle : rayon commun
- Un rectangle reste une courbe fermée à 4 points (`params.modele: "rectangle"`). Panneau : un seul champ
  **Corner radius** ; tirer la poignée d'un coin règle les 4. Rayon commun stocké sur chaque point (même valeur).
- Si l'utilisateur ajoute/supprime un point ou déplace un sommet seul, `modele` est retiré : l'élément devient une
  courbe ordinaire (rayons individuels). Pas de bascule « coins indépendants » dans ce lot.

### 6. Assistant de hauteur (« Check with robot »)
**Accès** : bouton de la section Height de la vue élément. **Mise en avant** : quand une forme vient d'être terminée,
la vue élément s'ouvre sur elle et le bouton est en style primaire avec une ligne « Check placement and height with the
robot ». Rien ne bouge sans appui.

**Arrêts (stations)** — calculés, l'utilisateur ne pose rien :
| Élément | Arrêts |
|---|---|
| Rectangle, courbe | chaque point clé ; si arrondi, le **milieu de l'arc** (là où passe la pointe) |
| Ligne | les 2 bouts |
| Cercle | 4 points (haut, droite, bas, gauche, dans l'ordre du tracé) |
| Spirale, cordon libre, sinusoïde | début, fin, et un arrêt tous les ~50 mm de longueur (répartis régulièrement) |
| Point (Dot) | le point |

**Déroulé** (panneau de droite remplacé par l'assistant tant qu'il est ouvert) :
```
Check with robot · Rectangle          ✕ Close
Point 2 / 4                ‹ Previous   Next ›
[ Go to point ]      robot above, at travel Z
Z  [ ▲ Up ]  [ ▼ Down ]   Slow | Fast      Z 47.20 mm
[ Save Z here ]      saved: 47.20 mm  ✓
☐ Area clear, hand on the emergency stop
[mini-profil de Z avec les points enregistrés]
```
- **Go to point** : `POST /api/aller-a` au-dessus de l'arrêt, Z de déplacement. Le point courant est mis en évidence
  sur le plateau (anneau). « Next › » / « ‹ Previous » **amènent le robot** au point voisin (appui explicite = un
  mouvement, comme dans le scénario d'Alexis : « va au deuxième angle ») ; le robot remonte d'abord au Z de
  déplacement (`aller_au_dessus`). Après « Save Z here », le bouton Next devient primaire.
- **Z seulement** : `manuel/pave.js` monté en mode « Z seul » (option à ajouter : pas de flèches XY, 2 vitesses
  Slow / Fast, boutons pleine largeur). Même liaison WebSocket, mêmes autorisations (`autorisationPave`), même case
  « Area clear ».
- **Save Z here** : lit Z du robot ; enregistre sur le point clé (`z_mm`) pour courbe/rectangle, ou comme repère
  `profil_z` à la fraction de l'arrêt pour les autres cordons ; `z_depot_mm` pour un Dot. Refaire un point = y revenir
  (Previous) et réenregistrer.
- Fin (dernier point enregistré ou Close) : retour à la vue élément ; la section Height affiche le mini-profil de Z
  (« Z 46.8 – 47.5 mm, 4 points ») et « Clear heights ».
- Recalage de l'objet : l'utilisateur déplace l'objet physique (cas courant) ou, en vue élément, glisse l'élément sur
  le plateau ; l'assistant garde son point courant et recalcule la position de l'arrêt.
- Garde-fous inchangés : robot connecté, armé, plateau calibré (sinon message clair et boutons de mouvement grisés) ;
  Échap / ARRÊT arrête tout, y compris le JOG Z.

**Retirés** : outil Height, repères Z posés au clic, panneau « Robot » (pavé XY, Go here, Set Z, Clear Z, Add point at
robot, Mark robot position), boutons « Robot Z » à côté des champs Z de l'élément (la section Recipe garde ses boutons
« Robot Z » pour Travel Z / Dispense Z). Le serveur et `hauteur.js` (logique pure des repères) restent.

### 7. Annuler / rétablir global
- Dans `projet.js` : pile d'instantanés `{elements, selection, recette}` (l'état est déjà immuable) ; 50 étapes.
  Ctrl+Z / Cmd+Z = annuler, Ctrl+Maj+Z / Cmd+Maj+Z (et Ctrl+Y) = rétablir ; boutons ↶ ↷ dans la barre des modes.
- Une étape = une action utilisateur : ajouter, supprimer, tout effacer, déplacer (un glisser entier = une étape),
  poignée, réglage d'un champ, trait de pinceau (remplace « Undo stroke » qui devient un simple Ctrl+Z), Z enregistré.
  Les changements de sélection ne créent pas d'étape.
- Pas actif dans un champ de saisie (laisser l'annulation native du texte) ni en mode démo. Vidé au chargement d'une
  recette.

## Contraintes
- JS natif sans build ; tests `node --test "front/tests/*.test.mjs"` et `python3 -m pytest -q` verts ; TDD sur la logique
  pure (arrêts de l'assistant, migration des courbes, rayon commun, pile d'annulation).
- Tout texte visible en anglais ; commentaires en français.
- Sécurité robot inchangée (aucun mouvement automatique, ARRÊT visible partout, Échap = ARRÊT).
- Vérification dans le navigateur (serveur de simulation) avant de conclure, puis démonstration à Alexis avant la PR.

## Laissé au constructeur (choix de l'assistant, à vérifier à la lecture)
- Nom des fichiers : `atelier/assistant-z.js` (logique pure des arrêts + DOM) ; `apprentissage.js` supprimé.
- Pas de 50 mm pour les arrêts des cordons longs ; plafond de rayon à 50 % ; pile de 50 étapes.
- « Next » / « Previous » déplacent le robot (un appui = un mouvement) ; vitesse du JOG Z : Slow 5 / Fast 47 mm/s (niveaux 0 et 2).
- Le bouton « Shape » affiche la dernière forme choisie.
