# 06 — Webapp : API, événements, configuration, pages

← [Index](README.md) · précédent : [05 Tracé d'un cordon](05-trace-cordon.md) · suite : [07 Démarrage](07-demarrage-exploitation.md)

Lancer : `cd webapp && python -m uvicorn main:app --port 8000` (sans `--reload` : le serveur détient la connexion TCP du robot et le port COM).
Les routes sont montées dans `main.py` : `/doseur/*`, `/robot/*`, `/api/*`, puis les fichiers statiques à la racine.

## Routes robot (`/robot/*`, `api/robot.py`)
Erreurs : 403 robot non armé · 409 action en cours / mauvais état · 503 non connecté · 400 paramètre/connexion invalide.

| Route | Effet |
|---|---|
| `POST /robot/connecter {ip?, sim?}` | ouvre la liaison (IP par défaut = `robot_ip` de la config) ; **ferme d'abord l'ancienne connexion** (le robot n'en accepte qu'une) ; branche le service dans `/api/*` |
| `GET /robot/etat` | `{connecte, arme, statut, position, execution}` ; valeurs `perime:true` pendant une action |
| `POST /robot/armer` · `/desarmer` | autorise / interdit les mouvements |
| `POST /robot/initialiser` | R0 (le robot bouge), non bloquant |
| `POST /robot/programme/lancer {numero}` | R1 vérifié par B1 puis R3, non bloquant (exige standby) |
| `POST /robot/annuler` | sort de la pause : R3, le robot retourne à son point de départ (il bouge) |
| `POST /robot/retour-origine` | **retour en 0/0/0** (sort de la pause si besoin, puis M2 lent Z puis XY) ✅ |
| `POST /robot/arret` | R4 (toujours permis) |
| `GET /robot/preparation?ip=&` | check-list de démarrage : état réel de chaque étape + `pret` ([07](07-demarrage-exploitation.md)) |
| `POST /robot/ping?ip=` | ping système (IP validée) |
| `/robot/home`, `/aller`, `/chemin` | **501** (non utilisés : les tracés passent par `/api/execution`) |

## Routes doseur (`/doseur/*`, `api/doseur.py`)
`GET /ports` (ports série) · `POST /connecter {port?, sim}` (ferme l'ancien doseur d'abord ; tout mis à zéro) · `GET /etat` (500 si non connecté) ·
`POST /debit {tension_v 0-10}` · `POST /doser {duree_s, debit_v?}` · `POST /retraire` · `POST /cycle {duree_dosage_s, duree_retrait_s, debit_v?}` · `POST /arret`.
Pendant une exécution, `connecter`, `debit`, `doser`, `retraire` et `cycle` répondent **409** (comme `POST /robot/connecter`) ; les arrêts restent permis. Vérification et action se font sous un même verrou ; un tracé est refusé pendant un dosage manuel, et un STOP reçu pendant la préparation l'annule. Durées bornées à 30 s.

## Routes tracé (`/api/*`, `api/trajectoire.py`)
| Route | Effet |
|---|---|
| `POST /api/execution` | seul lancement d'un tracé (liste d'éléments, voir plus bas) |
| `GET /api/events` | **SSE** : flux d'événements du cordon (ci-dessous) ; se ferme sur `fin`/`erreur` |
| `POST /api/stop` | arrêt d'urgence logiciel : doseur coupé, R4 en thread |
| `POST /api/armer` · `/api/desarmer` | idem `/robot/armer` · `/robot/desarmer` |
| `GET /api/robot/position` · `GET /api/statut` | position robot · `{en_cours, robot}` |

