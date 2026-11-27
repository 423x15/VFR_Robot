# Mode démo salon — design court

Date : 2026-11-27 · Statut : **à approuver** · Étape 6 de `REPRISE.md` · Spec mère : `2026-11-25-refonte-frontend-design.md` § 7.2

## Intention
En salon, le commercial tend l'iPad et le stylet au prospect (consigne donnée à l'oral : « dessinez ce que vous voulez »). Le prospect trace ; **le commercial** lance ; le robot dépose le tracé. Tout ce qui peut détourner l'attention du plateau est masqué.

## Décision structurante
**Ce n'est pas une page de plus** : c'est l'Atelier en « mode démo » (un état, pas une route). Sortir du mode redonne l'Atelier tel quel, avec ses éléments.

## Comportement
- **Entrée** : bouton « Mode démo » (Atelier). Une fenêtre demande de cocher « Zone dégagée, main sur l'arrêt d'urgence » (une seule fois pour la session de démo) ; réglages = ceux de la recette courante de l'Atelier. Si le dessin courant est non enregistré, on le dit avant d'entrer (il est effacé de l'écran de démo, pas détruit : retrouvé à la sortie).
- **Écran** : plateau blanc seul, plein écran. Visibles : **Effacer**, **Lancer**, **ARRÊT** (jamais masqué), rappel permanent « Zone dégagée confirmée », bandeau d'erreur serveur, « Quitter » discret. Masqués : navigation, badges, position, thème, outils, panneau, liste, graphes, durées, barre du bas de l'Atelier.
- **Dessin** : toujours actif, sans outil ni mode. Un trait = un cordon libre, un appui bref = un point ; **chaque tracé est validé tout seul** au relevé du stylet. Pas de « Valider le tracé ».
- **Lancer** : bouton en deux temps (4 s pour confirmer, comme l'Atelier). Désactivé si robot non armé, plateau non calibré, rien de dessiné, exécution en cours. Pendant l'exécution : progression simple + ARRÊT. À la fin, message « Terminé » ; Effacer pour recommencer.
- **Sortie protégée** : appui long (~2 s) sur « Quitter ». Pas de PIN. Pendant une exécution, la sortie est refusée.
- **Sécurité (pas seulement du masquage)** : en mode démo les raccourcis d'outils sont désactivés, la sélection/déplacement/suppression d'éléments aussi, « Enregistrer » et « Essai à blanc » ne sont pas accessibles. Échap reste l'ARRÊT global.

## Hors périmètre / plus tard
- **Débit selon la pression du stylet** (souhaité, après ce plan) : à l'enregistrement d'un trait on pourrait garder `pressure` par point (Pointer Events, Apple Pencil) et en tirer un profil de débit « perso » (profils existants). Non fait ici ; seul garde-fou : ne pas jeter l'information `pressure` dans la saisie sans y penser.
- Import de fichiers, plusieurs recettes de démo, choix du matériau à l'écran : non.

## Approches considérées
A. Page dédiée réutilisant les modules : écartée (écran en plus, que vous ne voulez pas). B. **État « démo » de l'Atelier + désactivation réelle des fonctions (retenue)**. C. Page autonome : écartée (duplication).

## Tests prévus
Logique pure testée (TDD) : désactivation des outils/raccourcis, validation automatique d'un tracé, règles d'activation de Lancer, refus de sortie en exécution. Puis essai navigateur en simulation (entrée, tracé, Lancer, sortie), revue indépendante, tableau de conformité. Essais robot réel ajoutés à `BANC-A-TESTER.md`.

## Appels de ma part (à corriger si besoin)
Appui long 2 s ; 4 s de confirmation ; case « Zone dégagée » à l'entrée ; tracé auto-validé ; dessin non enregistré conservé à la sortie ; « Quitter » refusé pendant une exécution.
