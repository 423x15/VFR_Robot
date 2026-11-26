# Refonte du front-end de la webapp — spécification et maquette

Date : 2026-11-25 · Statut : **validée, en cours de construction** (avancement : § 12) · Maquette : [`docs/maquette/maquette.html`](../../maquette/maquette.html) (ouvrir dans un navigateur ; bouton « Thème sombre » et bouton « Mode démo » inclus).

Ce document décrit **ce que l'interface doit faire et comment elle se présente**. Il sert de base pour construire le nouveau front pas à pas. Il ne remplace pas `docs/06-webapp-api.md` (API actuelle) ni `docs/09-refonte-webapp.md` (recommandations backend).

---

## 1. Intention

Une interface de banc de dosage pour deux usages sur les mêmes bases :

1. **Salons et démos** : un prospect (ou le commercial) dessine au stylet sur un iPad, lance, et le robot dépose exactement ce qui a été dessiné. L'effet recherché est « j'écris, j'envoie, le robot le fait », en quelques secondes, devant le client.
2. **Préparation** : préparer en avance des démos plus complexes (cordons multiples, points de dosage, plus tard pièces 3D importées), les enregistrer en recettes, les rejouer en simulation ou en réel.

Constat de départ : les pages actuelles (Démarrage, Configuration, Pilotage manuel, Calibration, Setup, Démo, Test) dispersent les mêmes réglages sur plusieurs endroits, mélangent boutons et informations, et le tracé ne sait faire qu'**une seule polyligne reliée** (impossible de dessiner deux barres séparées ou des points de dosage). L'interface n'est « pas intuitive ».

## 2. Objectifs, hors-objectifs, anti-objectifs

**Objectifs (MVP)**
- Un dessin composé d'**éléments indépendants** : points de dosage et cordons, exécutés dans l'ordre du dessin.
- Dessin fluide au stylet (Apple Pencil) et à la souris, avec modes Naviguer / Dessiner et validation explicite.
- **Mode démo** : zone de dessin seule, sans bouton ni information parasite.
- Pilotage manuel du robot et du doseur au clavier (touches réglables) **et** par boutons à l'écran (iPad).
- Recettes enregistrables et rejouables (simulation ou réel).
- Mise en route, calibration, zone de travail et hauteurs Z regroupées au même endroit.
- Identité visuelle ViscoTec (design system), thèmes clair et sombre.
- Accès protégé par PIN, utilisable depuis un iPad sur le même réseau.

**Hors MVP (prévu, voir § 10)** : import d'images/SVG/STL/STEP, commande vocale, caméra ou points de référence sur l'objet, Z variable le long du tracé, plusieurs passes.

**Anti-objectifs (échec même si « ça marche »)**
- Un écran de démo encombré : le prospect doit comprendre sans explication.
- Un tracé lancé par erreur (paume sur l'écran, clic involontaire).
- Un bouton ARRÊT qui n'est pas visible en permanence.
- Une interface qui ressemble à un outil de laboratoire improvisé : le ton visuel est sobre et technique, pas tape-à-l'œil.

## 3. Contraintes

- **Backend existant** : FastAPI + pilotes `banc-dosage/banc/` (robot Janome en Ethernet, doseur Modbus). Le front consomme l'API ; les règles de sécurité des pilotes ne changent pas (armement, flashs courts, verrouillage dosage/retrait, défaut DI2, arrêt d'urgence logiciel).
- **Salon = réseau local, souvent sans internet** : aucune ressource externe (pas de CDN, pas de Google Fonts). Les polices IBM Plex sont **embarquées** dans la webapp.
- **Langue** : français partout (interface, messages d'erreur avec piste de dépannage).
- **Appareils** : PC Windows du banc (souris, clavier) et iPad (Safari, Apple Pencil, **pas de clavier**).
- **Design system** : ViscoTec (tokens, IBM Plex Sans / Mono, logo). Voir § 8.
- **Sécurité** : le logiciel n'est jamais la seule sécurité (arrêt d'urgence matériel). Le navigateur est un client non fiable : toute règle de sécurité reste appliquée côté serveur.

