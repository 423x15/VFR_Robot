# Chantier 2b — Manipulation directe (rayons, sinusoïde, durée du point, pinceau de débit) : conception et plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Origine :** retours d'Alexis après essai du chantier 2 : les réglages par champs dans le panneau sont trop lourds ; tout doit se faire **en tirant sur le dessin**, le panneau ne servant qu'au réglage fin. Ce document **complète** la section 7 de `specs/2026-12-01-retours-salon-courbes-z3d-design.md` (la poignée de rayon, reportée au chantier 2, est ici faite).

**Goal :** poignées sur le plateau pour le rayon des coins, la sinusoïde et la durée d'un point ; un pinceau de débit façon Paint.

**Architecture :** toute la logique est pure et testée (`courbe.js`, `formes.js`, `modele.js`, nouveau `peinture.js`) ; `saisie.js` route les poignées (ids `"<id>#<clé>"`) et le pinceau ; `canvas.js` les dessine. Le front calcule déjà une tension par point (`tensionA`) : le pinceau ajoute un type de profil `peinture`, **sans toucher au serveur ni au robot**.

## Décisions d'Alexis
- Pinceau : **taille** (diamètre en mm le long du cordon = longueur de la transition), **dureté** (forme du bord), **intensité** (jusqu'où il pousse vers la valeur) ; choix du débit en V ; gomme. Comparable à Paint.
- Stockage : option C, **200+ échantillons de débit répartis sur la longueur du cordon** (un par mm, bornés à 50–1000), alignés par fraction de longueur.
- Le panneau de droite reste pour le réglage fin et affiche la courbe de débit peinte.
- Le bouton « le robot vérifie cet endroit » et le Dispense Z pris sur le robot restent au **chantier 3**.

## Choix de moi (à relire)
- Poignées (ids) : coin `"<id>#<i>"` (point clé, un appui sans glisser bascule Smooth/Corner), rayon `"<id>#r<i>"`, sinusoïde amplitude `"<id>#a"` et période `"<id>#p"`, durée d'un point `"<id>#d"`.
- Rectangle = courbe fermée à 4 coins (`forme: "courbe"`, `params.modele: "rectangle"`), donc mêmes poignées. Les recettes déjà enregistrées avec `forme: "rectangle"` restent valides (non éditables par coins).
- Dureté : `0` = bord très doux, `1` = bord franc ; courbe de fondu = lissage (smoothstep). Intensité appliquée par **coup de pinceau** (le chevauchement des gouttes d'un même trait ne s'additionne pas, comme dans Paint).
- Doigt (`touch`) : en mode Dessiner il navigue, comme pour les autres outils ; le pinceau se commande à la souris ou au stylet. Les poignées se tirent au doigt en mode Naviguer.
- Un appui sur une poignée d'un élément sélectionné, **hors brouillon en cours**, la saisit même si un outil de tracé est actif (sinon on ajouterait un point par erreur).
- Le profil de débit peint est annulable (pile de 20 traits) ; la gomme repeint avec le débit de base.

## Global Constraints
Texte visible en anglais ; code/commentaires/tests/commits en français ; pas de dépendance ; recettes anciennes compatibles ; serveur et robot inchangés ; tests d'abord pour toute logique pure.

## Review Focus
- Rayon tiré au-delà des cordes voisines ou vers l'extérieur : borné, jamais de `NaN` ni d'inversion (Task 1).
- Un appui sans glisser sur la poignée d'un coin bascule le type ; un glissé ne le bascule pas (Task 2).
- Peinture à intensité < 1 sur un trait qui repasse plusieurs fois sur la même zone : pas d'accumulation au-delà de l'intensité (Task 5).
- Peindre ne change jamais la longueur ni la géométrie ; changer la forme après coup garde la peinture alignée par fraction (Task 5).
- Une recette avec profil `peinture` s'enregistre, se recharge et s'exécute (tensions envoyées au serveur identiques à l'affichage) (Task 6).

---

## Task 1 — Rayon des coins : géométrie et poignées (pur)
**Files :** `front/js/pages/atelier/courbe.js`, `front/tests/atelier-courbe.test.mjs`
**Interfaces :** `positionPoigneeRayon(pointsCles, ferme, index, decalageMm = 0) -> [u, v] | null` (null si le point n'est pas un `coin` avec deux voisins, ou voisin confondu) ; `rayonDepuisPosition(pointsCles, ferme, index, [u, v], decalageMm = 0) -> number | null` (borné à `[0, RAYON_MAX_MM]`). La poignée est sur la bissectrice intérieure à `decalageMm + r × (1/sin(φ/2) − 1)` du sommet (φ = angle intérieur) ; `rayonDepuisPosition` est l'inverse (distance moins le décalage, 0 si négatif).
- [ ] Tests : carré 10×10, coin `(0,0)` : `positionPoigneeRayon` à rayon 0 + décalage 3 = `(3/√2, 3/√2)` ; à rayon 2 + décalage 0 → distance 2×(√2−1) du sommet ; aller-retour `rayonDepuisPosition(positionPoigneeRayon(r)) ≈ r` pour r = 1, 2, 4 ; position derrière le sommet → 0 ; très loin → 500 ; point `lisse` → `null` ; sommet voisin confondu → `null` ; courbe ouverte, premier point → `null`.
- [ ] Implémenter, tests verts, commit `feat(atelier): géométrie des poignées de rayon`.

## Task 2 — Rectangle à 4 coins, poignées de coin et de rayon, bascule
**Files :** `formes.js`, `modele.js`, `projet.js`, `saisie.js`, `canvas.js`, tests `atelier-formes`, `atelier-modele`, `atelier-projet`, `atelier-saisie`
**Interfaces :** `formeDepuisGeste("rectangle", p0, p1)` → `{ forme: "courbe", chemin, params: { points_cles: 4 coins rayon 0, ferme: true, modele: "rectangle", largeur, hauteur } }` ; `resumeElement` affiche `Rectangle` si `params.modele === "rectangle"` ; `poigneesElement(element, mmParPixel = 0.5)` ajoute pour une courbe les poignées de rayon (`id "<id>#r<i>"`, `forme: "rayon"`) des points `coin` ; `projet.deplacerPoignee` accepte une clé non numérique `r<i>` (règle le rayon via `rayonDepuisPosition`, décalage `12 × mmParPixel`) ; `projet.basculerPointCle(id, index)` ; `saisie` : événement avec `mm` (mm par pixel), `onBasculer(id, index)` à la fin d'un appui sur poignée sans dépassement du seuil ; poignée saisie même en mode Dessiner hors brouillon.
- [ ] Tests : rectangle par geste = courbe fermée à 4 coins, premier = dernier = p0, aucun sommet manquant (4 sommets à 0 mm du chemin), `params.largeur/hauteur` conservés ; résumé `Rectangle · …` ; `poigneesElement` : carré avec un coin de rayon 2 → poignée `e#r1` en plus ; `deplacerPoignee("e1","r1",u,v)` règle le rayon (et ne bouge pas les points) ; `basculerPointCle` lisse↔coin et sans effet hors courbe ; `saisie` : appui + relâche sans bouger sur `e1#2` → `onBasculer("e1",2)` ; glissé → `onPoignee`, pas de bascule ; en mode Dessiner sans brouillon, appui sur `e1#1` = poignée (aucun point ajouté) ; avec brouillon en cours, un appui ajoute un point.
- [ ] Mettre à jour les tests existants du rectangle (forme, chemin) et de `poigneesElement` ; implémenter ; canvas : cercle plein = point clé (rond lisse / carré coin), flèche `↗` (petit triangle) = rayon, ligne pointillée sommet→poignée ; passer `mm` dans l'événement du canvas. Commit `feat(atelier): rayon des coins à la poignée, rectangle à 4 coins, bascule lisse/coin`.

## Task 3 — Sinusoïde : poignées d'amplitude et de période
**Files :** `formes.js`, `modele.js` (`poigneesElement`), `projet.js`, `canvas.js`, tests formes/modele/projet
**Interfaces :** `poigneesSinusoide(chemin, params) -> [{id: "a"|"p", u, v}]` (a : sur la première crête, p : au bout de la première période, sur la droite) ; `amplitudeDepuisPosition(chemin, [u,v]) -> number` (distance à la droite p0-p1, bornée 0–100) ; `periodesDepuisPosition(chemin, [u,v]) -> integer` (`round(L / λ)`, λ = projection sur la droite, borné 1–50). `projet.deplacerPoignee(id, "a"|"p", u, v)` → `reglerSinusoide`.
- [ ] Tests : sinusoïde de `(0,0)` à `(100,0)`, amplitude 10, 4 périodes : poignée `a` en `(6.25, 10)` ; poignée `p` en `(25, 0)` ; `amplitudeDepuisPosition(…,[10,30]) = 30` ; `periodesDepuisPosition(…,[50,0]) = 2`, `[20,0] = 5`, `[0.5,0] = 50`, `[-5,0] = 50` ; tirer `p` à `(50,0)` via le projet donne 2 périodes et un chemin régénéré dont les extrémités n'ont pas bougé.
- [ ] Implémenter ; canvas : poignées losange (a) et chevron (p) ; commit `feat(atelier): poignées d'amplitude et de période de la sinusoïde`.

## Task 4 — Durée d'un point : poignée
**Files :** `modele.js`, `projet.js`, `canvas.js`, tests modele/projet
**Interfaces :** `poigneePoint(point) -> [u, v]` = `(x + R, y)` avec `R = 6 + 30 × √duree_s` (durée effective de la recette si le point n'a pas la sienne) ; `dureeDepuisPosition(point, [u, v], recette) -> number` (inverse, bornée par `borneDuree`, arrondie à 0,05 s). `poigneesElement` renvoie pour un point `{id: "<id>#d", forme: "duree"}`. `projet.deplacerPoignee(id, "d", u, v)` règle `duree_s`.
- [ ] Tests : durée 0,3 s → `R ≈ 22.4` ; aller-retour sur 0,3 / 1 / 4 s ; position proche du centre → 0,1 s ; très loin → 60 s ; poignée tirée via le projet met `duree_s` à l'élément (plus d'héritage).
- [ ] Implémenter ; canvas : anneau fin de rayon `R` autour du point sélectionné + poignée ; commit `feat(atelier): la durée d'un point se règle en tirant`.

## Task 5 — Pinceau : logique pure (`peinture.js`)
**Files :** Create `front/js/pages/atelier/peinture.js` ; Modify `profils.js` ; Tests `front/tests/atelier-peinture.test.mjs`
**Interfaces :**
- `creerPeinture(profil, longueurMm, debitBase) -> { type: "peinture", base_v, echantillons: number[] }` — `N = bornes(round(L), 50, 1000)`, `N + 1` valeurs = le profil courant échantillonné (`tensionA`) ;
- `creerTrait(profil, { v, tailleMm, durete, force }, longueurMm) -> { poser(f: number): profil }` — chaque `poser` renvoie un nouveau profil `peinture` ; poids d'une goutte `w(d) = 1` si `d ≤ durete × R`, sinon `1 − smoothstep((d/R − durete) / (1 − durete))` pour `d < R`, 0 au-delà (`R = tailleMm / 2`, `d` en mm le long du cordon) ; valeur = `avant + (v − avant) × W × force` avec `W` = plus grand poids vu pendant ce trait ;
- `projeterSurChemin(chemin, u, v) -> { f, distanceMm }` ;
- `borneesPinceau({v, tailleMm, durete, force, gomme}) -> idem` (v 0–10, taille 2–100, dureté 0–1, intensité 0,05–1) ;
- `profils.js` : `tensionA` gère `peinture` (interpolation linéaire des échantillons, `f` borné) ; `normaliserProfil` borne chaque échantillon à 0–10 et exige ≥ 2 valeurs ; `libelleProfil` → `painted` ; `poigneesProfil` → `[]`.
- [ ] Tests : `creerPeinture` d'un profil constant 5 V → N+1 valeurs à 5, `N` borné (cordon de 10 mm → 50, de 5000 mm → 1000) ; d'une rampe 0→10 : le profil échantillonné reproduit la rampe à 0,05 V près ; trait de 3 V, taille 10, dureté 1, intensité 1 au milieu de 100 mm : valeurs `3` à ±5 mm, `5` à ≥ 5,1 mm ; dureté 0 : décroissance monotone, centre 3 V, bord 5 V ; intensité 0,5 : centre 4 V ; **repasser 10 fois au même endroit dans un même trait ne descend pas sous 4 V** ; deux traits successifs s'additionnent (second trait part du résultat du premier) ; gomme (v = base) rétablit 5 V ; `projeterSurChemin` sur un L : `f` correct, distance correcte, hors-chemin → grande distance ; `borneesPinceau` clampe ; `tensionA(peinture, f)` interpolé et borné ; `normaliserProfil` refuse < 2 échantillons (retombe sur constant) et borne 12 V → 10 V.
- [ ] Implémenter ; commit `feat(atelier): pinceau de débit (logique pure) et profil peinture`.

## Task 6 — Pinceau : outil, palette, curseur, annulation
**Files :** `projet.js`, `saisie.js`, `atelier.js`, `canvas.js`, `panneau.js`, `atelier.css`, tests `atelier-projet`, `atelier-saisie`, `atelier-execution`
**Interfaces :** `projet.debutTrait(id, parametres)`, `projet.poserTrait(id, u, v)` (interpole des gouttes entre deux positions, pas ≤ taille/4 ; ignore les positions à plus de `max(taille/2, 12 px)` du chemin), `projet.finTrait()`, `projet.annulerTrait()` (pile de 20) ; `saisie` : outil `"pinceau"` (touche `B`), événements pinceau (`onPeindre({phase, id, u, v, mm})`), l'appui sur un cordon le sélectionne ; palette dans la barre d'outils de gauche (section « Flow » : curseur et champ `Flow (V)`, `Size (mm)`, `Hardness`, `Strength`, case `Eraser`, bouton `Undo stroke`) ; anneau du pinceau au curseur ; panneau : le sélecteur de profil affiche `Painted` actif, « Constant » remet à plat ; le graphe montre la courbe peinte (sans nœuds).
- [ ] Tests : `peindre` via le projet change le profil en `peinture` et laisse `chemin` identique ; annulation restaure le profil d'avant ; `executer` (`atelier-execution`) : les tensions envoyées au serveur d'un cordon peint = `tensionA` aux mêmes fractions ; saisie : pinceau + souris sur un cordon sélectionné émet `onPeindre` down/move/up, un doigt (`touch`) ne peint pas, outil indisponible en mode démo.
- [ ] Implémenter ; commit `feat(atelier): pinceau de débit (outil, palette, annulation)`.

## Task 7 — Essai au navigateur, documentation, passage final
- [ ] Serveur de simulation : carré (outil Rectangle), tirer un coin → rayon en direct, basculer un coin en lisse et retour ; sinusoïde (poignées) ; point (étirer la durée) ; pinceau (2 V dans les angles, 5 V ailleurs, taille et dureté) et gomme ; enregistrer en recette, recharger, rouvrir ; mode démo inchangé. Captures.
- [ ] Mettre à jour `REPRISE.md`, `webapp/CLAUDE.md`, `BANC-A-TESTER.md` (débit peint au robot réel : transition 5 → 2 V à vitesse constante), `docs/05-trace-cordon.md` si besoin ; suites complètes ; commit `docs: chantier 2b livré en simulation`.