### Événements SSE
```
{"type":"pos","x":..,"y":..}      position estimée du robot (coordonnées CANVAS), ~10 Hz pendant un tronçon
{"type":"fin"}                    cordon terminé (retrait fait, retour 0/0/0 fait)
{"type":"erreur","msg":"…"}       arrêt, erreur robot/doseur, ou retour 0/0/0 impossible
```
(L'ancien événement `point` avec index a été supprimé.)

## Configuration (`/api/config`, `webapp/config.json`)
`GET /api/config` · `PUT /api/config` (fusion partielle ; `limites` et `materiau` fusionnés champ par champ).

| Clé | Défaut | Rôle |
|---|---|---|
| `robot_ip` | 192.168.200.180 | IP du robot |
| `z_depot_mm` | 5.0 | altitude de dépôt (Bench › Heights and speeds, « Read from the robot ») |
| `vitesse_avance_mm_s` | 50 | vitesse de tracé par défaut (1-100), Bench › Heights and speeds |
| `vitesse_approche_mm_s` | 30 | approche du 1ᵉʳ point et retour 0/0/0 |
| `pre_dosage_s` | 0.2 | avance du dosage sur le départ du robot |
| `decalage_arret_dosage_s` | 0.0 | décale la coupure du dosage (négatif = plus tôt) |
| `inverser_x`, `inverser_y` | false, **true** | miroir canvas → robot, **ignoré** si le plateau est calibré ; pas de réglage dans l'interface |
| `simplification_tolerance_mm` | 0.8 | tolérance de segmentation lignes/arcs |
| `trace_continu_m7` | true | M7 ; `false` = un M2/M3 par segment (clé lue sans passer par `PUT /api/config`, à éditer à la main) |
| `limites.{x,y}_{min,max}` | 0-400 | plateau |
| `materiau.*` | | nom, viscosité, densité, `tension_debit_V`, `duree_retrait_s`, `pause_avant_retrait_s` |

## Pages
Les anciennes pages `static/` ont été retirées le 2026-12-02 : l'interface est le front `webapp/front/` (voir « Nouveau front » plus bas).
Aucun framework, aucun build ; `localStorage` seulement pour des conforts (jamais pour un état de sécurité).

## Tests
`cd webapp && python -m pytest -q` (`httpx` requis pour `TestClient`) ; `cd banc-dosage && python -m pytest -q`. Tout en simulation.


## Ajouts de la branche `feature/config-jog-calibration` (2026-11-25)
> Les pages HTML citées dans ce tableau ont été retirées avec `static/` ; il reste utile pour les routes.

| Page / route | Rôle |
|---|---|
| `configuration.html` | câblage, réseau, tests de connexion ; `POST /api/diagnostic/robot` et `/doseur` (lectures, AO5 → 0 V) |
| `manuel.html` + `touches.js` + `editeur-touches.js` | pilotage manuel au clavier/souris ; **WebSocket `/ws/manuel`** (messages `jog`, `pas`, `doseur`, `doseur_stop`, `retrait`, `battement`, `stop`) ; chien de garde 250 ms ; touches dans `config.json` (`touches`), `GET /api/touches/defaut` |
| `calibration.html` | relevé de Z et de 3 coins ; `GET/POST/DELETE /api/calibration` (config `calibration`, `limites_robot`) ; si calibré : canvas aux dimensions du plateau, tracé hors plateau/course **refusé**, miroirs ignorés |


## Nouveau front (`webapp/front/`, servi sous `/app/`) — 2026-11-25
| Élément | Rôle |
|---|---|
| `GET /api/etat` | état global en lecture seule, **toujours 200** : `{robot:{connecte, arme, position:{x_mm,y_mm,z_mm}\|null, execution}, doseur:{connecte, defaut, debit_v}, cordon_en_cours, pin_actif}` (consommé par la barre du haut, sondage 1 s) |
| `z_deplacement_mm` (config) | hauteur de déplacement entre deux éléments ; `PUT /api/config` refuse (422) `z_deplacement_mm >= z_depot_mm` (Z+ descend) et `x_min >= x_max` / `y_min >= y_max` |
| `/app/` | coquille ; seul `/app/public/` (login, CSS, polices, `theme.js`) est accessible sans session PIN ; un module importé par une page publique doit être public (test `test_les_modules_du_login_sont_tous_publics`) |
| Écrans | `#/banc/{miseenroute,calibration,hauteurs,reseau,acces}`, `#/atelier`, `#/manuel`, `#/recettes` |
Tests JS : `cd webapp && node --test "front/tests/*.test.mjs"` (Node ≥ 22, développement seulement).


## Recettes (`/api/recettes`, plan 5 — 2026-11-27, simulation seulement)
Un fichier JSON par recette dans `webapp/data/recettes/<id>.json` (`services/recettes.py`, écriture atomique). Corps : `{nom (≤ 80), materiau, reglages{vitesse_mm_s, z_depot_mm, z_deplacement_mm, debit_v, duree_point_s}, elements[] (modèle de l'Atelier, repère plateau)}` ; la recette complète ajoute `id` (slug généré par le serveur), `cree`, `modifie`, `version`, `teste_reel`, `teste_version`.
- **Image de fond** (posée par le serveur MCP, `webapp/data/images/<id>.png`, non versionné) : champ facultatif `image_fond: {id (16 hexa), u, v (centre, mm), largeur_mm}` dans la recette et dans ses résumés. Un `PUT` sans ce champ le garde ; `image_fond: null` le retire. `GET /api/images/{id}` sert le PNG (derrière le PIN ; 404 si l'identifiant n'est pas 16 hexa ou si le fichier manque). L'Atelier, la vue Live et les cartes Recipes l'affichent ; l'Atelier l'envoie à l'enregistrement.
- `GET /api/recettes` (résumés : `nb_elements`, `duree_s`, `statut` `teste_reel`/`simulation`, `categorie` `cordons`/`potting`, `elements` pour la vignette) · `POST` (201) · `GET|PUT|DELETE /api/recettes/{id}` · `GET /api/recettes/{id}/export` (téléchargement) · `PATCH /api/recettes/{id}/meta` (2026-12-11 ; corps `{dossier?, videos?}` : **ni nouvelle version, ni perte du statut « testé », date du fichier conservée** ; `dossier` = rangement de la page Recettes, 40 caractères au plus, vide ou `null` = retiré ; 422 si aucun des deux champs) · `GET /api/recettes/derniere` (dernière recette écrite, `null` s'il n'y en a pas ; sondée chaque seconde par la vue Live, hors journal d'accès). 404 id inconnu ou hostile, 422 recette invalide (message en anglais). Fichier corrompu : ignoré dans la liste.
- **Statut « testé en réel » automatique** : `POST /api/execution` accepte `recette_id` (optionnel). À la fin réussie d'un Lancer **réel** (ni essai à blanc, ni robot simulé, ni ARRÊT, ni erreur) le serveur pose `teste_reel` si la `version` n'a pas changé depuis le lancement ; tout `PUT` incrémente `version` et efface le statut. L'Atelier n'envoie `recette_id` que si le dessin n'est pas modifié depuis son enregistrement.

## Exécution multi-éléments (`POST /api/execution`, plan 4 — 2026-11-26, simulation seulement)
Liste d'éléments de l'Atelier (repère du **plateau**, mm). Corps : `{elements, z_deplacement_mm, sans_dosage}`.
- Cordon : `{type:"cordon", points:[[u,v]…], tensions:[V…] (une par point), vitesse_mm_s, z_depot_mm}` ; point : `{type:"point", x, y, duree_s (0,05–60), debit_v (0–10), z_depot_mm}`.
- Tout est vérifié **avant** le premier mouvement (`services/trajectoire.py::valider_projet`) : plateau **calibré** obligatoire, `z_deplacement_mm < z_depot_mm` (Z+ descend) et dans la course Z, chaque élément dans le plateau et la course (message « élément k : … points n° … »), tensions 0–10 V, vitesse ≤ 100 mm/s. 422 avec le message ; 403 robot non armé ; 409 exécution déjà en cours ; 503 robot ou doseur absent (même en essai à blanc : l'arrêt du dosage passe par le doseur).
- Réponse `{ok:true}` ; exécution en fond. Événements SSE `/api/events` : `element {index, total, kind}` au début de chaque élément, `pos`, `fin`, `erreur`. `POST /api/stop` inchangé (doseur coupé, R4). `GET /api/etat` : `cordon_en_cours` vrai pendant l'exécution (la page rechargée la retrouve).
- Les événements émis avant toute connexion SSE sont conservés dans la file (avant : perdus au premier lancement).
- **Remplissage (2026-12-08)** : une forme remplie part en plusieurs cordons (contour puis passes). Champs facultatifs : `chemin_exact: true` sur un cordon (passe de remplissage : ni ré-échantillonnée ni lissée, découpage fin à 0,1 mm, comme un chemin sur pièce) ; `numero` (≥ 1) sur tout élément : numéro de la forme dans la liste de l'Atelier, repris par les messages « element N: … » (sinon le rang dans la requête). Les événements SSE `element` gardent l'index du cordon envoyé ; l'Atelier le traduit en numéro de forme.

## Mises à jour du 2026-11-30
- **Racine** : `GET /` redirige vers `/app/` (vers `/app/public/login.html` sans session).
- **`GET /api/etat`** : `doseur.port` (port série réellement utilisé, `null` en simulation) ; n'apparaît plus dans le journal d'accès d'uvicorn (filtre dans `main.py`).
- **`GET /doseur/ports`** : masque les ports internes (VID Intel `0x8087`, Bluetooth `BTHENUM`) sauf celui du doseur connecté ; `?tous=true` les liste tous.
- **`GET /robot/preparation`** : l'étape doseur indique le port (« connected on COM5 »).
- **`PUT /api/config`** : `vitesse_avance_mm_s` et `vitesse_approche_mm_s` refusées (422) hors de 1 à 100 mm/s, sans rien écrire.
- **`POST /api/diagnostic/doseur`** : nouvel état `non_teste` (relais muet : entrées et DI2 non testées) ; l'aide de liaison RS485 remplace l'aide « fluide » quand le bus ne répond pas.
- **WebSocket `/ws/manuel`** : messages `suivi {x, y}` (cible en mm, repère robot, renvoyée toutes les 100 ms) et `suivi_stop` ; l'état sortant contient `suivi` (booléen). Voir [05](05-trace-cordon.md).
- **Erreurs du robot** : un refus `FFFF` contient l'état (`B1`) et les codes `F1` / `F2` ; un M7 refusé ajoute le contexte du tronçon et écrit `webapp/logs/m7-refuse-AAAAMMJJ-HHMMSS.json`.
- **Langue** : tous les messages (`detail` HTTP, erreurs SSE / WebSocket, diagnostics, étapes de démarrage) sont en **anglais**. Les identifiants de protocole restent inchangés (`etat`, `erreur`, `cordon`…).
- **`VFR_PIN`** accepte `none` en plus de `aucun` pour désactiver le code ; la console affiche « Webapp access PIN code: … ».
- **`config.json`** n'est plus suivi par git : défauts dans `services/config.py`, fichier créé au premier enregistrement.


## Ajouts du 2026-12-01 (Z par point)
- `POST /api/execution` : un élément `cordon` peut porter `z_mm: list[float]` (un Z par point). Voir `05-trace-cordon.md`.
- `POST /api/aller-a` : corps `{ "u": float, "v": float, "z_deplacement_mm": float | null }` (repère du plateau) → `{ "ok": true }` ; le robot se place au-dessus du point à Z de déplacement (action de fond).

## Pièces STL (`/api/piece`, 2026-12-03, simulation seulement)
- `POST /api/piece?nom=<fichier>` : corps brut = le STL (mm, ≤ 10 Mo, ≤ 200 000 triangles) → `{id, nom, dimensions, sommets, triangles, faces}` (faces horizontales vers le haut : `{id, z, profondeur_mm, aire_mm2, nature: ring|solid|other, largeur_mm, triangles, boucles}`). Fichier gardé dans `webapp/data/pieces/` (hors git).
- `POST /api/piece/{id}/trajectoire` : `{face, operation: "centerline"|"outline", retrait_mm}` → `{chemin_local, empreinte, longueur_mm, largeur_mm, hauteur_piece_mm, profondeur_face_mm}`. Repère local : centre de la pièce vue de dessus, `u` à droite, `v` vers l'avant.
- 422 fichier ou face refusés · 404 pièce absente · 413 trop gros · **409 pendant une exécution** (le calcul ne doit pas gêner un tracé).
- `GET /api/piece/{id}/relief?pas=1` : grille de hauteurs (repère local de la pièce), `hauteur_max`, `empreinte_locale`, `point_haut_local`.
- `POST /api/piece/{id}/apercu` : `{pose, chemins}` → hauteurs et refus le long des tracés.
- `POST /api/execution` avec `piece = {id, nom, pose, z0, marge}` : **le serveur calcule tous les Z** (`Z = z0 + H_max − H`, déplacement `z0 − marge`) et ignore ceux du client ; 422 sans `z0`, pente ou collision ; 404 fichier absent ; **409 dosage sans essai à blanc réussi** du même dessin, de la même pose et du même `z0`.
- Config `z_plateau_aiguille` : `z0 + H_max` du dernier réglage de hauteur.

## Aiguille (2026-12-04)
- `GET /api/aiguille` → `{aiguille: {diametre_mm, longueur_mm, cone_bas_mm, cone_haut_mm, cone_longueur_mm, corps_mm}, enregistree, empreinte}` ; défauts fictifs tant que rien n'est enregistré.
- `PUT /api/config {aiguille}` : les six cotes (diamètres 0,1 à 150 mm, longueurs 0 à 150 mm, haut du cône ≥ bas), 422 sinon. Une forme différente efface `z_plateau_aiguille` et l'essai à blanc.
- `POST /api/piece/{id}/apercu` : champ optionnel `trajet: {marge, elements}` → réponse `trajet` (tronçons avec points `[u, v, h]`, `raisons`, `duree_s`) ; les refus portent `h`.
- `POST /api/execution` avec `piece` : `piece.aiguille` = empreinte ; 422 « Set your needle first (Bench › Needle). » ou « The needle changed since the part height was set: set the height again. ».

## Zéro du plateau et hauteurs en mm (2026-12-07, simulation seulement)
- `POST /api/calibration` : chaque coin `[x, y]` ou `[x, y, z]` (pointe au contact du plateau) ; avec les trois Z, `calibration.plan_z = {z0, gu, gv}` (Z du plateau en (u, v) = z0 + gu·u + gv·v). `GET /api/calibration` ajoute `inclinaison_mm`. `POST /api/calibration/zero {"z": {coin: z}}` remesure les Z seuls. Une autre aiguille efface le plan (le XY reste). Refus (400) si les trois Z s’écartent de plus de 5 mm (`ECART_COINS_MAX_MM`) : un coin a été pris sans que la pointe touche, le message le nomme.
- **Plateau = course du robot** (2026-12-08) : `POST /api/calibration/course` pose les trois coins XY aux bouts de la course (`limites_robot` ; arrière-gauche X min Y min, arrière-droit X min Y max, avant-gauche X max Y min ; rien ne bouge), sans zéro ; les Z de l'ancienne calibration passent dans `zero_precedent`. Bouton « Use the full robot travel as the table ». 409 pendant un cordon.
- **Mesure du zéro seul** (nouvelle aiguille, plateau inchangé, depuis le 2026-12-08) : `DELETE /api/calibration/zero` oublie le zéro (le XY reste ; les anciens Z sont gardés dans `calibration.zero_precedent`), sinon l'ancien zéro, qui sert de plancher, empêcherait une aiguille plus courte de descendre. `POST /api/calibration/aller-coin {"coin": "arriere_gauche", "z_reference_mm": 55.2}` amène la pointe au-dessus d'un coin enregistré (`ServiceRobot.aller_par_le_haut` : montée à `z_deplacement_mm`, trajet XY à cette hauteur, puis descente verticale, à `vitesse_approche_mm_s` ; jamais de trajet latéral bas) ; Z d'approche (`plateau.approche_coin`) = `z_reference_mm` − 16 mm (Z le plus haut déjà mesuré), sinon ancien Z du coin − 20 mm, sinon `z_deplacement_mm`, jamais sous un zéro encore en vigueur, borné à la course. Renvoie `{x_mm, y_mm, z_mm}` ; 503 sans robot, 403 non armé, 409 occupé ou cordon en cours, 422 sans calibration ou coin inconnu. Les trois Z mesurés partent ensuite par `POST /api/calibration/zero`. Mesure abandonnée (Cancel, page quittée) : `POST /api/calibration/zero/restaurer` remet l'ancien zéro (`zero_precedent`), pour que le plancher protège de nouveau le plateau en Manuel (422 s'il n'y en a pas).
- **Plancher** (`services/plateau.py`) : avec le plan, aucun pas, suivi, aller-à ni Lancer ne descend sous le plateau ; JOG continu vers le bas refusé puis coupé à moins de `BANDE_JOG_MM` = 20 mm (`services/manuel.py`) ; sans plan, JOG rapide vers le bas refusé.
- `POST /api/execution` en **mode hauteurs** : `hauteur_deplacement_mm`, `epaisseur_mm`, et par élément `hauteur_mm` (+ `hauteurs_mm` par point) ; le serveur calcule `Z = Z0(u,v) − (surface + hauteur)` (`services/hauteurs.py`, `trajectoire_relief.preparer_hauteurs` avec une pièce). L'ancien mode à Z absolus (`z_deplacement_mm`, `z_depot_mm`) reste accepté.
- `POST /api/aller-a` : `hauteur_mm` (au-dessus de la surface) ou `hauteur_deplacement_mm` (Z de déplacement du Lancer), avec `epaisseur_mm` ou `piece` ; sur une pièce, `hauteur_mm` passe le même contrôle de collision (aiguille, cône, corps) qu'au Lancer, 422 sinon (rien ne bouge). `POST /api/hauteur-pointe {epaisseur_mm | piece}` : écart actuel de la pointe à la surface.
- `POST /api/apercu {elements, epaisseur_mm, hauteur_deplacement_mm}` : trajet animé d'un projet sans pièce (vue 3D). Dans les trajets, la pointe est à `surface + hauteur_mm`.
- Config : `hauteur_depot_mm` (5) et `hauteur_deplacement_mm` (20) remplacent `z_depot_mm` / `z_deplacement_mm` comme défauts de l'Atelier. Recettes : `hauteur_mm`, `hauteur_deplacement_mm`, `epaisseur_mm` (les anciennes à Z absolus restent lisibles et sont converties par l'Atelier une fois le zéro mesuré).
