# Potting : goutte qui grossit, produit dans la recette, quantité estimée — conception

Date : 2026-12-09. Statut : **proposée à Alexis, qui a répondu « on fait ça sur une branche séparée »** (après fusion des pièces STL). Aucun code écrit.

## Demande (ses mots)
« Pour le potting, ce serait bien de voir dans la vue 3D, quand on fait la simulation, la goutte grossir au fur et à mesure. Est-ce qu'il y a de quoi ajouter la masse volumique des produits dans les recettes, et du coup aussi dans le Workshop ? Afin d'estimer la quantité de matière donnée par le dosage, et aussi pouvoir rentrer la viscosité, etc. Ce sont des paramètres assez importants sur les applications. »

## Ce qui est proposé
1. **Goutte qui grossit** : pendant la lecture de la simulation 3D, un point (potting) est un dôme qui enfle jusqu'à son volume final, avec le compteur en direct. Sans débit maximal connu, elle grossit quand même (taille nominale), sans chiffres.
2. **Produit dans la recette** : Material (existe), **Density** (g/cm³), **Viscosity** (mPa·s), réglables dans le Workshop (« Recipe settings ») et remplis aussi par le MCP (`creer_recette`, `modifier_recette`). Champs facultatifs (anciennes recettes).
3. **Quantité estimée** : par élément et au total, volume (µl) et masse (mg).
   ```
   1  Dot    4 s · 5.0 V      ≈ 12 µl · 14 mg
   2  Bead   31 mm · 3.0 V    ≈  6 µl ·  7 mg
                       Total  ≈ 18 µl · 21 mg
   ```
4. **Débit maximal du doseur** (ml/min à 10 V) : un champ dans le Bench, saisi une fois. Il existe déjà dans la config (`doseur.debit_max_ml_min`, vide), sans interface.

## Calcul
Hypothèse déjà utilisée par `serveur_mcp/debit.py` : débit linéaire, `Q = U/10 × Q_max`. Point : `Q × durée`. Cordon : intégrale du profil de débit sur `longueur / vitesse du Bench` (l'Atelier impose cette vitesse). Masse = volume × masse volumique.

## À savoir
- **Estimation**, à étiqueter « ≈ » tant qu'elle n'a pas été comparée à une pesée.
- **La viscosité est enregistrée et affichée, mais n'entre pas dans le calcul** : l'eco-PEN est volumétrique. Elle jouerait sur l'étalement de la goutte, qu'on ne simule pas.
- Le modèle exact du stylo d'Alexis n'est pas connu : aucun débit codé en dur, aucun chiffre tant que le champ est vide.

## Repères dans le code
- Config : `services/config.py` (`doseur`, `materiau.densite_g_cm3`, `materiau.viscosite_mPas`) ; `api/config.py` (`MateriauParams`) ; rien de tout cela n'est affiché dans le front.
- Recette : `services/recettes.py` (`_REGLAGES_FACULTATIFS`, `_BORNES_FACULTATIFS`) ; Atelier `atelier/projet.js` (`BORNES_RECETTE`), `atelier/panneau.js` (champ « Material »), `atelier/modele.js` (`recetteInitiale`), `atelier/barre.js` (enregistrement).
- 3D : `atelier/scene3d.js` (`cordonsDuTrajet`, `revelation`), `atelier/vue-piece.js` (`cordonTube` : un point `dwell` est une sphère aplatie qui apparaît d'un coup dans `reveler`).

## Plus tard
Calibration à la balance (doser N s, peser) ; vitesse propre à la recette (décision du 07/12 à rediscuter).
