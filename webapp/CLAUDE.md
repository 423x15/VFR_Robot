# Webapp VFR Robot — contexte pour Claude Code

> Documentation complète et à jour : [`../docs/README.md`](../docs/README.md) (API : `docs/06-webapp-api.md`, tracé : `docs/05-trace-cordon.md`).

## Objectif
Interface web (PC du banc, iPad) pour piloter le doseur preeflow eco-PEN (via `banc-dosage/`) et le robot Janome JR3303N-BC (Ethernet) : dessiner des éléments (points de
dosage, cordons) sur un plateau calibré, les exécuter (essai à blanc ou dosage), piloter à la main, configurer et calibrer le banc.

## Où en est la refonte du front
Nouveau front (JS natif, sans build) sous `/app/` ; `/` y redirige. Les anciennes pages `static/` ont été retirées (2026-12-02). **Avancement, feuille de route, acquis, pièges : [`../docs/superpowers/REPRISE.md`](../docs/superpowers/REPRISE.md).**
Essais à faire avec le robot réel (tout est en simulation pour l'instant) : [`../docs/superpowers/BANC-A-TESTER.md`](../docs/superpowers/BANC-A-TESTER.md).

## Stack
- Backend : FastAPI (Python 3.10+), pytest. Frontend : modules ES natifs, `node --test` (Node ≥ 22, développement seulement). Pas de framework JS, pas de build.

## Structure
```
webapp/
  main.py          FastAPI : routers, PIN, protection inter-sites, Cache-Control no-cache sous /app/
  api/             routes minces : robot, doseur, trajectoire (+ POST /api/execution, /api/stop, SSE /api/events), manuel (WebSocket JOG),
                   calibration, config, etat (GET /api/etat), auth, securite
  services/        logique : robot, doseur, trajectoire (executer_cordon / executer_point / executer_projet), manuel, calibration, defaut (DI2), preparation, config
  front/           NOUVEAU front : index.html, js/ (pages banc, manuel, atelier, recettes ; store, routeur), public/ (login, polices, CSS), tests/ (node)
  config.json      VRAIE config du banc (calibration, Z, vitesses) : **non suivie par git**, créée au premier enregistrement (défauts dans services/config.py) ; ne pas la modifier pendant des essais, la sauvegarder à part
  logs/            tracés M7 refusés par le robot (JSON rejouables), ignoré par git
  tests/           pytest, tout en simulation (TestClient / httpx installé)
```

## Dépendances externes
- `banc-dosage/` : pilotes doseur et robot (`RelayD`, `AoB`, `ModbusRTU`, `JanomeEthernet`) et simulateurs.

## Règles
- Les services doseur/robot sont indépendants : on doit pouvoir utiliser l'un sans l'autre.
- Toutes les règles de sécurité du [`CLAUDE.md` racine](../CLAUDE.md) s'appliquent : « Règles de sécurité — non négociables dans le code » (doseur)
  et « Règles de sécurité supplémentaires (robot) ».
- **Service robot** (`services/robot.py`, routes `/robot/*`) : seul propriétaire de la connexion TCP
  (le robot n'en accepte qu'une). Actions non bloquantes en thread : `initialiser` (R0),
  `lancer_programme` (R1 vérifié par B1 + R3), `arreter` (R4 = annule le cycle, le robot repart
  au départ). Refus si non armé (403) ou occupé / pas en standby (409). Pendant une action,
  `statut`/`position` renvoient les dernières valeurs (`perime: true`).
- Validé sur le robot réel : R0, R1 (intermittent), R3, R4, B1, N0. **Non validés** (routes en 501) :
  R2 home.
- **Mise en route** (`/app/`, écran Banc › « Start-up », `front/js/pages/banc/miseenroute.js`) : check-list dont chaque état est lu
  sur la réalité (`GET /robot/preparation`) : réseau du PC, ping, connexion, mode External Run + canal
  Ethernet, init R0, armement, doseur ; bandeau vert quand tout est OK. Les boutons qui font bouger le
  robot (init, armer, ramener au départ) exigent la case « zone dégagée / main sur l'arrêt d'urgence ».
  Case « Simulation » pour essayer sans matériel. Logique dans `services/preparation.py`.
- **Tracé de chemin** : voir « Tracé continu (M7) » plus bas et `../docs/05-trace-cordon.md`. Après un arrêt (R4) le robot reste en pause :
  `POST /robot/retour-origine` le sort de la pause et le ramène en 0/0/0.
- Câblage : `POST /robot/connecter` et `POST /doseur/connecter` appellent `init_services()` de
  `api/trajectoire.py`. Aucun script de lancement `--sim` n'existe : connecter via ces routes.
- Tests : `cd webapp && python3 -m pytest -q` et `node --test "front/tests/*.test.mjs"` ; les routes sont testées avec `TestClient` et des robots/doseurs factices ou simulés.
- Port par défaut : 8000. Le port série se passe en variable d'environnement ou config.

## Tracé continu (M7), dosage et arrêt — état au 2026-11-18
- `executer_chemin` utilise **M7** (`JanomeEthernet.chemin_continu`, ≤ 249 points cibles par commande, lignes = points de
  passage, arcs = point d'arc + point d'arrivée) ; `trace_continu_m7: false` dans `config.json` = retour à un M2/M3 par segment.
  Chemin : ré-échantillonné à 1 mm, lissé (`lisser`, coins conservés), segmenté (tolérance `simplification_tolerance_mm` 0,8).
- Approche du 1er point et retour 0/0/0 en M2 lent (`vitesse_approche_mm_s`), pas en M1 (trop brutal). `POST /robot/retour-origine`
  (bouton **Go home** de la barre du haut) sort de la pause par R3 puis retourne en 0/0/0.
- Progression affichée = position ESTIMÉE par le serveur (événement SSE `pos`), recalée à chaque fin de tronçon.
- Dosage : flashs courts (0,6 s) renouvelés toutes les 0,25 s ; premier flash immédiat + `pre_dosage_s` d'avance. Consigne de débit sur **AO5**.
- `/api/stop` : doseur coupé en premier, R4 dans un thread. Le robot répond à R4 avec ~6 s de retard (non élucidé).

- Repère : l axe Y du robot est inversé par rapport au canvas (`inverser_y: true`, confirmé au banc) ; arrêt du dosage à l arrivée estimée (`decalage_arret_dosage_s`), confirmé efficace.

## Mises à jour du 2026-11-30
- **Interface et messages en anglais** (front, erreurs serveur et pilotes, lanceur) ; code, commentaires et docs en français. **Règle permanente pour toute nouvelle fonctionnalité : voir « Règle permanente » dans `../CLAUDE.md`.** Certains messages servent de condition dans le code : modifier texte et test ensemble.
- **Suivi du stylet** : WebSocket `/ws/manuel` (`suivi`, `suivi_stop`) → `ServiceManuel.suivre` → `ServiceRobot.suivi_demarrer / suivi_pas / suivi_arreter` (petits M2, Z constant, 12 mm, 40 mm/s, garde 0,6 s). Exclusif avec JOG et tracés.
- **M7** : coupé aux virages > 110° (`ANGLE_COIN_M7_MAX_DEG`, `angle_virage_deg` dans `services/trajectoire.py`) ; refus `FFFF` enrichi (`B1`, `F1`, `F2`) ; tronçon refusé enregistré dans `webapp/logs/`.
- **Config** : `vitesse_avance_mm_s` / `vitesse_approche_mm_s` bornées 1 à 100 mm/s côté serveur ; `GET /doseur/ports` masque les ports internes ; `GET /api/etat` donne `doseur.port` et n'est plus dans le journal d'accès.
- **Go home** (barre du haut) = `POST /robot/retour-origine`, après `POST /robot/armer` si besoin.

## Mises à jour du 2026-12-01
- **Bench** : calibration guidée avec le pavé `front/js/pages/manuel/pave.js` (autorisation pure `autorisationPave`, mêmes règles que Manuel) ; sous-page « Work area » supprimée (`limites` n'est plus que le repli de `_repere` sans calibration) ; « Heights and speeds » = valeurs par défaut du Workshop. Détail : `docs/superpowers/plans/2026-12-01-bench-nettoyage.md`.
- **Courbes (Workshop)** : outil « Curve » ; modèle et géométrie dans `front/js/pages/atelier/courbe.js` / `modele.js` ; sinusoïde réglable. Détail : `docs/superpowers/plans/2026-12-01-courbes-workshop.md`.
- **Manipulation directe (Workshop)** : poignées sur le plateau (rayon des coins, sinusoïde, durée d'un point) et pinceau de débit (`atelier/peinture.js`, profil `peinture`). Ids de poignées `"<id>#<clé>"` : `#<i>` point clé, `#r<i>` rayon, `#a`/`#p` sinusoïde, `#d` durée. Détail : `docs/superpowers/plans/2026-12-01-manipulation-directe.md`.
- **Z par point** : `z_mm` (un Z par point) dans `POST /api/execution`, tracé en lignes seulement (`segmenter_chemin(arcs=False)`, `executer_chemin(..., sans_arcs=True)`) ; `POST /api/aller-a` (Go here). Front : `atelier/hauteur.js` (repères) ; le panneau Robot d'origine a été remplacé le soir même par l'assistant (ligne suivante). Détail : `docs/05-trace-cordon.md`.
- **Atelier simplifié (soir du 2026-12-01)** : barre de gauche réduite (menu Shape), panneau liste ↔ élément (`atelier/panneau.js`), courbes à un rayon par point (plus de `type` lisse/coin, migration au chargement), rectangle à rayon commun, assistant « Check with robot » (`atelier/assistant-z.js`, réutilise `POST /api/aller-a` et `manuel/pave.js` en mode Z seul), annuler/rétablir global dans `projet.js`. `apprentissage.js` et l'outil Height sont supprimés. Détail : `docs/superpowers/plans/2026-12-01-atelier-simplifie.md`.

## Mises à jour du 2026-12-11 (le MCP part d'images, de texte et de motifs)
- **Outils MCP** (`serveur_mcp/`) : `images.py` (`importer_image`, `apercu_recette(zone)`, `redresser_image` ; Pillow, rendu `rendu.py`), `texte.py` (`ajouter_texte`), `transformation.py` (`transformer_dessin`), `repetition.py` (`repeter`). Détail et règles de refus : `../docs/14-serveur-mcp.md`. Le MCP reste sans réseau : il ne lit que le chemin local d'une image (chemins réseau et relatifs refusés).
- **Image de fond d'une recette** : `image_fond {id, u, v, largeur_mm}` (`services/recettes.py` ; le PNG est dans `data/images/`, non versionné), `GET /api/images/{id}`, `PUT` sans le champ = on le garde, `null` = on le retire. Front : état `image_fond` dans `atelier/projet.js` (`false` = retirée par l'opérateur, `null` = le projet n'en a pas), affichage dans `atelier.js`, `recettes/live-modele.js` (`imageSvg`) et les cartes Recipes.
- **Police du texte partagée** : `front/js/pages/atelier/police.js` (`export const POLICE = <JSON strict>;`, format imposé, lu aussi par `serveur_mcp/texte.py`). Parité JS/Python vérifiée par `tests/fixtures/texte-parite.json`, produit par `node front/tests/generer-parite-texte.mjs` à relancer si la police change. Piège : comparer les flottants avec tolérance (sinus et cosinus varient d'une machine à l'autre : la CI Linux a échoué sur un `deepEqual`).
- Tests au 2026-12-11 : 869 Python, 614 front.

## Mises à jour du 2026-12-08 (retours de la démo à l'équipe)
- **Calibration « Needle height »** (`front/js/pages/banc/calibration.js`, `services/plateau.approche_coin`) : `DELETE /api/calibration/zero` (oubli du zéro, XY gardé, `zero_precedent`), `POST /api/calibration/aller-coin` (le robot monte puis va au-dessus d'un coin enregistré), pavé Z seul, `POST /api/calibration/zero`. Détail : `docs/06-webapp-api.md`.
- **Outil Text** (Workshop, touche T) : `front/js/pages/atelier/texte.js` (police à un trait, logique pure), brouillon `outil: "texte"` dans `saisie.js` (`reglerTexte`), un cordon `forme: "libre"` par trait avec `params.texte = {message, lettre}` (nom « Text “H” » dans la liste).