## 4. Approches considérées

| | Approche | Avantages | Inconvénients |
|---|---|---|---|
| **A** | Retoucher les pages actuelles une par une | Rapide au début | Garde les doublons (Test/Démo), le modèle « une polyligne », la dispersion des réglages. Dette qui grandit. |
| **B** (**proposée**) | Nouveau front en **JavaScript natif (modules ES), sans build, sans CDN**, servi par FastAPI, avec un socle commun (navigation, thèmes, état global) | Cohérent avec les décisions déjà prises (REPRISE.md : pas de framework en phase A), tourne hors-ligne, aucune chaîne d'outils à installer sur le PC du banc | Il faut structurer soi-même (modules, état) ; plus de code d'interface écrit à la main |
| **C** | Framework (React, Vue, Astro…) avec build | Composants et écosystème | Chaîne de build à maintenir sur le PC Windows, dépendances, plus lourd pour un MVP ; décision déjà repoussée par l'utilisateur |

**Choix proposé : B.** C'est mon choix, à confirmer. Il reste réversible : l'API et le modèle de données (§ 5) ne dépendent pas du front.

## 5. Modèle de données de l'interface

Tout ce qui se dessine, s'importe ou se dicte produit **la même chose** : une liste ordonnée d'éléments. Les futures sources (image, SVG, 3D, voix) n'auront donc rien à changer en aval.

**Projet de dessin** (= une recette quand il est enregistré)
- `nom`, `materiau`, `reglages` par défaut (vitesse, débit, Z dépôt, Z déplacement), `elements[]`.

**Élément** (ordre d'exécution = ordre de la liste, par défaut l'ordre de dessin ; réordonnable par glisser-déposer)
- **Point de dosage** : position (x, y), `duree_s`, débit (V) optionnel.
- **Cordon** : chemin (liste de points ou forme paramétrique : ligne, rectangle, cercle, spirale, sinusoïde), profil de débit (constant, rampe, sinus, personnalisé), vitesse optionnelle.
- Chaque réglage d'un élément est **hérité de la recette** tant qu'il n'est pas modifié (affiché avec la pastille « recette »).

**Exécution**
- Entre deux éléments : le robot monte au **Z de déplacement**, se déplace sans doser, puis redescend au **Z de dépôt**. Les déplacements à vide sont dessinés en pointillés.
- Un cordon est un tracé continu (pipeline existant, `docs/05`). Un point est une dépose immobile pendant `duree_s`.

## 6. Structure générale

```
[logo] Banc de dosage   Atelier | Manuel | Recettes | Banc     ● Robot armé  ● Doseur prêt  X Y Z   [Mode démo] [Thème] [ARRÊT]
```

- **Barre du haut fixe** (bleu ViscoTec foncé dans les deux thèmes) : navigation, états du robot et du doseur toujours visibles (déconnecté / connecté / armé / défaut), position X/Y/Z en direct, **bouton ARRÊT toujours visible**, bascule de thème, entrée en mode démo.
- Quatre espaces : **Atelier**, **Manuel**, **Recettes**, **Banc**. Plus une page d'**accès** (PIN) avant tout.
- **Thèmes clair et sombre**, mémorisés par appareil. Le thème par défaut suit le système.
- Aucune information d'état ne vient d'une valeur mémorisée dans le navigateur : l'état affiché est lu sur le serveur (principe « état lu sur la réalité » du projet).

## 7. Les écrans

### 7.1 Atelier (cœur de l'application)

**Disposition** : colonne d'outils à gauche (bleu foncé) · canvas au centre · panneau à droite · barre d'action en bas.

**Outils** (raccourcis clavier) : Sélectionner (V) · Point (P) · Cordon libre (C) · Ligne (L) · Rectangle (R) · Cercle (O) · Spirale (S) · Sinusoïde (N) · Importer (grisé, hors MVP).
- Chaque tracé terminé crée un **élément séparé**. On peut donc dessiner une barre, remonter, dessiner une autre barre.

