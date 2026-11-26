# Atelier — conformité à la maquette et à la spec (plan 3, 2026-11-26)

Méthode : page `#/atelier` servie par le vrai serveur (robot et doseur simulés) comparée à `docs/maquette/maquette.html` (ouverte en `file://`), à 1280 × 800 (clair et sombre) et à 768 × 1024 ; chaque fonction ci-dessous a été **essayée dans le navigateur**, sauf mention contraire. Les tests unitaires (`node --test`, 168 verts) couvrent la logique pure.

**Limite générale** : les gestes ont été faits à la **souris** (vrais événements) et par **événements pointer synthétiques de type stylet** ; le stylet réel, le doigt, le pincement, l'Apple Pencil et l'iPad ne sont **pas testés** (`setPointerCapture` n'est pas exercé par des événements synthétiques).

## Spec § 7.1 — fonctions

| Fonction | État | Preuve |
|---|---|---|
| Outils V, P, C, L, R, O, S, N (raccourcis) | conforme | touches C, L, Suppr essayées ; table des raccourcis testée ; ignorés dans un champ et après changement de page |
| Importer grisé | conforme | bouton désactivé |
| Un tracé = un élément séparé | conforme | 8 outils tracés puis validés : point×2, ligne, rectangle, cercle, spirale, sinusoïde, cordon libre |
| Canvas aux dimensions du plateau (320 × 300) | conforme | puce « Plateau 320 × 300 mm » ; « Course … · non calibré » sans calibration (testé en pur) |
| Grille 10 / 50 mm, graduations mm | conforme (spec) | la maquette trace 20 / 100 : écart volontaire, la spec fait foi |
| Numéros d'ordre sur chaque élément | conforme | pastilles `.nb` |
| Déplacements à vide en pointillés | conforme | flèches pointillées entre éléments |
| Position du robot en direct | conforme | marqueur robot (simulation : à l'origine) |
| Poignées sur l'élément sélectionné | conforme | début/fin ; extrémité d'une ligne déplaçable (testé en pur, pas au pointeur réel) |
| Zoom (molette, −/+, % cliquable, pincement) et déplacement | conforme sauf pincement | molette 212 % essayée ; pincement testé en pur seulement |
| Coordonnées du curseur | conforme | puce « Curseur u · v » |
| Modes Naviguer / Dessiner | conforme | segment, bascule par outil |
| Bandeau « … en cours · N points » + Annuler + Valider | conforme | essayé ; refus hors plateau et tracé trop court testés en pur |
| Rien ne part au robot | conforme | Lancer, Essai à blanc, Enregistrer : désactivés, aucun appel serveur |
| Liste ordonnée, sélection synchronisée | conforme | clic liste ↔ canvas |
| Réordonner (glisser) + Monter/Descendre | conforme | glisser du numéro essayé avec la souris ; boutons essayés |
| Propriétés : profil constant/rampe/sinus/perso | conforme | rampe, constant essayés ; sinus et perso rendus mais éditeur de nœuds peu essayé |
| Pastille « recette » (héritage) | conforme | apparaît/disparaît, « Revenir à la recette » |
| Bornes des champs | conforme | vitesse 9999 → 100 |
| Bloc Recette (matériau, Z déplacement) | conforme | + vitesse, Z dépôt, débit, durée de point ; alerte si Z déplacement ≥ Z dépôt |
| Barre du bas (nombre, durée estimée) | conforme | durée « hors déplacements » (choix assumé) |

## Spec § 8 — iPad / stylet

| Exigence | État |
|---|---|
| Événements pointer, pas de clic pour dessiner | conforme (code) |
| Doigt ne dessine pas en Dessiner, navigue | testé en pur ; **non testé au doigt** |
| Cibles ≥ 44 px (`pointer: coarse`) | règles CSS posées ; **non mesuré sur écran tactile** |
| Défilement de page et sélection de texte désactivés sur le canvas | `touch-action: none`, `user-select: none` ; non vérifié sur iPad |
| Toute action clavier existe à l'écran | conforme (Suppr = bouton Supprimer) |

## Écarts avec la maquette

| Écart | Décision |
|---|---|
| Barre du haut : « Mode démo », sous-titre, position X Y Z visibles | hors périmètre (coquille du plan 1 : position masquée sous 1400 px ; Mode démo = plan 6) |
| Durée estimée (maquette 21 s) | calcul différent : hors déplacements à vide |
| Position des pastilles de numéro (maquette : à droite/dessous pour 5 et 6) | toutes au-dessus du début de l'élément |
| Robot au milieu du plateau dans la maquette | donnée d'exemple ; en simulation il est à l'origine |
| Matériau : liste déroulante dans la maquette | champ texte libre (aucune liste officielle) |
| Rayon des points | proportionnel à la durée comme la maquette |
| Dessin direct d'un cercle : pastille en haut | conforme (départ en haut) |

## Constaté et corrigé en route
- La page n'occupait pas toute la hauteur quand le bandeau d'erreur est masqué (`shell.css`, rangées de grille explicites) — touche toutes les pages, vérifié sur Manuel, Banc, Recettes.
- Barre de modes rognée dans une zone étroite : recentrée, passage à la ligne.

## Non vérifié / à faire
- Stylet, doigt, pincement, Apple Pencil, iPad : à essayer par l'utilisateur.
- Zone de dessin sous ~700 px de large (pas une cible : iPad ≥ 768 px).
- Le projet est perdu au rechargement de la page (enregistrement = plan 5).
