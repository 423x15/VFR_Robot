# Remplissage d'une forme fermée (zone de colle) — conception (2026-12-08)

## Intention (mots d'Alexis)
« Si une zone est fermée, pouvoir dire que je veux la remplir, et alors faire comme en impression 3D des allers-retours de cordons […] pour remplir de matière. » Usage : **couvrir une surface pleine, genre zone de colle**. « Je veux pouvoir choisir les cordons fermés à remplir ou pas. »

Succès : on dessine (ou importe d'une image) une forme fermée, on coche « Fill », on voit sur le plateau le parcours qui couvre la zone, et le robot dépose un film de colle continu, sans goutte aux demi-tours ni trou entre les lignes.

## Objectifs
- Sur toute forme fermée (rectangle, cercle, courbe fermée, contour issu d'une image) : un réglage **Fill** activable ou non, **forme par forme**, et aussi **sur plusieurs formes sélectionnées à la fois** (sélection multiple livrée le 2026-12-08 : une image peut créer des dizaines de contours).
- Motif **lignes en zigzag** : lignes parallèles reliées par des **demi-tours arrondis** (pas d'arrêt du robot, pas de goutte en bout de ligne).
- Réglages du remplissage : **écartement** des lignes (mm, ≈ largeur d'un cordon, calé par l'opérateur à l'essai), **angle** des lignes (degrés), **contour** tracé d'abord ou non (case, cochée par défaut).
- **Trous automatiques** : toute autre forme fermée entièrement à l'intérieur d'une forme remplie est un trou que le remplissage contourne. Si cette forme intérieure est elle-même cochée « Fill », elle est remplie à son tour (ex. les deux cercles d'un « O » cochés = disque plein ; seul l'extérieur coché = anneau). **Le bord d'un trou reste un cordon dosé comme les autres** (décision d'Alexis du 2026-12-08 : « cordon au bord ») : pas d'état « zone sans colle » ; le remplissage s'arrête à un écartement entier du bord du trou, comme d'un contour tracé.
- Le remplissage est **lié à la forme** : recalculé quand on modifie, déplace ou redimensionne la forme (ou une forme qui fait trou).
- Affichage sur le plateau du parcours de remplissage (couleur du débit), durée estimée qui le compte, enregistré dans les recettes avec la forme.

## Non-objectifs (première version)
- Motif **concentrique** (contour répété vers l'intérieur) : utile pour les pastilles rondes, mais il demande un décalage de polygone robuste (formes quelconques, trous) sans bibliothèque ; à faire ensuite si le zigzag ne suffit pas. *(Choix de Claude ; Alexis n'a pas répondu à la question, à corriger s'il le veut dès la première version.)*
- Trou sans colle (« zone à ne pas encoller ») : écarté, le bord d'un trou est un cordon.
- Nid d'abeille, grille : laissent des vides ou repassent deux fois, contraires à un film de colle.
- Remplissage d'une forme ouverte, ou d'une forme qui se recoupe elle-même (refusé avec un message).
- Déduire l'écartement de la colle, du débit ou de la vitesse : c'est un réglage.

## Anti-objectifs
- Une goutte à chaque demi-tour (robot qui s'arrête pendant que le doseur continue).
- Des lignes qui ne se rejoignent pas (bandes sèches) ou qui débordent de la forme.
- Un remplissage figé qui ne suit plus la forme après une retouche.
- Un parcours affiché différent de celui que le robot exécute.

## Contraintes du projet
- Front en modules ES natifs sans build, sans dépendance ; logique pure testée par `node --test`. Python : `pyserial`, `pytest`, FastAPI ; demander avant toute nouvelle dépendance.
- Le robot coupe le tracé continu M7 aux virages de plus de 110° (`ANGLE_COIN_M7_MAX_DEG`, `services/robot.py`) : un demi-tour en angle vif = arrêt. D'où les demi-tours arrondis (rayon = écartement / 2), échantillonnés finement.
- **Le serveur ré-échantillonne à 1 mm puis lisse chaque cordon** (`reechantillonner`, `lisser` dans `services/trajectoire.py`, demi-fenêtre de 5 points). Sur des lignes écartées de 1 à 2 mm, ce lissage déformerait les demi-tours et rapprocherait les lignes : un parcours de remplissage doit être exécuté **sans ce lissage** (ou avec un lissage qui ne touche pas à sa géométrie). Le pas de ré-échantillonnage doit rester fin devant l'écartement.
- Vitesse : celle du Banc pour tout le dosage (décision du 2026-12-07) ; débit : celui de la forme (ou de la recette). Hauteurs : comme tout cordon (au-dessus de la surface, pièce STL comprise, contrôle de collision côté serveur inchangé).
- Tout texte visible en anglais ; commentaires et docs en français.

## Approches
- **A. Le remplissage est un réglage de la forme fermée (retenue par Alexis).** La forme garde son contour ; ses réglages de remplissage sont stockés avec elle ; le parcours est recalculé à chaque changement. À l'exécution, la forme devient une suite de cordons ordinaires (contour puis passes de remplissage). Le serveur ne génère rien.
- B. Bouton « Generate fill » qui crée des cordons indépendants : simple, mais le lien avec la forme est perdu (retouche = tout supprimer et regénérer, pénible avec 45 contours d'image). Écartée.
- C. Remplissage calculé par le serveur : aucun gain (l'Atelier doit de toute façon montrer le parcours avant le lancement), plus de travail. Écartée.

## Conception (ce qui est décidé)
- **Modèle** : sur un cordon fermé, un champ `remplissage` (null = pas de remplissage) : `{ motif: "zigzag", ecart_mm, angle_deg, contour: true|false }`. Valeurs de départ : écartement 2 mm, angle 0°, contour coché. Écartement borné (0,3 à 20 mm), angle libre (ramené à 0–180°).
- **Forme fermée** : une forme dont le chemin revient à son départ (rectangle, cercle, courbe `ferme: true`, contours d'image). Les autres n'ont pas l'onglet / la case Fill.
- **Calcul (module pur, front)** : polygone de la forme moins les polygones des formes fermées entièrement à l'intérieur (trous) ; lignes parallèles à l'angle choisi, espacées de l'écartement, rentrées d'un demi-écartement depuis le bord extérieur si le contour n'est pas tracé, d'un écartement entier s'il l'est, et toujours d'un écartement entier depuis le bord d'un trou (cordon dosé) : la ligne voisine touche le cordon sans le chevaucher ; segments rangés en allers-retours ; deux segments voisins reliés par un demi-tour arrondi **quand ce raccord reste dans la zone** ; sinon (trou, forme en U) une nouvelle passe commence : relevé au Z de déplacement puis descente, comme entre deux éléments.
- **Exécution** : une forme remplie est envoyée comme plusieurs cordons à la suite : son contour (si coché) puis chaque passe de remplissage, mêmes réglages (débit, hauteur) que la forme. Le parcours affiché sur le plateau est exactement celui envoyé.
- **Interface** :
  - Vue élément d'une forme fermée : section **Fill** (case « Fill this shape », puis Pattern = Lines, Spacing (mm), Angle (°), « Trace the outline first »).
  - Sélection multiple : la barre « N elements selected » propose **Fill** / **No fill** (applique ou retire le remplissage, réglages par défaut, sur les formes fermées sélectionnées ; une seule annulation).
  - Liste : le détail d'une forme remplie le dit (ex. « Rectangle · filled, 2 mm »), sa durée compte le remplissage.
  - Plateau : passes de remplissage dessinées comme les cordons (couleur du débit), un peu plus fines si besoin de lisibilité.
- **Erreurs (anglais)** : forme qui se recoupe → « This shape crosses itself: it cannot be filled. » ; zone trop petite pour une ligne → remplissage vide signalé (« Too small to fill at this spacing »).

## Décisions de Claude après relecture (à vérifier par Alexis)
- **Débit et hauteur des passes** : constants. Les passes de remplissage prennent le débit de base de la forme (`debit_v`, sinon celui de la recette) et sa hauteur `hauteur_mm` ; un profil de débit (rampe, sinus, peinture) et des hauteurs par point ne s'appliquent qu'au contour. Le panneau le dit (« The fill uses the shape's base flow and height »).
- **Demi-tours** : écartement minimal 1 mm (rayon de demi-tour 0,5 mm, pas en dessous de la tolérance de segmentation du serveur, `simplification_tolerance_mm`). Les passes de remplissage sont envoyées sans simplification qui écraserait les demi-tours. **À essayer au banc avant de livrer** : un remplissage de 20 × 20 mm à 1 et 2 mm d'écartement, vitesse du Banc ; si le robot refuse (`FFFF`, erreur 22) ou s'arrête aux demi-tours, repli : ralentir seulement dans les demi-tours.
- **Chevauchements** : ignorés en première version (deux formes remplies qui se recoupent, un cordon ouvert ou des points dans une zone remplie reçoivent la colle deux fois) ; pas d'avertissement.

## Laissé au constructeur
- Algorithme exact (intersection lignes/polygone avec trous, ordre des passes pour limiter les déplacements, finesse d'échantillonnage des demi-tours).
- Comment le serveur sait qu'un cordon ne doit pas être lissé (champ dans `POST /api/execution`, ou parcours déjà assez fin et lissage qui conserve la géométrie) et l'ajustement des tests serveur correspondants.
- Correspondance entre les cordons envoyés et les numéros d'éléments de la liste (progression « element k of n », refus de collision, numéros affichés) : l'opérateur doit toujours voir le numéro de la forme, pas celui d'une passe.
- Rendu exact, performances avec des dizaines de formes remplies (calcul à la modification, pas à chaque image).
- Migration : les projets et recettes existants n'ont pas de `remplissage` (null).