**Canvas** : aux dimensions du plateau calibré (320 × 300 mm), grille (10 mm et 50 mm), graduations en mm, numéros d'ordre sur chaque élément, déplacements à vide en pointillés, position du robot en direct, poignées sur l'élément sélectionné, zoom et déplacement, coordonnées du curseur.

**Modes Naviguer / Dessiner** (indispensable au stylet) :
- **Naviguer** : le stylet et le doigt déplacent et zooment le canvas, sélectionnent des éléments. Rien ne se dessine.
- **Dessiner** : le stylet trace. Un bandeau flottant affiche « Cordon libre en cours · N points » avec **Annuler** et **Valider le tracé**. Le tracé n'est pris en compte qu'à la validation.
- Rien ne part au robot avant « Lancer ».
- Sur iPad, le **stylet trace, le doigt navigue** (rejet de la paume).

**Panneau de droite**
1. *Éléments* : liste ordonnée (numéro, type, résumé, durée), glisser pour réordonner, sélection synchronisée avec le canvas.
2. *Élément sélectionné* : profil de débit (constant / rampe / sinus / perso), valeurs, vitesse, Z, durée (pour un point), avec pastille « recette » pour les valeurs héritées.
3. *Recette* : matériau, Z de déplacement, rappel de l'héritage.

**Barre du bas** : nombre d'éléments, durée estimée, **Enregistrer dans Recettes**, **Essai à blanc** (sans dosage), **Lancer**. Pendant l'exécution : progression, élément en cours, position du robot en direct, ARRÊT.

### 7.2 Mode démo (plein écran)

Activé par le bouton « Mode démo ». Objectif : un prospect dessine sans rien d'autre à l'écran.
- **Seulement** : la zone de dessin (plateau), **Effacer**, **Lancer**, **ARRÊT** (jamais masqué) et un discret « Quitter le mode démo ».
- Dessin direct au stylet ou au doigt, sans choisir d'outil ni de mode : un trait = un cordon, un appui bref = un point de dosage.
- Réglages (vitesse, débit, matériau) figés à ceux de la recette de démonstration choisie avant d'entrer dans le mode ; aucun champ à l'écran.
- Lancer demande une confirmation d'un geste simple (appui maintenu ou bouton à deux temps), pour qu'un geste involontaire ne déclenche pas le robot.
- Sortie du mode démo protégée (appui long sur « Quitter » ou PIN) pour qu'un prospect ne puisse pas modifier les réglages.

### 7.3 Manuel

**Disposition** : plateau avec position en direct et position X/Y/Z en grand · panneau de commandes à droite.
- **Déplacement** : JOG continu au clavier (flèches ; Z sur deux touches) **et pavé directionnel à l'écran** (indispensable sur iPad : appui maintenu = déplacement, relâchement = arrêt). Trois vitesses (lente 5, moyenne 7, rapide 47 mm/s, valeurs mesurées au banc) ; mode **continu** ou **pas à pas** (pas réglable, 1 mm par défaut).
- **Doseur** : débit affiché en grand (V) avec − et +, **Start dosage** (S), **Stop** (T), **Retrait** (R). Touches **réglables** : le tableau des touches se modifie via « Modifier les touches » (éditeur existant conservé).
- Alerte « Aucun défaut doseur » ; en cas de défaut DI2, bandeau d'erreur et bouton **Acquitter**.
- Sécurités conservées : JOG coupé au relâchement ou à la perte de battement, durée maximale 10 s, refus des requêtes d'une autre origine web.

### 7.4 Recettes

- Barre : recherche, filtres (Toutes / Cordons / Potting / Importées), **Nouvelle recette**.
- Cartes : vignette du tracé, nom, nombre d'éléments, durée, matériau, **statut** (*Testé en réel* / *Simulation seulement* / *Importée · non testée*).
- Actions : **Ouvrir** (dans l'Atelier), **Simuler** (sans robot), **Lancer** (réel, avec les mêmes protections que l'Atelier).
- Une recette contient le dessin, les réglages et le matériau. Stockage en fichiers JSON côté serveur (un fichier par recette), exportables.

### 7.5 Banc

