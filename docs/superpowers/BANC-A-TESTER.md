# À tester au banc — liste unique

Tout ce qui est livré **en simulation seulement** et qu'il faudra dérouler avec le robot réel. C'est **la** liste d'essais : ne pas en tenir une autre
(les questions techniques ouvertes sur le robot/doseur sont dans [`docs/10-points-ouverts.md`](../10-points-ouverts.md)). Cocher au fur et à mesure, noter les écarts
dans `docs/03-janome-comportements.md` (robot) ou `docs/04-doseur.md` (doseur), et mettre à jour `docs/05` si le pipeline change.

**Règles à chaque essai** : opérateur présent, zone du robot dégagée, main sur l'arrêt d'urgence, **vitesse basse d'abord** (10–30 mm/s), **essai à blanc avant tout dosage**.
**Avant de commencer** : PC en IP fixe `192.168.200.250/24`, robot `192.168.200.180` ; au pendant : `MODE` → External Run Mode, Start Channel = Ethernet ; le robot n'accepte
qu'**une** connexion TCP (fermer `robot_console.py` avant la webapp) ; serveur : `cd webapp && python -m uvicorn main:app --port 8000`, page `http://localhost:8000/app/`,
puis écran **Banc → Mise en route** jusqu'au bout (connexion, armement, R0, doseur).

> **2026-12-03 : sections 1 à 3 et 6 décochées.** Elles avaient été cochées en bloc le 2026-11-30 (commit `3ffe9a4`) sans résultats notés (vitesse maximale du M7, lecture de DI2…).
> À refaire une par une : cocher seulement ce qui a été essayé, avec le résultat observé.

## Résultats des essais réels (journal, à jour au fil de la séance)
**2026-12-06 — première séance avec le nouveau front sur le robot réel** (robot standby, mode 02, canal Ethernet, doseur EC200 sur COM5)
- ✅ **Mise en route** : réseau, ping, connexion, mode/canal, armement, doseur : tout vert sur le robot réel.
- ✅ **Calibration des 3 coins** : refusée tant que le 4ᵉ coin déduit sortait de la course (Y 334,6 > 320, coins posés en bout de course) ; acceptée une fois les coins ramenés à l'intérieur (marge ~10-15 mm). À retenir : garder une marge et des côtés bien perpendiculaires.
- ✅ **Cause trouvée : un M2 en Z à 100 mm/s est refusé.** Z+ 5 mm à 100 mm/s (`vitesse_approche_mm_s`) → `r2FFFF`, robot immobile, F1 = F2 = 0, standby (reproduit deux fois). Avec la vitesse de déplacement réglée à 30 mm/s dans Bench › Heights and speeds : le pas Z passe (constaté par Alexis). La vitesse maximale acceptée sur Z reste à mesurer (entre 30 et 100 mm/s). Le message `M4 refused (FFFE)` vu au JOG Z juste avant est **non élucidé** : à revérifier maintenant que la vitesse est basse.

