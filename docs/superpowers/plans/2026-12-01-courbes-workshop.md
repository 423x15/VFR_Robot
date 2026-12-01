# Chantier 2 — Courbes dans le Workshop : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** Ajouter l'outil « Curve » (courbe lissée par points, ouverte ou fermée, points Smooth ou Corner avec rayon) et rendre la sinusoïde réglable (amplitude, périodes).

**Architecture :** une courbe est un cordon de forme `courbe` dont `params = { points_cles, ferme }` ; son `chemin` (échantillonné tous les mm) est **dérivé** de ces paramètres par une fonction pure, comme `cercle` ou `spirale`. Le reste de la chaîne (profils de débit, exécution, recettes, serveur) ne change pas. La sinusoïde se régénère depuis les extrémités de son `chemin` et de `params.{amplitude, periodes}`.

**Tech Stack :** JS natif (modules ES), `node --test` ; un test pytest pour la compatibilité des recettes.

**Spec :** `docs/superpowers/specs/2026-12-01-retours-salon-courbes-z3d-design.md` (section 7). Le chantier 3 (Z par points) viendra après et s'appuie sur `points_cles`.

## Global Constraints

- Texte visible en **anglais** ; code, commentaires, tests et commits en français. Valeurs internes de `type` de point clé : `"lisse"` / `"coin"` (jamais affichées ; libellés affichés `Smooth` / `Corner`).
- Pas de nouvelle dépendance, pas de build. Tout se teste en simulation.
- Une recette enregistrée avant ce chantier doit se recharger et s'exécuter à l'identique (aucun champ ajouté aux éléments existants).
- `params.points_cles` : liste d'au moins 2 objets `{ u: number, v: number, type: "lisse"|"coin", rayon_mm: number }` (mm, repère plateau) ; `params.ferme: boolean`. `rayon_mm` ∈ [0, 500].
- Les points clés restent dans le plateau (comme la poignée d'une ligne) ; un `chemin` qui sort du plateau est **refusé avec le message existant** (`path outside the table: points no. …`), jamais rogné en silence.
- Mode démo inchangé : l'outil « Curve » n'y est pas disponible.

## Écarts assumés par rapport à la spec (section 7)

- **Insertion d'un point** : bouton « Add point after » dans le panneau (insère au milieu du tronçon suivant, on le déplace ensuite) au lieu d'un clic sur la courbe : le pointeur n'a pas de clic sur un tracé existant sans refonte de `saisie.js`.
- **Poignée de rayon sur le plateau** : **reportée**. Le champ numérique « Radius » fait foi, comme prévu par la spec ; la poignée est un confort tactile à ajouter après essai à l'iPad.

## Review Focus

- Courbe dégénérée : deux points confondus, points alignés, 2 points seulement, tous les points identiques : pas de `NaN`, pas d'exception, résultat vide ou droit (Task 1).
- Rayon de coin plus grand que les tronçons voisins : borné, chemin valide, reste dans l'emprise des points (Task 1).
- Déplacer un élément courbe en entier puis modifier un point clé ou fermer la courbe : la courbe ne « saute » pas à son ancienne position (Task 2).
- Courbe dont le lissage dépasse le bord du plateau : refus avec le message existant, aucun élément ajouté (Task 4).
- Enregistrer puis recharger une recette contenant une courbe (booléen `ferme`, objets imbriqués) : points clés, types, rayons et fermeture conservés ; le serveur accepte la recette (Task 2).

---

## Task 0 : Branche

- [ ] Depuis `feature/retours-bench` (chantier 1 non fusionné) : `git checkout -b feature/retours-courbes`. Lancer `node --test "front/tests/*.test.mjs"` et `python3 -m pytest -q` ; noter l'état de départ (255 / 304 attendus).

## Task 1 : Géométrie pure de la courbe

**Files :**
- Create : `webapp/front/js/pages/atelier/courbe.js`
- Test : `webapp/front/tests/atelier-courbe.test.mjs`

**Interfaces :**
- Produces : `echantillonnerCourbe(pointsCles: {u,v,type,rayon_mm}[], ferme: boolean, pasMm = 1) -> [number, number][]` ; `RAYON_MAX_MM = 500`. Points consécutifs à moins de 1e-6 mm : fusionnés. Moins de 2 points distincts → `[]`.

- [ ] **Step 1 : tests** (`atelier-courbe.test.mjs`, un `test(...)` par ligne) :
  - 2 points `(0,0)`→`(10,0)` : premier = `(0,0)`, dernier = `(10,0)`, tous les `v` valent 0, pas ≈ 1 mm.
  - ouverte, 4 points lisses `(0,0) (10,10) (20,0) (30,10)` : premier/dernier = extrémités ; chaque point lisse est à moins de **0.05 mm** du chemin (pas 0,25) ; tous les échantillons restent dans l'emprise des points élargie de **20 %** (pas de boucle parasite).
  - `ferme: true` sur 4 points lisses : premier échantillon = dernier ; passe par les 4 points.
  - carré 10×10, 4 points `coin` `rayon_mm: 0`, fermé : chaque sommet est à 0 mm du chemin.
  - même carré avec `rayon_mm: 2` : aucun échantillon à moins de `0.9 × 2 × (√2 − 1)` d'un sommet (le coin est coupé), et le changement de direction entre échantillons consécutifs (pas 0,25) reste **< 20°** (adouci).
  - même carré avec `rayon_mm: 1000` : ne lève pas, tous les échantillons finis et dans l'emprise du carré, chemin non vide.
  - dégénérés : deux points confondus `(0,0) (0,0) (5,0)` → équivaut à 2 points ; trois points identiques → `[]` ; points alignés `(0,0) (5,0) (10,0)` lisses → tous les `v` à 0 ; aucun échantillon `NaN`.
- [ ] **Step 2 :** lancer, vérifier l'échec (module absent).
- [ ] **Step 3 :** implémenter `echantillonnerCourbe` : spline de Catmull-Rom **centripète** entre points `lisse` ; un point `coin` interrompt la continuité de tangente ; `rayon_mm > 0` remplace le sommet par un raccord circulaire dont la longueur est bornée à **45 %** des tronçons voisins. Algorithme équivalent accepté s'il satisfait les tests.
- [ ] **Step 4 :** lancer le fichier de test → PASS ; commit `feat(atelier): géométrie de la courbe par points (lisse, coins, rayons)`.

## Task 2 : Modèle et magasin

**Files :**
- Modify : `webapp/front/js/pages/atelier/modele.js`, `webapp/front/js/pages/atelier/projet.js`, `webapp/front/js/pages/atelier/formes.js`
- Test : `webapp/front/tests/atelier-modele.test.mjs`, `webapp/front/tests/atelier-projet.test.mjs`, `webapp/front/tests/atelier-formes.test.mjs`, `webapp/tests/test_recettes.py`

**Interfaces :**
- Consumes : `echantillonnerCourbe` (Task 1).
- Produces (`modele.js`) : `creerElementCourbe({ id, pointsCles, ferme }) -> element` (`type:"cordon"`, `forme:"courbe"`, `params:{points_cles, ferme}`, `chemin` dérivé, `profil/vitesse_mm_s/z_depot_mm: null`) ; `recalculerChemin(element) -> element` (courbe : depuis `params` ; sinusoïde : depuis les extrémités du `chemin` et `params.{amplitude, periodes}` ; autre : inchangé) ; `resumeElement` affiche `Curve · N mm · …` pour `courbe`.
- Produces (`formes.js`) : `cheminSinusoide(p0: [u,v], p1: [u,v], { amplitude: number, periodes: number }) -> [u,v][]` ; `formeDepuisGeste("sinusoide", …)` l'utilise avec les valeurs actuelles (amplitude = longueur/10, 4 périodes) et met `amplitude` et `periodes` dans `params`.
- Produces (`projet.js`) : `deplacerPoignee(id, index, u, v, plateau)` étendu aux courbes (déplace le point clé `index`, borné au plateau, recalcule le chemin) ; `reglerPointCle(id, index, { type?, rayon_mm? })` (rayon borné à [0, 500]) ; `insererPointCle(id, index)` (insère le milieu de `index`→`index+1`, avec retour au début si fermée ; ignoré si `index` est le dernier d'une courbe ouverte) ; `supprimerPointCle(id, index)` (refusé s'il resterait moins de 2 points) ; `fermerCourbe(id, ferme: boolean)` (refusé si moins de 3 points) ; `reglerSinusoide(id, { amplitude?, periodes? })` (amplitude bornée à [0, 100] mm, périodes entières bornées à [1, 50]). Toutes ne font rien sur un élément qui n'est pas de la bonne forme. `deplacer` translate aussi `params.points_cles`.

- [ ] **Step 1 : tests** :
  - `modele` : `creerElementCourbe` → `forme === "courbe"`, `chemin` non vide, `params.points_cles` copié ; `recalculerChemin` d'une courbe dont on a changé `params` redonne le nouveau chemin ; `resumeElement` commence par `Curve ·`.
  - `formes` : `formeDepuisGeste("sinusoide", [0,0], [100,0])` → `params.amplitude === 10`, `params.periodes === 4`, `chemin` **identique** à avant refactor (comparer premier, dernier et 3 points intermédiaires aux valeurs calculées à la main : `v` max ≈ 10) ; `cheminSinusoide([0,0],[100,0],{amplitude:20, periodes:2})` : `v` max ≈ 20, premier = `(0,0)`, dernier = `(100,0)`.
  - `projet` : `deplacer` d'une courbe déplace `points_cles` **et** `chemin` du même vecteur ; puis `reglerPointCle(..., { rayon_mm: 3 })` : le chemin recalculé reste autour de la nouvelle position (premier point = premier point clé déplacé) ; `deplacerPoignee` borne au plateau ; `supprimerPointCle` sur une courbe à 2 points : inchangé ; `fermerCourbe` à 2 points : inchangé, à 3 points : `chemin` fermé ; `insererPointCle` sur courbe ouverte, dernier index : inchangé ; `reglerPointCle(… rayon_mm: 9999)` → 500 ; `reglerSinusoide` : amplitude 200 → 100, périodes 2.7 → 3 ; après `deplacer` puis `reglerSinusoide`, le premier point du chemin = point de départ déplacé ; ces méthodes sur un élément `ligne` : élément inchangé.
  - **Aller-retour recette** : `JSON.parse(JSON.stringify(element))` d'une courbe fermée → mêmes `points_cles`, `ferme`, `chemin` (`charger` / `instantane` du projet).
  - `pytest` (`test_recettes.py`) : une recette contenant un cordon `forme: "courbe"` avec `params.points_cles` (liste d'objets) et `params.ferme: true` s'enregistre et se relit à l'identique.
- [ ] **Step 2 :** lancer, vérifier les échecs. **Step 3 :** implémenter dans l'ordre `formes.js` (extraction `cheminSinusoide`, tests de forme verts), `modele.js`, `projet.js`. **Step 4 :** suite complète node + `python3 -m pytest -q tests/test_recettes.py` → PASS ; commit `feat(atelier): modèle de courbe, régénération du chemin, sinusoïde réglable`.

## Task 3 : Outil « Curve » (saisie et barre d'outils)

**Files :**
- Modify : `webapp/front/js/pages/atelier/saisie.js`, `webapp/front/js/pages/atelier.js` (barre d'outils, barre de brouillon)
- Test : `webapp/front/tests/atelier-saisie.test.mjs`

**Interfaces :**
- Consumes : `echantillonnerCourbe`.
- Produces (`saisie.js`) : `"courbe"` dans `OUTILS` ; raccourci `KeyU` ; brouillon `{ outil: "courbe", points: [u,v][] (chemin échantillonné), pointsCles, ferme: false, nb }` ; `s.fermerBrouillon(ferme: boolean)` (ignoré sous 3 points clés) ; `s.retirerDernierPointBrouillon()` ; `validerBrouillon()` renvoie `{ ok: true, elements: [{ type: "cordon", forme: "courbe", chemin, params: { points_cles, ferme } }] }` ou `{ ok: false, message }` (`"A curve needs at least 2 points"`, ou le message « path outside the table… » existant).

- [ ] **Step 1 : tests** : outil `courbe` + mode dessiner : trois `pointeur({phase:"down"…})` souris ajoutent 3 points clés de type `lisse`, rayon 0, et le brouillon a un `chemin` ; un doigt (`type:"touch"`) n'ajoute rien (il navigue) ; `fermerBrouillon(true)` à 2 points : reste ouvert, à 3 points : `ferme: true` ; `retirerDernierPointBrouillon` retire le dernier point ; `validerBrouillon` avec 1 point → `{ok:false, message:"A curve needs at least 2 points"}` ; avec un lissage qui dépasse le bord (points proches du bord, plateau petit) → message commençant par `path outside the table` et **aucun élément** ; en mode démo, `choisirOutil("courbe")` est sans effet ; `outilDepuisTouche({code:"KeyU"})` → `"courbe"` ; `texteBandeau()` → `Curve in progress · N points`.
- [ ] **Step 2 :** échec attendu. **Step 3 :** implémenter dans `saisie.js` (réutiliser `debutDessin`/`validerBrouillon`, recalculer `points` à chaque ajout). **Step 4 :** `atelier.js` : bouton « Curve » (touche U) dans le groupe « Dispensing » après « Freehand bead » ; boutons « Close curve » / « Open curve » (bascule, visible seulement avec l'outil Curve et ≥ 3 points) et « Undo point » dans la barre de brouillon, à côté de « Cancel » / « Confirm » existants. **Step 5 :** tests node verts ; commit `feat(atelier): outil Curve (points, fermer, annuler le dernier point)`.

## Task 4 : Poignées sur le plateau et panneau des points clés

**Files :**
- Modify : `webapp/front/js/pages/atelier/canvas.js`, `webapp/front/js/pages/atelier/panneau.js`, `webapp/front/js/pages/atelier.js` (câblage `onPoignee` si nécessaire), `webapp/front/public/css/atelier.css`

**Interfaces :**
- Consumes : méthodes `projet` de la Task 2 ; identifiant de poignée `"<id>#<index>"` (déjà géré par `saisie.js` → `onPoignee(id, index, u, v)`).

- [ ] **Step 1 : canvas** : pour un cordon `courbe` sélectionné, une poignée par point clé (`data-id="<id>#<i>"`, classe `hd`, carrée si `coin`, ronde si `lisse`) à la place des deux poignées début/fin. Glisser une poignée déplace le point clé (câblé via `projet.deplacerPoignee`). Test : fonction pure qui liste les poignées d'un élément (`poigneesElement(element) -> {id, u, v, forme}[]`), testée pour `ligne` (2), `courbe` à 4 points (4), `cercle` (début/fin comme avant).
- [ ] **Step 2 : panneau** (élément `courbe` sélectionné) : sélecteur `Open | Closed` ; liste « Key points » : par ligne le numéro, un sélecteur `Smooth | Corner`, un champ `Radius` (mm) visible seulement pour `Corner`, un bouton « Add point after », un bouton « Delete » désactivé s'il ne reste que 2 points. La clé de re-rendu du panneau inclut le nombre de points, leurs types et `ferme` (pour ne pas reconstruire pendant la saisie d'un rayon). Pour une `sinusoide` : champs `Amplitude` (mm) et `Periods`, avec la pastille d'aide « Default: length / 10, 4 periods ». Textes anglais.
- [ ] **Step 3 :** `node --test "front/tests/*.test.mjs"` → PASS (y compris `poigneesElement`).
- [ ] **Step 4 : essai dans le navigateur** (serveur de simulation) : dessiner une courbe à 5 points, la fermer, passer un point en Corner avec un rayon, déplacer une poignée, ajouter / supprimer un point, tracer une sinusoïde et changer amplitude et périodes, déplacer l'élément entier puis modifier un point (pas de saut), enregistrer en recette, recharger la page, rouvrir la recette. Captures claire et sombre ; contrôle du mode démo (pas d'outil Curve).
- [ ] **Step 5 :** commit `feat(atelier): poignées et panneau des points clés, sinusoïde réglable`.

## Task 5 : Documentation

- [ ] Mettre à jour `docs/superpowers/REPRISE.md` (chantier 2 livré en simulation ; écarts : poignée de rayon et insertion sur la courbe reportées), `docs/05-trace-cordon.md` (formes de cordon : `courbe` et paramètres de `sinusoide`), le bloc « Mises à jour » de `webapp/CLAUDE.md`.
- [ ] `docs/superpowers/BANC-A-TESTER.md` : essai au robot réel d'une courbe fermée **à coins vifs** (le M7 est coupé aux virages > 110°, arrêt bref au coin), puis d'une courbe à coins arrondis : comparer la fluidité et le dépôt aux coins.
- [ ] Suites complètes (node + pytest), serveur de simulation montré à Alexis avant la PR (règle du projet) ; commit `docs: chantier 2 (courbes) livré en simulation`.