Sous-navigation à gauche, contenu en cartes :
1. **Mise en route** : check-list de 7 étapes lue sur le robot (réseau, ping, connexion, mode External Run + canal Ethernet, armement, initialisation R0, doseur), état + bouton d'action par étape. Les boutons qui font bouger le robot restent grisés tant que « opérateur présent, zone dégagée, main sur l'arrêt d'urgence » n'est pas confirmé.
2. **Calibration** : relevé de Z et de 3 coins (assistant guidé, essai en « L » à blanc) ; la calibration enregistrée reste la référence.
3. **Zone de travail** : limites X/Y réductibles (plateau plus petit, ou zone volontairement restreinte), aperçu du plateau ; le canvas et le refus des tracés hors zone en tiennent compte.
4. **Hauteurs Z** : Z de dépôt, **Z de déplacement**, « Lire Z sur le robot ». Sur ce robot **Z+ fait descendre** la pointe (constaté au banc) : le Z de déplacement est donc **plus petit** que le Z de dépôt (ex. dépôt 56,6 mm, déplacement 46,6 mm). Profil de hauteur : *Plan unique* (MVP) ; *Selon l'objet* et *Variable* grisés (futur).
5. **Réseau et câblage** : IP du robot, schéma de câblage, tests de connexion robot et doseur (page Configuration actuelle).
6. **Accès** : PIN, liste des appareils connectés (PC, iPad) avec déconnexion.

### 7.6 Accès

Page de saisie du PIN (existe déjà : branche `feature/pin-acces`). Session par cookie, anti force brute, WebSocket protégée. Le PIN est saisi une fois par appareil.

## 8. iPad et Apple Pencil

- **Événements « pointer »** du navigateur (stylet, doigt, souris distingués), jamais une logique basée sur le clic. Le tracé suit le mouvement continu du stylet. *Cause du problème constaté sur l'ancienne page : elle attendait des clics.*
- **Modes** Naviguer / Dessiner et validation (§ 7.1) : on ne dessine pas par erreur, et le stylet sert aussi à se déplacer.
- **Rejet de la paume** : en mode Dessiner, seul le stylet trace ; le doigt navigue.
- **Cibles tactiles grandes** (au moins 44 px), pas d'interaction qui dépende du survol, pas de raccourci clavier indispensable.
- **Pas de clavier** : toute action disponible au clavier existe aussi en bouton à l'écran.
- **Sélection de texte et défilement de la page désactivés** sur le canvas (sinon le geste de dessin fait défiler la page).
- Réseau : l'iPad se connecte à l'adresse du PC sur le réseau local. La connexion est en HTTP non chiffré ; limite connue, acceptée pour un réseau de salon isolé, à noter dans la doc d'exploitation.
- **Plus tard (commande vocale)** : le micro n'est disponible dans Safari qu'en HTTPS. Il faudra un certificat local ou une reconnaissance vocale côté PC ; à décider avant cette fonction.

## 9. Identité visuelle (design system ViscoTec)