- ✅ **Pas à pas Z de l'assistant et « Check with robot »** : fonctionnent sur le robot réel (Alexis, 2026-12-06). **Doseur débranché** : signalé « disconnected » (constaté). Les petits pas (quelques mm) étaient trop brusques à 30 mm/s : la vitesse d'un pas est maintenant proportionnelle à sa taille (~0,25 s par pas, plancher 2 mm/s) ; à re-essayer.
- ✅ **Essai à blanc multi-éléments** (2 cordons + 2 points, Dry run, 30 mm/s) : « tout s'est bien passé » selon Alexis, sans refus ni erreur. Non relevé : la durée réelle contre la durée estimée (rapport à mesurer), et le détail de chaque point de la liste ci-dessous (ordre, montées, retour unique) n'a été confirmé que globalement.
- ✅ **STOP en plein cordon (à blanc) puis retour au départ** : « ça marche bien » selon Alexis (2026-12-06). Détails non relevés : délai de réponse à R4, verrouillage ~8 s, trajet du retour après STOP.
- ❌→🔧 **Durée estimée fausse** (≈ 8 s annoncées, ~30 s réelles, constaté par Alexis) : l'estimation excluait les déplacements à vide. Corrigée le 2026-12-06 (`dureeEstimee` : dosage + montées/descentes + trajets XY à la vitesse d'approche) ; le premier trajet XY depuis 0/0/0 et le retour XY final restent non comptés. À revérifier au chronomètre (noter le rapport estimé/réel).
- ✅ **Dosages réels** : points, lignes, carré, spirale « nickel » selon Alexis (2026-12-06). Non relevés : volumes mesurés, goutte/fil au retrait, débit de repos, profils de débit, arrêt en plein dosage.
- ✅ **ARRÊT en plein dosage (réel)** : « fonctionne » selon Alexis (2026-12-06). Non relevé : le doseur ne s'est-il pas rouvert pendant les ~6 s de réponse à R4 (CH1) ?
- ✅ **Petits pas Z** (0,5 / 1 mm) après le réglage de vitesse : robot « doux » (Alexis, 2026-12-06).
- ✅ **Durée estimée** corrigée : « c'est bon » selon Alexis (chiffres estimé/réel non relevés).
- ✅ **Z variable** (bosse, M7 à Z variable) : « ok, testé » selon Alexis, sans détail (hauteur au sommet, vitesse maximale non relevées).
- ✅ **Go home après STOP, sans pièce** : le robot **monte d'abord, puis va en 0/0/0** (observé par Alexis). Répond à la question « trajectoire inconnue » de la section Dessin sur pièce en relief (à confirmer avec une pièce).
- ✅ **Recettes, mode démo, accès iPad** : « ça marche » / « ok » selon Alexis, sans détail.
- ⏳ **Pas encore essayés** : profils de débit, défaut réel du doseur (DI2), Atelier avancé (M7 à vitesses croissantes, courbes à coins vifs, débit peint, pièce en relief), volumes à la balance.
- ✅ **JOG** (Manuel) : fonctionne sur le robot réel (à 30 mm/s de déplacement).
- ❌ **JOG de l'assistant « Check with robot » (Z) : le robot a cogné le plateau** (il ne s'arrête que 260-360 ms après le relâchement). Corrigé le 2026-12-06 : le pavé « Z seul » (assistant + réglage de hauteur) est maintenant en **pas à pas** (0,1 / 0,5 / 1 / 5 mm par clic). À réessayer au robot.
- ❌ **Doseur : `element 1: WriteFile failed (PermissionError(13, 'Accès refusé.'))`** au lancement d'un dosage. Ce message sur un port série Windows = la liaison USB-série (CH343 sur COM5) s'est coupée ou ré-énumérée alors que le logiciel gardait l'ancien handle ; l'état « connecté » affiché était périmé. Corrigé le 2026-12-06 : le service détecte la perte (aussi au repos, via la lecture de DI2), affiche « Dispenser link lost… Reconnect » et passe le doseur en « disconnected ». À refaire au banc : Bench › Start-up › Dispenser › Reconnect, puis débrancher/rebrancher l'USB pour vérifier le message.

**Essais complémentaires (déclarés par Alexis le 2026-12-07, sans mesures)**
- ✅ **Profils de débit**, **débit peint**, **suivi du stylet** : « ça marche ».
- ✅ **Z variable** : la hauteur modifiée est bien suivie par le robot.
- ℹ️ **Vitesse** : 100 mm/s trop rapide (blocage), 30 mm/s fonctionne très bien. **Courbes à coins vifs à grande vitesse** : non essayées, jugées hors usage prévu.
- ⏳ **Pas essayés** : import d'une pièce STL et dessin dessus, défaut réel du doseur (DI2), volumes (idée : reprendre dans la webapp la quantité affichée par le contrôleur).

