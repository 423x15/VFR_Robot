# Écran Atelier (partie dessin) — plan d'implémentation (plan 3)

> **Pour les agents** : sous-compétence requise : `superpowers:executing-plans` (ou `subagent-driven-development`). Les étapes utilisent des cases `- [ ]`.

**Objectif** : remplacer le gabarit « bientôt » de `#/atelier` par l'Atelier de la maquette : outils, canvas aux dimensions du plateau (zoom, déplacement, modes Naviguer/Dessiner au stylet), liste d'éléments réordonnable, propriétés d'élément, recette, barre d'action. **Rien ne part au robot** : Lancer, Essai à blanc et Enregistrer dans Recettes sont présents mais grisés (plans 4 et 5).

**Architecture** : toute la logique (modèle d'éléments, formes, vue zoom/pan, machine à états du pointeur, profils de débit, magasin du projet) vit dans des modules **purs** testés par `node --test`. Le DOM (SVG, panneaux) est une couche mince par-dessus, vérifiée dans le navigateur. Aucune modification du backend.

**Stack** : JS natif en modules ES sans build ; `node --test` (Node ≥ 22) ; FastAPI + pytest inchangés.

**Spec** : `docs/superpowers/specs/2026-11-25-refonte-frontend-design.md` (§ 5 modèle, § 7.1 Atelier, § 8 iPad/stylet, § 9 identité) · **maquette** : `docs/maquette/maquette.html` (section `#atelier`, template `plateau-elements`) · contexte : `docs/superpowers/REPRISE.md`.

## Contraintes globales
- Français partout, nombres avec virgule décimale (`decimale()` de `front/js/format.js`), unités en clair, pas d'emoji ni de pictogramme (outils par libellé + raccourci).
- Toute page : `monter(conteneur, {store, appeler, sous})` renvoie sa fonction de démontage (retire écouteurs globaux, abonnements).
- **Repère de l'Atelier = repère du plateau** (celui de `services/calibration.py`) : `u` vers la droite, `v` vers l'avant (en bas à l'écran), en mm, origine en haut à gauche = coin arrière-gauche. Taille = `calibration.largeur_mm × profondeur_mm` ; sans calibration : course (`limites_robot`) soit 320 × 300, avec `u = Y robot`, `v = X robot` (même convention que `manuel/geometrie.js`).
- Grille 10 mm (fine) et 50 mm (forte), graduations tous les 50 mm (spec § 7.1). La maquette trace 20/100 : **la spec fait foi**.
- Échap = ARRÊT global (déjà dans `main.js`) : **ne jamais** s'en servir pour annuler un tracé ; Annuler est un bouton.
- Cibles tactiles ≥ 44 px en `(pointer: coarse)`. Le canvas porte `touch-action: none`, `user-select: none`.
- Stylet : événements `pointer` uniquement, jamais de logique par `click` pour le dessin. Le doigt ne dessine jamais en mode Dessiner (rejet de la paume).
- Un tracé hors plateau est **refusé avec un message, jamais écrêté** (comme le serveur).
- Commandes : `cd webapp && node --test "front/tests/*.test.mjs"` ; `cd webapp && python3 -m pytest -q`. Serveur : `cd webapp && VFR_PIN=aucun python3 -m uvicorn main:app --port 8000`, page `http://localhost:8000/app/#/atelier`. Navigateur : recharger avec `fetch(url,{cache:"reload"})` puis `location.reload()` (modules en cache).
- `webapp/config.json` est la vraie config du banc : ne pas la modifier pendant les essais.

## Décisions de conception (mes choix, à valider avec le plan)
1. **Brouillon puis validation** : en mode Dessiner, tout geste produit un *brouillon* (affiché en pointillés), pris en compte seulement par « Valider le tracé » ; « Annuler » le vide. Outil Point : chaque appui ajoute un point au brouillon (« Point · 3 points »), une seule validation crée 3 éléments. Changer d'outil avec un brouillon non vide l'**annule** (message « Tracé annulé »).
2. **Outils ↔ modes** : choisir Sélectionner (V) passe en Naviguer ; choisir un outil de tracé passe en Dessiner ; le bouton segmenté permet de repasser en Naviguer sans perdre l'outil. Souris : dessine en Dessiner, déplace en Naviguer (molette = zoom). Doigt : toujours navigue (déplacement un doigt, pincement deux doigts). Stylet : dessine en Dessiner, navigue/sélectionne en Naviguer.
3. **Formes** par glisser (p0 → p1) : ligne (2 points) ; rectangle (diagonale, 5 points fermés) ; cercle (centre p0, rayon |p1−p0|, 64 segments) ; spirale (centre p0, rayon final |p1−p0|, 3 tours, rayon croissant) ; sinusoïde (le long de p0→p1, amplitude = longueur/10, 4 périodes). Cordon libre : points échantillonnés tous les ≥ 1 mm. Chaque forme garde `forme` et ses `params` (pour le résumé « Cercle · Ø 80 mm »).
4. **Sélection et édition** : en Naviguer, toucher un élément le sélectionne ; le glisser le **translate** (borné au plateau) ; les poignées (début/fin) d'une **ligne** déplacent son extrémité ; pour les autres formes elles marquent début et fin. Supprimer = bouton + touche Suppr/Retour arrière. Réordonner = glisser le numéro dans la liste (événements pointer) **et** boutons Monter / Descendre (iPad, accessibilité).
5. **Héritage** : un réglage `null` sur un élément = hérité de la recette (pastille « recette »). Réglages de recette au montage : vitesse = `vitesse_avance_mm_s`, Z dépôt = `z_depot_mm`, Z déplacement = `z_deplacement_mm` (config), débit = 3,0 V (défaut du Manuel). Bornes : débit 0–10 V (`borner` de `manuel/debit.js`), vitesse 1–100 mm/s, durée de point 0,05–60 s.
6. **Matériau** : champ texte libre (aucune liste officielle n'existe ; ne pas inventer de noms).
7. **Durée estimée** = Σ cordons (longueur ÷ vitesse) + Σ points (`duree_s`), **hors déplacements à vide** (vitesse à vide non définie) ; le libellé le dit (« hors déplacements »).
8. **Persistance** : le projet est un singleton de module (survit au changement de page, perdu au rechargement : l'enregistrement durable est le plan 5).

## Revue — cas à ne pas casser (chacun a son test dans la tâche indiquée)
- Tracé hors plateau (forme ou cordon libre) : refusé, message avec le nombre de points hors plateau, brouillon conservé (tâches 2, 6).
- Appui sans mouvement en cordon libre / rayon 0 / ligne de longueur 0 : aucun élément créé (tâche 2).
- Doigt en mode Dessiner : n'ajoute rien au brouillon ; `pointercancel` en plein geste : le geste est abandonné sans toucher au brouillon validé (tâche 4).
- Deux doigts (pincement) pendant un tracé stylet : le tracé n'est pas perturbé, le zoom ne change que par doigts (tâche 4).
- Débit / vitesse / durée vides, négatifs, `NaN`, hors bornes : bornés, jamais enregistrés tels quels (tâche 5).
- Suppression ou réordonnancement : la sélection suit l'élément (par identifiant), jamais un autre (tâche 6).
- Configuration illisible ou sans calibration : la page s'affiche avec la course par défaut 320 × 300 et la puce « Course … mm · non calibré » (tâche 3).
- Zoom hors bornes (1–8) et déplacement qui sort le plateau de l'écran : bornés (tâche 3).

---

## Structure des fichiers

Créés (tous sous `webapp/front/`) :
- `js/pages/atelier/modele.js` — éléments, résumés, durées, héritage.
- `js/pages/atelier/formes.js` — formes, échantillonnage, test « dans le plateau ».
- `js/pages/atelier/plateau.js` — taille du plateau, position robot, graduations, vue zoom/pan.
- `js/pages/atelier/profils.js` — profils de débit et validation des réglages.
- `js/pages/atelier/saisie.js` — machine à états du pointeur (modes, outils, brouillon).
- `js/pages/atelier/projet.js` — magasin du projet (singleton).
- `js/pages/atelier/canvas.js` — rendu SVG + branchement des événements pointer.
- `js/pages/atelier/panneau.js` — liste, propriétés, recette. `js/pages/atelier/barre.js` — barre du bas.
- `public/css/atelier.css`.
- Tests : `tests/atelier-modele.test.mjs`, `atelier-formes`, `atelier-plateau`, `atelier-profils`, `atelier-saisie`, `atelier-projet` (même préfixe, extension `.test.mjs`).

Modifiés : `js/pages/atelier.js` (remplace le gabarit), `index.html` (feuille `atelier.css`), `js/dom.js` (export `saisieTexte`, repris de `manuel.js`), `js/pages/manuel.js` (importe `saisieTexte`), docs (`REPRISE.md`, `CLAUDE.md`).

---

### Task 1: Modèle d'éléments, résumés et durées

**Files:** Create `js/pages/atelier/modele.js` · Test `tests/atelier-modele.test.mjs` · branche : `git switch -c feature/front-atelier` (depuis `feature/front-manuel`, PR 2 non fusionnée).

**Interfaces — Produces :**
- `creerElementPoint({ id, x, y }) -> {id, type:"point", x, y, duree_s:null, debit_v:null}`
- `creerElementCordon({ id, forme, chemin, params }) -> {id, type:"cordon", forme, params, chemin, profil:null, vitesse_mm_s:null, z_depot_mm:null}` (`forme` ∈ `libre|ligne|rectangle|cercle|spirale|sinusoide`)
- `longueurChemin(chemin) -> number` (mm)
- `reglagesEffectifs(element, recette) -> {vitesse_mm_s, z_depot_mm, debit_v, duree_s}` (valeur propre sinon recette)
- `resumeElement(element, recette) -> string` — ex. `"Ligne · 100 mm · 3,0 V"`, `"Point · 0,30 s · 3,0 V"`, `"Cercle · Ø 80 mm · 3,0 V"`, `"Cordon libre · 42 mm · rampe 2→6 V"`
- `dureeElement(element, recette) -> number` (s) ; `dureeTotale(elements, recette) -> number`
- `recetteInitiale(config) -> {nom:"", materiau:"", vitesse_mm_s, z_depot_mm, z_deplacement_mm, debit_v}` (config = réponse de `/api/config`, tolère `null`).

- [ ] **Step 1: tests** — `longueurChemin([[0,0],[100,0]]) === 100` ; `[[0,0],[3,4]]` → 5. `resumeElement` d'une ligne de 100 mm avec recette `{debit_v:3}` → `"Ligne · 100 mm · 3,0 V"` ; d'un point `duree_s:0.3` → `"Point · 0,30 s · 3,0 V"` ; cercle de rayon 40 → `"Cercle · Ø 80 mm · 3,0 V"` ; cordon libre avec `profil:{type:"rampe",debut_v:2,fin_v:6}` → contient `"rampe 2→6 V"`. `dureeElement` : ligne 100 mm à 50 mm/s → 2 ; point 0,3 s → 0,3. `dureeTotale` de ces deux = 2,3. `reglagesEffectifs` rend la valeur propre quand elle existe. `recetteInitiale(null)` → vitesse 50, débit 3, `z_depot_mm`/`z_deplacement_mm` = 5 / 0 ; `recetteInitiale({vitesse_avance_mm_s:30,z_depot_mm:56.56,z_deplacement_mm:46.56})` les reprend.
- [ ] **Step 2:** lancer `cd webapp && node --test "front/tests/atelier-modele.test.mjs"` — attendu : échec (module absent).
- [ ] **Step 3:** implémenter `modele.js` ; formatage via `decimale` (virgule), longueurs arrondies au mm entier.
- [ ] **Step 4:** relancer — attendu : tous verts.
- [ ] **Step 5:** `git add … && git commit -m "feat(atelier): modèle d'éléments, résumés et durées"`.

### Task 2: Formes, échantillonnage et contrôle du plateau

**Files:** Create `js/pages/atelier/formes.js` · Test `tests/atelier-formes.test.mjs`.

**Interfaces — Produces :**
- `formeDepuisGeste(outil, p0, p1) -> {forme, chemin, params} | null` pour `ligne|rectangle|cercle|spirale|sinusoide` (décision 3) ; `null` si `|p1−p0| < 1 mm`.
- `echantillonner(points, pasMm = 1) -> points` : garde le 1er point, puis tout point à ≥ `pasMm` du dernier gardé, et toujours le dernier point du tracé.
- `pointsHorsPlateau(chemin, largeur, profondeur) -> number[]` (indices, base 0) ; un point sur le bord est dedans.

- [ ] **Step 1: tests** — ligne `(0,0)→(100,0)` : chemin de 2 points, `params.longueur===100`. Rectangle `(10,10)→(30,20)` : 5 points, premier = dernier = `[10,10]`. Cercle centre `(50,50)` vers `(90,50)` : 65 points, tous à 40 ± 1e-6 du centre, `params.rayon===40`. Spirale : rayon du dernier point = rayon demandé, rayon croissant. Sinusoïde `(0,0)→(100,0)` : premier `[0,0]`, dernier `[100,0]`, |v| max ≈ 10. Gestes de longueur 0 → `null`. `echantillonner` sur 1000 points à 0,1 mm d'écart garde ≈ 1 point/mm et le dernier point. `pointsHorsPlateau([[0,0],[320,300],[321,10],[5,-1]],320,300)` → `[2,3]`.
- [ ] **Step 2:** lancer — échec attendu.
- [ ] **Step 3:** implémenter (fonctions pures, aucun accès DOM).
- [ ] **Step 4:** lancer — verts. **Step 5:** commit `feat(atelier): formes et contrôle du plateau`.

### Task 3: Plateau, position du robot et vue zoom/pan

**Files:** Create `js/pages/atelier/plateau.js` · Test `tests/atelier-plateau.test.mjs`.

**Interfaces — Produces :**
- `plateauDepuisConfig(config) -> {largeur, profondeur, calibre:boolean}` : calibration → `largeur_mm × profondeur_mm` ; sinon course `limites_robot` (`y` = largeur, `x` = profondeur) ; config `null`/illisible → 320 × 300, `calibre:false`.
- `positionVersPlateau(calibration, position) -> [u, v] | null` : avec calibration, `u=(x−ox)·eux+(y−oy)·euy`, `v=(x−ox)·evx+(y−oy)·evy` (port JS de `robot_vers_canvas`) ; sans calibration `[y_mm, x_mm]` ; `null` si position absente, `perime`, ou non numérique.
- `graduations(largeur, profondeur, pas = 50) -> {u:number[], v:number[]}` (multiples de `pas` strictement dans le plateau).
- Vue : `vueInitiale() -> {zoom:1, cu:null, cv:null}` ; `boiteVue(plateau, vue) -> {x,y,w,h}` (viewBox en mm : taille `largeur/zoom × profondeur/zoom`, centrée sur `(cu,cv)` ou le centre du plateau) ; `zoomerAutour(plateau, vue, facteur, [u,v]) -> vue` (le point reste fixe à l'écran, `zoom` borné 1–8) ; `deplacerVue(plateau, vue, du, dv) -> vue` (le centre reste dans le plateau).

- [ ] **Step 1: tests** — `plateauDepuisConfig(null)` → `{largeur:320, profondeur:300, calibre:false}` ; avec calibration `{largeur_mm:320, profondeur_mm:300,…}` → `calibre:true`. Calibration `origine:[10,20], eu:[0,1], ev:[1,0]` : position `x_mm=60,y_mm=120` → `[100, 50]` (mêmes valeurs que `robot_vers_canvas`). Position `perime:true` → `null`. `graduations(320,300)` → `u:[50…300]`, `v:[50…250]`. `boiteVue` à zoom 1 = plateau entier ; à zoom 2 = 160 × 150. `zoomerAutour` avec facteur 100 reste à 8 ; avec 0,001 reste à 1 ; le point visé garde la même fraction dans la boîte avant/après. `deplacerVue` avec `du=1e6` garde `cu ≤ largeur`.
- [ ] **Step 2:** lancer — échec attendu. **Step 3:** implémenter. **Step 4:** verts. **Step 5:** commit `feat(atelier): plateau, position robot, vue zoom/pan`.

### Task 4: Machine à états du pointeur (modes, outils, brouillon)

**Files:** Create `js/pages/atelier/saisie.js` · Test `tests/atelier-saisie.test.mjs`.

**Interfaces — Produces :** `creerSaisie({ plateau, onVue, onSelection, onDeplacer }) -> saisie` avec :
- état lu : `saisie.outil` (`selection|point|libre|ligne|rectangle|cercle|spirale|sinusoide`), `saisie.mode` (`naviguer|dessiner`), `saisie.brouillon` (`{outil, points:[[u,v]…], nb}` ou `null`), `saisie.message`.
- `choisirOutil(outil)` (décision 2 ; annule un brouillon non vide, `message="Tracé annulé"`), `choisirMode(mode)`.
- `pointeur(evt)` avec `evt = {phase:"down"|"move"|"up"|"cancel", id, type:"pen"|"touch"|"mouse", u, v, du, dv, cible}` (`du/dv` = déplacement en mm depuis le dernier évènement, `cible` = id d'élément touché ou `null`). Effets : brouillon ; `onVue({deplacement:[du,dv]})` ; `onVue({pincement:{facteur,centre}})` (deux `touch` actifs) ; `onSelection(id|null)` ; `onDeplacer(id, du, dv)`.
- `annulerBrouillon()`, `validerBrouillon() -> {ok:true, elements:[…brouillons créables]} | {ok:false, message}` (refus si `pointsHorsPlateau` non vide : message « tracé hors plateau : points n° 3, 7 (plateau 320 × 300 mm) », brouillon conservé ; refus si moins de 2 points pour un cordon libre ; vide le brouillon en cas de succès).
- `texteBandeau() -> string` ex. `"Cordon libre en cours · 14 points"`.

- [ ] **Step 1: tests** (un par règle) — Dessiner + `mouse` + libre : `down`, 3 `move`, `up` → brouillon de 4 points, `validerBrouillon().ok` ; Dessiner + `touch` : aucun point ajouté, `onVue` reçoit le déplacement ; Dessiner + `pen` + deux `touch` simultanés : le tracé du stylet n'est pas modifié et `onVue.pincement` est émis ; `cancel` en plein geste : brouillon inchangé et geste abandonné ; Naviguer + `pen` sur `cible:"e2"` : `onSelection("e2")`, puis `move` avec `du=5` : `onDeplacer("e2",5,…)` ; Naviguer + `pen` sur le vide : déplace la vue ; outil `point` : 3 `down/up` → brouillon `nb=3`, `texteBandeau()==="Point · 3 points"` ; outil `cercle` : `down (50,50)`, `move`, `up (90,50)` → forme cercle rayon 40 ; appui sans mouvement en `libre` ou `cercle` → `validerBrouillon().ok===false` ; point hors plateau (`u=321`) → refus avec le message cité ci-dessus et brouillon conservé ; `choisirOutil("ligne")` avec brouillon non vide → brouillon `null`, `message==="Tracé annulé"` ; `choisirOutil("selection")` → `mode==="naviguer"`.
- [ ] **Step 2:** lancer — échec attendu. **Step 3:** implémenter (réutilise `formeDepuisGeste`, `echantillonner`, `pointsHorsPlateau`). **Step 4:** verts. **Step 5:** commit `feat(atelier): saisie au stylet (modes, outils, brouillon)`.

### Task 5: Profils de débit et validation des réglages

**Files:** Create `js/pages/atelier/profils.js` · Test `tests/atelier-profils.test.mjs`.

**Interfaces — Produces :**
- `PROFILS = ["constant","rampe","sinus","perso"]`.
- `profilParDefaut(type, debitV) -> {type, …}` : constant `{debit_v}` ; rampe `{debut_v, fin_v}` (debitV → debitV+2 borné) ; sinus `{min_v, max_v, periode_mm:20}` ; perso `{noeuds:[[0,debitV],[1,debitV]]}`.
- `normaliserProfil(profil) -> profil` : tensions bornées 0–10 (`borner` de `manuel/debit.js`), `periode_mm` ≥ 1, nœuds triés par fraction ∈ [0,1], 2 nœuds minimum.
- `libelleProfil(profil) -> string` (ex. `"rampe 2→6 V"`, `"3,0 V"`, `"sinus 2–6 V / 20 mm"`, `"perso · 4 nœuds"`).
- `borneVitesse(v)` (1–100, `NaN` → 1), `borneDuree(v)` (0,05–60, `NaN` → 0,05), `borneZ(v)` (≥ 0, `NaN` → 0).

- [ ] **Step 1: tests** — `normaliserProfil({type:"rampe",debut_v:-3,fin_v:99})` → 0 et 10 ; `libelleProfil({type:"rampe",debut_v:2,fin_v:6})==="rampe 2→6 V"` ; `borneVitesse("abc")===1`, `borneVitesse(500)===100` ; `borneDuree(0)===0.05` ; perso avec nœuds désordonnés → triés, ≥ 2 nœuds.
- [ ] **Step 2:** échec. **Step 3:** implémenter. **Step 4:** verts. **Step 5:** commit `feat(atelier): profils de débit et bornes`.

### Task 6: Magasin du projet

**Files:** Create `js/pages/atelier/projet.js` · Test `tests/atelier-projet.test.mjs`.

**Interfaces — Produces :** `creerProjet(recette) -> projet` (le module exporte aussi `projetCourant(recetteInitialeSiNouveau)` : le singleton) avec `projet.etat() -> {recette, elements, selection}` ; `abonner(fn) -> desabonner` ; `ajouter(brouillons) -> ids` (affecte les `id` `e1, e2…` jamais réutilisés) ; `supprimer(id)` ; `deplacer(id, du, dv, plateau)` (translation bornée au plateau : jamais de point hors plateau) ; `reordonner(id, nouvelIndex)` ; `monter(id)` / `descendre(id)` ; `selectionner(id|null)` ; `modifierElement(id, patch)` (valeurs passées par les bornes de `profils.js`) ; `modifierRecette(patch)` ; `resumes() -> [{id, numero, type, titre, detail, duree_s}]` ; `totaux() -> {nb, duree_s}`.

- [ ] **Step 1: tests** — ajouter 3 points → ids `e1..e3`, numéros 1..3 ; supprimer `e2` puis ajouter → nouvel id `e4` ; `reordonner("e3",0)` : ordre `e3,e1,e2` et la sélection (posée avant sur `e3`) reste `e3` ; supprimer l'élément sélectionné → `selection===null` ; `deplacer` d'un point à `u=319` de `+10` → reste ≤ 320 (borné, translation de tout l'élément réduite) ; `modifierElement("e1",{debit_v:99})` → 10 ; `abonner` appelé à chaque changement, plus après désabonnement ; `totaux()` cohérent avec `dureeTotale` (tâche 1).
- [ ] **Step 2:** échec. **Step 3:** implémenter (immutabilité simple : nouvel objet d'état à chaque action). **Step 4:** verts. **Step 5:** commit `feat(atelier): magasin du projet`.

### Task 7: Coquille de la page, canvas statique, thèmes

**Files:** Modify `js/pages/atelier.js`, `index.html` · Create `public/css/atelier.css`, `js/pages/atelier/canvas.js` (rendu seul) · Modify `js/dom.js` (+ `saisieTexte` exporté) et `js/pages/manuel.js` (l'importe, supprime sa copie).

**Interfaces — Consumes :** `plateauDepuisConfig`, `graduations`, `boiteVue`, `positionVersPlateau` (tâche 3), `projetCourant` (tâche 6). **Produces :** `monterCanvas(zone, {getPlateau, getProjet, getVue, getBrouillon, getPosition}) -> {rendre(), svg, aPixelMm()}` ; `aPixelMm()` = mm par pixel écran (pour dimensionner marqueurs et numéros indépendamment du zoom).

- [ ] **Step 1:** `atelier.js` : grille `176px 1fr 340px` × `1fr 56px` comme la maquette (`.outils`, `.zone`, `.panneau`, `.barre`), charge `/api/config` (erreur → course par défaut + `alerte` non bloquante), s'abonne à `store` pour la position, renvoie le démontage. `atelier.css` : tokens existants uniquement, classes de la maquette (`.outils`, `.outil`, `.modes`, `.chip`, `.zoom`, `.el`, `.num`, `.heritage`, `.tr`, `.tr-sel`, `.pt`, `.vide`, `.nb`, `.hd`, `.rob`) ; `<link>` ajouté à `index.html`.
- [ ] **Step 2:** `canvas.js` rend : fond + grille 10/50 mm + graduations, éléments (cordons `.tr`, points `.pt`), élément sélectionné en `.tr-sel` avec poignées `.hd`, déplacements à vide en pointillés (fin de l'élément *n* → début de *n+1*, `.vide`), pastilles numérotées `.nb` à côté du début de chaque élément, position du robot `.rob`. Tailles des marqueurs = pixels × `aPixelMm()`.
- [ ] **Step 3: vérif navigateur** (serveur lancé, sim connectée par `POST /robot/connecter {"sim":true}`) : ouvrir `#/atelier`, injecter quelques éléments via la console (`projetCourant().ajouter(…)` exposé en `window.__atelier` **uniquement si `location.search` contient `debug`**) ; comparer à la maquette (ouvrir `docs/maquette/maquette.html`) en clair et sombre. Pas encore d'interaction.
- [ ] **Step 4:** `node --test "front/tests/*.test.mjs"` et `python3 -m pytest -q` verts. **Step 5:** commit `feat(atelier): coquille, canvas statique, thèmes`.

### Task 8: Canvas interactif (stylet, doigt, souris), outils, modes, zoom

**Files:** Modify `js/pages/atelier/canvas.js`, `js/pages/atelier.js` · Create le DOM de la colonne d'outils et du bandeau de modes dans `atelier.js`.

**Interfaces — Consumes :** `creerSaisie` (tâche 4), `zoomerAutour`/`deplacerVue` (tâche 3), `projet.ajouter/selectionner/deplacer`.

- [ ] **Step 1:** colonne d'outils (sections Sélection, Dosage, Formes, Importer) : libellés et raccourcis comme la maquette (`Sélectionner V`, `Point P`, `Cordon libre C`, `Ligne L`, `Rectangle R`, `Cercle O`, `Spirale S`, `Sinusoïde N`, `Image · SVG · 3D` grisé) ; outil actif `.on`.
- [ ] **Step 2:** brancher `pointerdown/move/up/cancel` du SVG sur `saisie.pointeur` (conversion écran → plateau par `svg.getScreenCTM().inverse()`, `setPointerCapture`, `cible` = `data-id` de l'élément sous le pointeur, `touch-action:none`, molette = zoom, `contextmenu` bloqué). Brouillon rendu en pointillés `.brouillon`.
- [ ] **Step 3:** bandeau flottant `.modes` : segment Naviguer/Dessiner ; quand un brouillon existe, ajoute puce `texteBandeau()` + **Annuler** + **Valider le tracé** (`validerBrouillon()` → `projet.ajouter`, ou affiche le message de refus dans une `alerte warn`). Puces du bas : « Plateau 320 × 300 mm » (ou « Course … · non calibré »), « Curseur u · v » (virgule décimale) ; contrôle de zoom −/%/+ (réinitialise au clic sur le pourcentage).
- [ ] **Step 4: vérif navigateur** : souris — tracer un cordon libre, une ligne, un cercle ; valider ; annuler ; hors plateau refusé (zoom arrière impossible : tracer à la limite après un déplacement) ; molette ; mode Naviguer déplace/sélectionne/translate. **Limite connue à noter** : `setPointerCapture` et le rejet de la paume ne se prouvent pas par événements synthétiques — l'essai réel stylet/doigt est demandé à l'utilisateur sur iPad.
- [ ] **Step 5:** suites de tests vertes ; commit `feat(atelier): canvas interactif, outils, modes, zoom`.

### Task 9: Panneau de droite et barre du bas

**Files:** Create `js/pages/atelier/panneau.js`, `js/pages/atelier/barre.js` · Modify `js/pages/atelier.js`.

**Interfaces — Consumes :** `projet.resumes/totaux/modifierElement/modifierRecette/reordonner/monter/descendre/supprimer/selectionner`, `PROFILS`, `profilParDefaut`, `libelleProfil`, `borneVitesse/borneDuree/borneZ`, `reglagesEffectifs`.

- [ ] **Step 1:** bloc *Éléments · N* : lignes `.el` (numéro `.num`, type + résumé `small`, durée), `.on` sur la sélection, clic = sélectionner, glisser le numéro (pointer events, index cible calculé par la position verticale) = réordonner ; mention « Ordre d'exécution = ordre de dessin. Glisser pour réordonner. » ; état vide : « Aucun élément. Choisir un outil et dessiner sur le plateau. ».
- [ ] **Step 2:** bloc *Élément k · Cordon|Point* : cordon → segment Constant/Rampe/Sinus/Perso (valeurs selon `profilParDefaut`, éditeur de nœuds pour Perso : lignes « position % / V », ajouter/supprimer), vitesse, Z dépôt avec pastille **recette** tant que `null` (clic sur la pastille ou champ modifié = valeur propre ; bouton « Revenir à la recette ») ; point → durée, débit. Boutons Monter, Descendre, **Supprimer**. Tous les champs passent par les bornes (valeur invalide → remise à la dernière valeur valide).
- [ ] **Step 3:** bloc *Recette* : matériau (texte libre), Z déplacement (+ rappel « Z+ descend : le Z de déplacement doit être plus petit que le Z de dépôt », avertissement si ce n'est pas le cas), vitesse, Z dépôt, débit par défaut ; texte d'héritage de la maquette.
- [ ] **Step 4:** barre du bas : « N éléments », « ≈ X s durée estimée (hors déplacements) », boutons **Enregistrer dans Recettes**, **Essai à blanc**, **Lancer**, **tous `disabled`** avec `title` explicite (« Disponible au plan 5 » / « … au plan 4 : exécution multi-éléments »). Lancer ne doit en aucun cas appeler le serveur.
- [ ] **Step 5: vérif navigateur** (mêmes réglages qu'en tâche 7) : édition de chaque champ, réordonner par glisser et par boutons, supprimer, sélection synchronisée liste ↔ canvas. Suites vertes ; commit `feat(atelier): panneau d'éléments, propriétés, recette, barre d'action`.

### Task 10: Clavier, tactile et finitions d'accessibilité

**Files:** Modify `js/pages/atelier.js`, `public/css/atelier.css`.

- [ ] **Step 1:** raccourcis V P C L R O S N (ignorés si `saisieTexte(e)` ou modificateur Ctrl/Cmd/Alt), Suppr / Retour arrière = supprimer la sélection (hors saisie), jamais Échap ; écouteurs retirés au démontage (test à la main : naviguer vers `#/manuel` puis taper `P` n'a aucun effet).
- [ ] **Step 2:** `@media (pointer: coarse)` : boutons d'outils, segment de modes, Annuler/Valider, Monter/Descendre ≥ 44 px ; anneau de focus visible sur tous les contrôles ; contraste vérifié (thèmes clair et sombre) ; `aria-label`/`aria-pressed` sur outils et modes.
- [ ] **Step 3: vérif navigateur** à 768, 1024 et 1280 px de large : barre ARRÊT reste visible et inchangée, aucun défilement horizontal, canvas gardant le rapport 320/300. Commit `feat(atelier): raccourcis, cibles tactiles, accessibilité`.

### Task 11: Conformité à la maquette et à la spec, revue finale, documentation

**Files:** Create `docs/superpowers/plans/2026-11-26-front-atelier-conformite.md` (tableau rempli) · Modify `docs/superpowers/REPRISE.md`, `CLAUDE.md` (état d'avancement), `docs/README.md` si un index y référence le front.

- [ ] **Step 1: comparaison visuelle** — servir la page et la maquette, captures d'écran des deux à 1280 et 768 px, thèmes clair et sombre, états : vide, 7 éléments, élément sélectionné, brouillon en cours. Comparer zone par zone : colonne d'outils (sections, ordre, raccourcis, couleurs), bandeau de modes, plateau (grille, graduations, pastilles, pointillés, robot, poignées), puces et zoom, panneau (3 blocs), barre du bas. Noter chaque écart dans le tableau (corrigé / volontaire + raison / reporté).
- [ ] **Step 2: contrôle fonctionnel** — dérouler ligne par ligne la spec § 7.1 et § 8 (tableau de conformité : outil V, P, C, L, R, O, S, N ; Importer grisé ; un tracé = un élément ; plateau 320 × 300 ; grille ; graduations ; numéros ; pointillés ; position robot ; poignées ; zoom et déplacement ; coordonnées du curseur ; Naviguer/Dessiner ; bandeau + Annuler + Valider ; rien ne part au robot ; liste + réordonner + sélection synchronisée ; propriétés avec pastille recette ; recette ; barre du bas). Chaque ligne n'est cochée que si **essayée dans le navigateur**, avec la méthode utilisée ; sinon « non vérifié : à tester sur iPad / au banc ».
- [ ] **Step 3: revue finale indépendante** — un sous-agent Opus relit la branche entière (diff depuis `feature/front-manuel`), y compris la section « Revue — cas à ne pas casser » ; **une seule passe de corrections**, chaque constat important avec un test d'abord en échec quand c'est de la logique.
- [ ] **Step 4:** suites complètes vertes (`node --test`, `python3 -m pytest -q`). Mettre à jour `REPRISE.md` (plan 3 livré, limites : stylet/iPad non testés, Lancer/Essai/Enregistrer grisés, projet perdu au rechargement, pièges rencontrés) et `CLAUDE.md` (ligne d'état). Commit `docs: plan 3 (Atelier) livré, conformité maquette`, puis push et PR vers `feature/front-manuel` ou `master` selon l'état de la PR 2.
- [ ] **Step 5:** rendre à l'utilisateur le **tableau d'écarts** (conforme / volontaire / non vérifié) avant de dire « fini ».