- **Couleurs** : bleu de marque (#0B9DE7 pour les fonds et grands éléments, `blue-600` pour les boutons, `blue-700` pour le texte accentué), neutres légèrement bleutés. **Chrome** (barre du haut et outils) en bleu foncé `blue-900` / `blue-800`, pour donner du contraste ; contenu clair en thème clair, sombre en thème sombre.
- **Typographie** : IBM Plex Sans (interface), IBM Plex Mono (toutes les valeurs numériques, avec chiffres tabulaires). Polices **embarquées**.
- **Formes** : rayon 4 px (champs), 8 px (boutons, cartes), pastilles complètes réservées aux badges ; bordures de 1 px ; ombres légères.
- **Pas d'emoji, pas de pictogrammes** (le design system n'en définit pas) : statuts par couleur + pastille + mot, outils par libellé et raccourci. Si des icônes deviennent nécessaires, choisir un jeu existant et **le signaler** avant de l'ajouter.
- **Ton** : français, factuel, sans « tu/je » dans les libellés, nombres avec virgule décimale et unité.
- **Accessibilité** : contraste de texte ≥ 4,5:1 dans les deux thèmes (le `text-muted` clair du design system ne passe pas : ne pas l'utiliser pour du texte obligatoire), anneau de focus visible, statut jamais indiqué par la seule couleur.
- **ARRÊT** : rouge, plein, toujours visible, y compris en mode démo.

## 10. Fonctions futures et comment elles s'insèrent

| Fonction | Insertion prévue |
|---|---|
| Import d'images (contours) | Outil « Importer » : produit des cordons éditables dans l'Atelier. |
| Import SVG / DXF | Idem. |
| Modèles 3D (STL, STEP) | Idem, avec profil de hauteur (Z) ; nécessite le profil *Selon l'objet* / *Variable* du Banc. |
| Commande vocale (« un cercle de 40 mm ») | Produit un élément comme un outil de forme ; voir contrainte HTTPS (§ 8). |
| Caméra / deux points de référence sur l'objet | Nouvelle section du Banc ; transforme les éléments vers le repère de l'objet. |
| Plusieurs passes, vitesse variable | Propriétés d'élément supplémentaires. |

## 11. Ce que le backend devra fournir (à étudier avant de coder l'Atelier)

Estimations d'après `docs/06` et `docs/09` ; rien n'est supposé fait.
- **Exécution multi-éléments** : l'API actuelle (`POST /api/trajectoire`) accepte une seule polyligne. Il faut une exécution d'une liste d'éléments (points avec durée, cordons) avec déplacements à vide au Z de déplacement.
- **Points de dosage** : séquence « se placer → descendre → doser `duree_s` → retrait → remonter », en respectant suck-back, verrouillage CH1/CH2 et défaut DI2.
- **Recettes** : stockage, liste, lecture, écriture, suppression, statut « testé en réel ».
- **Z de déplacement** et **zone de travail réduite** dans la configuration.
- **État global** : un flux temps réel unique (état robot, doseur, position, progression, erreurs) plutôt que plusieurs routes interrogées (recommandation 1 et 2 de `docs/09`).
- **Hors-ligne** : servir les polices et les ressources en local.

## 12. Découpage proposé de la construction

Chaque étape est livrable et testable seule (simulation d'abord, banc ensuite).
**Avancement (2026-11-26)** : 0 à 4 livrés **en simulation** (essais robot réel : `docs/superpowers/BANC-A-TESTER.md`) ; 5 (Recettes), 6 (Mode démo), 7 (finitions iPad) à faire. Preuves et écarts : `docs/superpowers/conformite/`.

0. ✅ **Socle** : coquille de l'application (barre du haut, navigation, thèmes, tokens, polices embarquées, état global, accès PIN).
1. ✅ **Banc** : mise en route, calibration, zone de travail, hauteurs Z, accès. *(Reprend l'existant, mieux rangé.)*
2. ✅ **Manuel** : JOG + doseur au clavier et à l'écran.
3. ✅ **Atelier, partie dessin** : modèle d'éléments, outils, modes Naviguer/Dessiner, stylet, liste et propriétés (sans lancer).
4. ✅ **Exécution multi-éléments** (backend) puis **Lancer / Essai à blanc / Simulation** dans l'Atelier. *Porte banc : avec l'utilisateur, robot dégagé.*
5. **Recettes** (enregistrer / ouvrir / lancer, statut « testé en réel »).
6. **Mode démo salon** (§ 7.2) : le plateau seul pour dessiner ou signer, Effacer, Lancer, ARRÊT ; réglages figés d'une recette de démonstration.
7. **Finitions iPad** : essais réels au stylet, ajustements.

## 13. Points ouverts et choix à confirmer

- Approche B (§ 4) : à confirmer.
- Confirmation du Lancer en mode démo (appui maintenu vs bouton à deux temps) : proposition à valider à l'usage.
- Protection de la sortie du mode démo (appui long vs PIN) : à trancher.
- Un trait en mode démo = un cordon, un appui bref = un point : à vérifier au stylet.
- Vignettes des recettes : générées à l'enregistrement (proposition).
- Valeurs de vitesse JOG (5/7/47 mm/s) : mesurées au banc, à reprendre dans les réglages.
- La maquette est illustrative : les chiffres (durées, volumes, noms de matériaux) sont inventés.