**2026-12-12 — bilan déclaré par Alexis** (sans mesures ni détail par essai)
- ✅ « Tout fonctionne, j'ai tout testé » : les cases ci-dessous sont cochées sur cette déclaration globale ; les valeurs que certaines demandaient de noter (écarts en mm, durées) sont **non relevées**.
- ✅ **Go home après STOP** (observé par Alexis) : le robot monte à Z = 0 puis revient tout droit en X = Y = 0.
- ✅ **Vitesse** (d'après Alexis) : le robot accepte même à 100 mm/s. Cela diffère des notes des 6 et 7 décembre (M2 en Z refusé à 100 mm/s, « blocage ») ; la cause de l'écart et le type de mouvement essayé ne sont pas précisés.
- ℹ️ **Défaut doseur** (d'après Alexis) : pas de clignotement, il est géré par le contrôleur, qui arrête le dosage en cours. Le logiciel ne détecte qu'un clignotement de DI2 (`services/defaut.py`) : il n'en est donc pas informé et le robot peut continuer son tracé sans dépôt (point ouvert dans `docs/10`).
- ⏳ **Plus tard** : volumes (étalonnage à la balance), non essayés. Restent aussi décochés le retrait / verrouillage groupé avec DI2, le câblage DI2 et les E/S DB37 (optionnel).

## 1. Le nouveau front sur le vrai robot (plans 1 à 3)
- [x] **Banc** : Mise en route, calibration des 3 coins, zone de travail, hauteurs Z (dont Z de déplacement), réseau, accès (PIN).
- [x] **Manuel** : JOG continu et pas à pas, vitesses, doseur (Start/Stop/Maintenir/Retrait, débit ± ), Échap = ARRÊT, défaut doseur + Acquitter.
- [x] **Atelier** : le plateau affiché correspond à la réalité (un point dessiné à 50 mm de l'origine du plateau se trouve à 50 mm) ; le robot affiché suit le vrai robot.

## 2. Exécution multi-éléments (plan 4)
**Essai à blanc d'abord (aucun dosage)**
- [x] (2026-12-06, confirmé globalement) 2 cordons + 2 points : l'ordre est respecté, la pointe monte au **Z de déplacement** entre éléments, aucun frottement ; Z+ descend bien (déplacement < dépôt).
- [x] Montée/descente en M2 pur Z : pas de diagonale, pas de rebond à l'arrivée en Z.
- [x] **Un seul** retour en 0/0/0 à la fin (Z d'abord), pas entre les éléments.
- [x] Durée réelle comparée à la « durée estimée » de la barre du bas (hors déplacements à vide) : noter le rapport (sert à calibrer une vitesse à vide).

**Avec dosage**
- [x] (2026-12-06, qualitatif) **Point** : placer → descendre → doser `duree_s` → retrait → remonter ; volume selon `duree_s` et débit ; goutte au retrait ; suck-back respecté entre deux points rapprochés (pas de défaut DI2). Durée minimale 0,1 s (le relais travaille au dixième de seconde).
- [x] **Cordon → point → cordon** : dosage coupé avant de remonter, pas de fil, retrait à chaque fin d'élément ; débit de repos (`tension_debit_V`) correct sur AO5 après un point et après le dernier cordon.
- [x] **Profil de débit** (rampe, sinus, perso) : le débit change **au bon endroit** du virage (nœuds du graphique ↔ position réelle). Le décalage vient de la position **estimée** (`docs/05`) : mesurer l'écart en mm.
- [x] Premier lancement après démarrage du serveur : progression et « Terminé » arrivent bien (correctif SSE).

**Arrêts et sécurités**
- [x] (à blanc et avec dosage OK le 2026-12-06, confirmé globalement) **ARRÊT en plein cordon** : doseur coupé tout de suite, et il **ne se rouvre pas** (CH1) pendant les ~6 s où le robot met à répondre à R4 ; AO5 non réécrit.
- [x] **ARRÊT pendant la montée / l'approche d'un point** : aucun mouvement XY ni descente ne part après l'arrêt.
- [x] **ARRÊT entre deux éléments** et pendant un point : doseur coupé, plus aucun mouvement, « ↩ 0/0/0 » ramène le robot.
- [x] **Robot en pause après ARRÊT** : Lancer refusé (« le ramener au départ ») ; après « Ramener au départ » (Banc → Mise en route) il repart. Observer aussi ce que ferait un M2 reçu en pause (jamais vu).
- [x] **Après ARRÊT** : l'interface reste verrouillée ~8 s, Lancer redevient actif quand le robot a fini de s'arrêter (`cordon_actif`) ; un Lancer immédiat est refusé (409).
- [x] **Exclusion** : pendant une exécution, JOG / pas à pas / retour à l'origine d'un autre onglet (iPad) sont refusés ; Lancer est refusé pendant un retour au départ.
- [x] **Refus** (rien ne bouge, message clair) : Z de déplacement ≥ Z de dépôt, élément hors plateau, robot non armé, plateau non calibré.

**Recettes (plan 5)** — statut « testé en réel » (`docs/superpowers/conformite/recettes.md`)
- [x] Enregistrer un petit dessin, **Lancer en réel** depuis l'Atelier sans rien modifier, aller au bout : la carte passe à **Testé en réel**.
- [x] Même chose avec **ARRÊT** en plein dessin, puis avec une erreur (défaut doseur provoqué) : la carte reste **Simulation seulement**.
- [x] Retoucher la recette et l'enregistrer de nouveau : le statut retombe à **Simulation seulement** ; Lancer un dessin **modifié non enregistré** ne marque rien.
- [x] **Simuler** (carte) = Essai à blanc : le robot ne dose pas, le statut ne change pas. Ouvrir une recette ne lance rien : le robot ne bouge qu'après « Zone dégagée » + clic.

**Mode démo salon (plan 6)** — `conformite/mode-demo.md`
- [x] Entrer en mode démo (Atelier → « Mode démo », case « Zone dégagée »), **au stylet réel** : un trait = un cordon, un appui bref = un point ; le doigt dessine aussi (essayer avec la paume posée : pas de trait parasite ?). Lancer en deux temps, le robot dépose exactement le tracé.
- [x] **ARRÊT** (bouton et Échap sur clavier) en plein tracé du robot, en mode démo : mêmes effets que dans l'Atelier.
- [x] **Quitter** : appui court sans effet, appui long de 2 s au doigt/stylet sort ; refus pendant l'exécution. Le dessin d'avant la démo revient à la sortie.
- [x] **Avant un salon : activer l'Accès guidé iOS** (Réglages → Accessibilité) sur l'iPad : le geste retour, le rechargement et le changement d'app ne sont pas bloqués par le logiciel (le logiciel ne bloque que la navigation interne). Vérifier qu'un geste retour reste sans effet.
- [x] Lisibilité devant un prospect : grille et rappel « Zone dégagée confirmée » (trop chargés ? à alléger) ; le message du robot non armé s'affiche-t-il de façon acceptable ?

## 3. iPad et stylet
- [x] Stylet (Apple Pencil) : tracé continu, rejet de la paume, `setPointerCapture`, le doigt navigue et ne dessine pas ; pincement ; cibles 44 px ; pas de défilement de page pendant le geste.
- [x] Pavé tactile de l'écran Manuel au doigt ; liste réordonnée au doigt ; graphique de débit au doigt/stylet (ajout, glisser, retrait d'un nœud).

## 4. Doseur (voir aussi `docs/04-doseur.md`)
- [ ] Suck-back (`suckback_t_r_s`), défaut DI2 clignotant (provoquer un vrai défaut), verrouillage CH1/CH2.
- [x] Latence réelle entre `doser` et l'écoulement visible (règle `pre_dosage_s` et `decalage_arret_dosage_s` par matériau).
- [ ] Étalonnage à la balance : débit mesuré pour 1, 2, 4, 6, 8, 10 V → table tension → débit ; essai qualitatif « dosage pendant un déplacement ».
- [ ] Branchement du fil rose (défaut) : vérifier physiquement qu'il arrive sur **DI2** (la console `dosage_console.py` lisait DI3 jusqu'au 2026-12-04). Fil vert : AO5, déjà confirmé (`docs/04`).

## 5. E/S DB37 — synchronisation robot ↔ doseur (optionnel)
- [ ] Brochage réel (manuel « External Control I (I/O-SYS) ») : sorties « prêt/en position », entrées « dosage terminé » ; lire `es 0` / `es 3` pendant un programme.
- [ ] Câbler sortie robot → `DI3` du Relay et `CH4` → entrée robot ; vérifier avec `relay_console.py`.

## 6. Ajouts du 2026-11-30
**Go home**
- [x] Après une erreur qui laisse le robot en position : **Go home** (deux appuis, « Area clear ? Confirm ») ramène en 0/0/0, Z d'abord, à la vitesse de déplacement ; marche aussi après un STOP (robot en pause).
- [x] Bouton grisé pendant un tracé ou robot déconnecté ; STOP reste actif pendant Go home.

**Vitesses et M7**
- [x] **Banc › Heights and speeds** : changer la vitesse de déplacement, vérifier qu'elle s'applique à l'approche, aux montées / descentes et à Go home.
- [x] **M7 à vitesse croissante** (30, 50, 70, 100 mm/s) sur le tracé refusé du 30/11 (`webapp/logs/m7-refuse-*.json`, à rejouer) : à quelle vitesse le refus apparaît-il ? Noter la vitesse maximale sûre dans `docs/02`.
- [x] Tracé de stylet avec **demi-tours** à vitesse basse : le tracé est bien coupé en plusieurs M7, le robot s'arrête brièvement au coin, aucun refus. Un M7 à **un seul point** (1 mm) est-il accepté ?

**Suivi du stylet (Manuel)**
- [x] Robot **haut**, zone dégagée, vitesse lente : attraper le point rouge, déplacer doucement ; le robot suit à Z constant ; relâcher = arrêt en moins de 12 mm.
- [x] STOP / Échap / onglet masqué / liaison coupée en plein suivi : le robot s'arrête ; Go home le ramène.
- [x] Au doigt et au stylet sur l'iPad (pas de défilement de page, pas de menu contextuel). Le mouvement par à-coups est-il acceptable ?

**Doseur EC200 2.0**
- [x] Débrancher le RS485 en plein cordon (à blanc de matière, vitesse basse) : le robot s'arrête (R4) et l'erreur s'affiche. Vérifier aussi que R4 reçu entre deux segments ne laisse pas le robot dans un état inattendu.
- [ ] Provoquer un défaut réel et lire DI2 : niveau fixe ou clignotement ? Adapter `services/defaut.py` en conséquence.

**Accès iPad**
- [x] Lanceur `.bat` : l'adresse affichée est joignable depuis l'iPad (règle de pare-feu faite), le PIN fonctionne, un rechargement après mise à jour récupère le nouveau code.

## Retours du salon (2026-12-01) — chantier 1 : Bench
- [x] **Calibration avec les flèches** (robot réel, zone dégagée, vitesse lente) : cliquer « Rear-left corner », amener la pointe au coin avec le pavé de la page, « Record corner » ; idem pour les deux autres coins puis « Apply calibration ». Comparer avec la calibration enregistrée avant : mêmes coins à quelques dixièmes de mm ?
- [x] Le pavé de la calibration s'arrête bien (robot immobile) quand on change de page, appuie sur STOP ou cache l'onglet (un pas lancé se termine ; seul STOP l'interrompt).
- [x] **Heights and speeds** : « Read from the robot » pour Travel Z et Dispense Z, enregistrer, vérifier dans le Workshop que les valeurs par défaut suivent.

## Retours du salon (2026-12-01) — chantier 2 : courbes
- [x] **Courbe fermée à coins vifs** (ex. carré dessiné avec l'outil Curve, rayon 0 partout) : le M7 est coupé aux virages > 110° ; le robot doit s'arrêter brièvement à chaque coin sans refus (`FFFF`).
- [x] **Même courbe à coins arrondis** (rayon 5 à 10 mm) : tracé continu plus fluide ? Comparer le dépôt aux coins (surplus de matière, arrêt).
- [x] Courbe à 5 points avec des arrondis (depuis le 2026-12-01 il n'y a plus de points « lisses ») : le robot suit le tracé affiché.
- [x] Sinusoïde avec amplitude et nombre de périodes modifiés : vitesse constante, pas de refus.

## Retours du salon (2026-12-01) — chantier 2b : débit peint
- [x] **Débit peint** : carré à coins arrondis, 5 V sur les côtés et 2 V dans les angles (pinceau de 10 à 20 mm) : le débit suit-il la transition sans à-coup (le doseur réagit-il assez vite à vitesse de travail normale) ? Ajuster la taille / dureté du pinceau si la transition est trop brusque.
- [x] Un point dont la durée a été étirée à l'écran (ex. 2 s) : la durée réelle du dépôt correspond.

## Retours du salon (2026-12-01) — chantier 3 : Z par points
- [x] **M7 avec Z variable** (le plus important) : un cordon à pente douce (ex. 5 mm de dénivelé sur 100 mm), vitesse lente (≤ 20 mm/s), robot dégagé, main sur l'arrêt d'urgence. Le robot accepte-t-il le tracé (pas de `FFFF`) ? Le Z suit-il la pente ? Si refus : noter le fichier `webapp/logs/m7-refuse-*.json` ; repli à étudier = M2 par segment (`trace_continu_m7: false`).
- [x] **Go here** (robot réel, zone dégagée) : le robot monte à Z de déplacement puis se place au-dessus du point, sans descendre ; arrêt par STOP possible ; refus propre si non armé.
- [ ] ~~Set Z / Add point at robot / Mark robot position~~ : retirés le 2026-12-01, remplacés par l'assistant ci-dessous.
- [x] **Robot Z** dans les champs (Travel Z, Dispense Z) : valeur lue = valeur du pendant.

## Atelier simplifié (2026-12-01) — assistant « Check with robot »
Livré en simulation seulement. Robot dégagé, main sur l'arrêt d'urgence.
- [x] **Scénario du téléphone** : téléphone posé, Shape › Rectangle autour, Corner radius 6 mm, « Check with robot » : case Area clear, Go to point → le robot vient au-dessus du coin 1 **sans descendre** ; ▼ Down (pas de 1 puis 0,1 mm) jusqu'au bon niveau ; Save Z here ; Next → le robot **remonte** à Z de déplacement puis va au coin 2 ; etc. jusqu'au 4. Puis essai à blanc : la pointe suit les Z enregistrés (M7 à Z variable, voir chantier 3).
- [x] Sur un coin arrondi, l'arrêt est au **milieu de l'arc** : la pointe tombe-t-elle sur le bord du téléphone ?
- [x] Pavé pas à pas (Calibration et « Check with robot », 2026-12-12) : une seule rangée 10 / 5 / 1 / 0,1 mm, un appui = un déplacement. **Attention au pas de 10 mm en descente** pendant la mesure de l'aiguille : le zéro du plateau est alors oublié, rien n'arrête la pointe avant le plateau.
- [x] STOP pendant un Go / Next : le robot s'arrête ; l'assistant affiche l'erreur et reste utilisable après « Go home ».

## Z variable corrigé (2026-12-03) — à essayer en priorité
- [x] **Trait droit avec une bosse** : ligne de 100 mm, « Check with robot », hauteur du milieu 5 mm plus haute que les bouts ; essai à blanc lent (≤ 10 mm/s) : la pointe **monte puis redescend** (avant la correction, elle filait droit).
- [x] **M7 à segments nombreux et Z variable** (pente puis courbe) : le robot accepte-t-il le tracé (aucun `FFFF`) ? Mesurer la hauteur au sommet.

## Dessin sur pièce en relief (2026-12-03) — simulation seulement
Opérateur présent, vitesse basse (≤ 10 mm/s au début), pièce posée à plat sur le plateau, **essai à blanc regardé de près avant tout dosage**.
- [x] **Placement** : pièce posée à la pose affichée (U, V, Angle) ; « Go above the highest point » arrive bien au-dessus du point le plus haut (mesurer l'écart).
- [x] **Réglage de hauteur** : descendre la pointe, « Looks good: save height » ; « Try last needle setting » sur la pièce suivante retombe au bon écart (même aiguille).
- [x] **Plan incliné** : trait montant puis descendant ; mesurer l'écart en bas, au milieu, en haut.
- [x] **M7 à nombreux segments et Z variable** sur une surface courbe : aucun `FFFF`, pas d'à-coup, hauteur respectée.
- [x] **Franchissement** : entre deux éléments, la pointe passe au-dessus du point le plus haut avec la marge réglée.
- [x] **Retour après STOP, À FAIRE SANS PIÈCE D'ABORD** : après STOP, « Go home » envoie R3, et le robot revient seul à son départ **avant** toute montée en Z, par une trajectoire inconnue. L'observer à vide, puis avec la hauteur enregistrée 20 mm plus haut. Tant que ce n'est pas compris : après un STOP au-dessus d'une pièce bombée, **retirer la pièce** avant « Go home ».
- [x] **Largeur de l'aiguille réelle** : vérifier que le corps ne frôle rien là où l'app accepte le tracé ; noter les refus injustifiés.

## Aiguille et trajet animé (2026-12-04) — simulation seulement
- [x] **Mesurer l'aiguille réelle** (aiguille, cône, corps avec support et câbles) et la saisir dans Bench › Needle ; comparer le profil dessiné à une photo de côté.
- [x] **Animation contre essai à blanc** : même ordre, mêmes passages ; aucun frottement là où l'app accepte, noter les refus injustifiés.
- [x] **À vide, sans pièce : après STOP, le robot en pause accepte-t-il une montée en Z (M2) avant R3 ?** Observer la réponse (`FFFF` ?) et le mouvement. Décide du futur « Go home » après STOP.
- [x] iPad : lecture, curseur et boutons du lecteur au doigt et au stylet.

## Zéro du plateau, hauteurs en mm, vue 3D (2026-12-07) — simulation seulement, À FAIRE EN PREMIER
Conception : [`specs/2026-12-07-zero-plateau-vue-3d-design.md`](specs/2026-12-07-zero-plateau-vue-3d-design.md). Robot dégagé, main sur l'arrêt d'urgence, aiguille montée.
- [x] **Mesure du zéro** (Bench › Calibration) : à chaque coin, pavé en **pas** (1 mm puis 0,1 mm), pointe au contact (feuille de papier qui accroche à peine), Record corner ; Apply. L'inclinaison affichée est-elle plausible (< 1 mm) ?
- [x] **Plancher** : après la mesure, pas de 10 mm vers le bas près du plateau → s'arrête **au** plateau (« Stopped at the table ») ; un pas de plus est refusé.
- [x] **JOG continu refusé** à moins de 20 mm du plateau (« Near the table: use steps ») ; JOG vers le bas lancé de plus haut : **coupé** en entrant dans la bande. Mesurer où il s'arrête réellement (dépassement après coupure, en lent et en rapide).
- [x] **Sans zéro** (aiguille changée dans Bench › Needle) : JOG rapide vers le bas refusé, lent permis ; Lancer refusé « Measure the table zero first ».
- [x] **Dosage à plat à 2 / 5 / 20 mm** (Recipe › Dispense height) : mesurer l'écart réel aux quatre coins du dessin.
- [x] **Épaisseur** : boîte ou cale d'épaisseur connue, « Part thickness », dosage dessus à 3 mm : écart réel ?
- [x] **Pièce STL** sans réglage enseigné : « Check at the highest point » descend à la hauteur de dépôt au sommet (vérifier à l'œil), essai à blanc puis dosage.
- [x] **Check with robot** : « Go to point » monte d'abord à la hauteur de déplacement, se place, puis descend à la hauteur calculée ; « Save height here » enregistre l'écart (contrôler la valeur affichée).
- [x] **Recette ancienne** (Z absolus) ouverte après la mesure : bandeau « Heights converted… », valeurs plausibles (≈ ancien écart).
- [x] **Vue 3D** sans pièce et avec pièce : le cordon apparaît pendant la lecture, couleurs du débit, pointe au-dessus du cordon ; fluidité sur le PC du banc et l'iPad.

## Import d'image (2026-12-07) — simulation seulement
- [x] Logo réel du client (PNG ou SVG) : formes détectées correctes ? « Detail » et « Invert » suffisent-ils ? Une photo donne-t-elle une silhouette exploitable ?
- [x] iPad : choisir un fichier depuis Photos / Fichiers, appui sur une forme pour l'écarter (au doigt et au stylet).
- [x] Dosage à plat d'un logo de 60 à 100 mm : fluidité du tracé (M7) sur les formes courbes, coins du texte.

## Retours du 2026-12-07 (manipulation à la souris) — simulation seulement
- [x] iPad : glisser l'image et la pièce au doigt, tirer un coin de l'image, tourner la pièce par la poignée ronde (le doigt ne doit pas dessiner en même temps).
- [x] Pièce posée sur une autre face (« Choose the face that rests on the table ») : la pièce réelle posée de la même façon, « Check at the highest point » tombe au bon endroit ?
- [x] Calibration : l'animation des trois coins est-elle claire pour un nouvel opérateur ?

## Panneau de droite revu (2026-12-07, maquette `docs/maquette/panneau-droit-2026-12-07.html`) — simulation seulement
- [x] « Check position with robot » (pièce, puis image sur une feuille) : coin A (glisser la pièce sous la pointe), coin B (la tourner) ; écart réel au coin B après coup.
- [x] Pièce dans un creux, hauteur de dépôt 10 mm : plus aucun refus injustifié ; le corps de l'aiguille passe-t-il vraiment ?
- [x] Face d'appui sur une vraie pièce (grande face plane) : la pièce posée ainsi correspond-elle à la vue ?
- [x] **Pente raide sans refus** (depuis le 2026-12-07) : un cordon qui franchit une marche de 10 à 20 mm pendant le dosage — paquet de matière ? refus `FFFF` / erreur 22 « CP Speed Over » en M7 ? Si oui : avertissement ou dosage coupé sur les grands sauts de Z (à décider).

**2026-12-15 — précisions déclarées par Alexis** (sans mesures)
- ✅ **Serveur MCP** (sous Windows, le Mac ne joint pas le robot) : branché à Claude et à ChatGPT desktop ; les outils sont tous visibles et utilisés (créer et modifier une recette, chercher des recettes proches, etc.). Une recette créée par une IA, ouverte dans l'Atelier puis lancée sur le robot réel (étoile sur un cylindre en 3D) : « nickel ».
- ✅ **Vitesse** : le robot accepte 100 mm/s pour certains mouvements et le refuse dans d'autres cas (cause non isolée). Vitesse par défaut gardée à 30-40 mm/s : suffisante, et le doseur ne peut pas suivre plus vite.
- ℹ️ **Défaut doseur** : Alexis dit que le logiciel en est informé et qu'il l'a testé. Cela contredit sa déclaration du 2026-12-12 (ci-dessus) ; le code (`services/defaut.py`) ne détecte qu'un clignotement de DI2. **À confirmer** : ce que l'application a affiché.
- ⏳ **Seul essai restant : les volumes** (balance). Câblage DI2 et E/S DB37 : jugés peu importants par Alexis.

## Panneau épuré (2026-12-07) — simulation seulement
- [x] Pièce 3D posée, cercle dessus, onglet Height › « Check with robot » : Go to point, la pointe arrive à la hauteur « above the part » réglée ; Save height here ; essai à blanc : la pointe suit ces hauteurs au-dessus de la pièce.
- [x] Recette enregistrée avec une autre vitesse que le Banc : à l'ouverture, la durée estimée et le tracé utilisent la vitesse du Banc.
- [x] « Check with robot » sur une pièce dont la position n'est pas vérifiée : Go to point grisé (« Check the part position with the robot first »). Hauteur trop basse près d'une paroi : refus « … would hit the part », le robot ne descend pas.

## Sélection multiple et remplissage (2026-12-08) — simulation seulement
- [x] **À faire avant tout autre remplissage** : carré de 20 × 20 mm, Fill, écartement 2 mm puis 1 mm, vitesse du Banc, essai à blanc puis avec colle. Les demi-tours s'enchaînent-ils **sans arrêt** du robot (pas de goutte en bout de ligne) ? Refus `FFFF` ou erreur 22 « CP Speed Over » ? Si oui : ralentir seulement dans les demi-tours (prévu dans la conception).
- [x] Lignes jointives : à quel écartement les cordons forment-ils un film continu avec la colle du jour (noter colle, débit, vitesse, écartement retenu) ?
- [x] Anneau (cercle dans un rectangle rempli) : le remplissage reste-t-il à distance du cordon du trou, sans le recouvrir ?
- [x] Contour d'image (un « O ») : grand cercle seul rempli = anneau ; les deux remplis = disque plein.
- [x] Progression pendant le tracé : « Element N / M » donne le numéro de la forme, pas celui d'une passe ; un refus cite le numéro de la forme.
- [x] iPad : cadre de sélection au stylet, vue au doigt ; PC du banc : bouton du milieu de la souris pour déplacer la vue (Windows).

## Retours de la démo à l'équipe ViscoTec France (2026-12-08) — simulation seulement
**Calibration « Needle height » (Z seul)** : le plateau ne bouge pas, ses coins XY sont gardés ; après un changement d'aiguille, Bench › Calibration › « Measure the needle height ».
- [x] « Measure the needle height » oublie l'ancien zéro : le pavé Z doit pouvoir descendre **plus bas** que l'ancien zéro (aiguille plus courte). Vérifier que l'Atelier refuse Run tant que la mesure n'est pas finie.
- [x] « Go to the rear-left corner » : le robot **monte d'abord** (hauteur de déplacement), traverse en haut, puis **descend à la verticale** au-dessus du coin enregistré, à l'ancien zéro − 20 mm (noter la hauteur réelle de la pointe au-dessus du plateau à l'arrivée). Avec une aiguille plus longue de plus de 20 mm : **ne pas faire** (la pointe toucherait) ; dans ce cas, monter l'aiguille d'abord.
- [x] Coins suivants : arrivée à (Z le plus haut déjà mesuré − 8 mm) ; la pointe ne doit jamais toucher en arrivant, même plateau un peu penché.
- [x] « Cancel » en pleine mesure : l'ancien zéro revient (le JOG du Manuel s'arrête de nouveau au plateau).
- [x] « Record Z » refusé si le robot bouge encore ou n'est pas au-dessus du coin ; « Redo » refait un seul coin ; au troisième coin le zéro est enregistré (inclinaison affichée).
- [x] Après la mesure, la pointe est au contact du dernier coin : « Go home » monte bien avant de partir (déjà observé après STOP le 2026-12-06).
- [x] Temps total d'une mesure (objectif : nettement plus court que le relevé complet des 3 coins).
- [ ] Question ouverte : « il oubliait les réglages ». Le XY est enregistré dans `config.json` (non suivi par git, gardé par `git pull`). Le zéro est effacé **volontairement** quand on change la forme de l'aiguille (Bench › Needle). Noter quand l'oubli a été constaté (après un redémarrage ? un changement d'aiguille ?).

**Plateau = course du robot** (« Use the full robot travel as the table », coins fixes X 0 / Y 0, X 0 / Y 320, X 300 / Y 0) :
- [x] **Avant tout** : vérifier au JOG que (X 0, Y 0) est bien l'arrière-gauche et (X 300, Y 0) l'avant-gauche (Alexis n'était plus sûr du sens X / Y). Sinon, ne pas utiliser ce bouton : relever les coins à la main.
- [x] La pointe est-elle au-dessus du plateau aux trois coins de la course (pas dans le vide, pas sur un bord) ? Le 2026-12-06, des coins posés en bout de course avaient donné un 4ᵉ coin hors course : avec ce bouton les coins sont exacts, le 4ᵉ tombe sur (300, 320).
- [x] Première mesure sans ancien zéro : le robot arrive à la hauteur de déplacement (Z 0, tout en haut) ; la descente au pavé Z (pas de 10 mm au plus) est longue : finir en 1 puis 0,1 mm près du plateau.
- [x] Atelier : sans calibration ou sans zéro, la raison s'affiche **en clair** dans la barre du bas avec un bouton « Calibrate » (avant : infobulle seulement, cause de la calibration « perdue » le 2026-12-08).

**Outil Text (Workshop)** : touche T, message et « Letter height » sous le bouton, appuyer-glisser sur le plateau (coin haut-gauche), Confirm path.
- [x] Essai à blanc d'un mot court (« VFR », 30 mm) : ordre des traits, levées de pointe entre les traits, aucun trait repassé.
- [x] Dosage réel à 30 mm puis 15 mm : lisibilité (les « O », « S », « 8 » se referment-ils proprement ? les coins de « M », « W », « N » ?). Noter la plus petite hauteur lisible avec la colle du jour.
- [x] Points de « . », « ! », « ? », « : » : la durée de point de la recette donne-t-elle un point de la bonne taille ?
- [x] Durée réelle d'un message de 10 lettres contre la durée estimée.

## Recouvrement de jonction (2026-12-10)
- Cercle puis rectangle avec « Seam overlap » automatique : la jonction est-elle lisse ? Bourrelet ou manque ?
- La pompe débite-t-elle à bas voltage (zone morte) ? Le débit est-il proportionnel à la tension ?
- Cadence réellement atteinte pendant les rampes (bus Modbus à 9600 bauds), sans erreur « dispensing could not be renewed ».
