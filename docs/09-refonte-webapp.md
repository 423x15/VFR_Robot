# 09 — Recommandations pour la refonte de la webapp

← [Index](README.md) · précédent : [08 Leçons](08-lecons-pieges.md) · suite : [10 Points ouverts](10-points-ouverts.md)

> **Statut (2026-11-26)** : la refonte est en cours, suivie dans [`superpowers/REPRISE.md`](superpowers/REPRISE.md). Ce document reste la liste des principes ; ce qui est déjà fait :
> état unique `GET /api/etat` (reco 1, sans machine à états complète) ✅ · front en modules sans build avec store partagé (6) ✅ · calibration, Z, zone dans l'UI (7) ✅ · défaut DI2 surveillé en arrière-plan, ARRÊT toujours visible, verrou pendant une exécution (8) ✅ · tests en simulation (9) ✅ · enchaîner plusieurs éléments et points isolés ✅ (plan 4).
> **Pas encore** : flux temps réel unique et permanent (2 : un seul client SSE, flux par exécution) · objet `Cordon` avec historique (3) · schéma de config + recettes (5 → plan Recettes) · logger (10) · profil de hauteur, import DXF/SVG.

Principe : **garder les pilotes et les règles établies** (`banc-dosage/banc/`, [02](02-janome-protocole.md), [04](04-doseur.md)), refaire les couches du dessus.

## À conserver tel quel
- Pilotes `banc/` et simulateurs (testés, protocole validé), garde-fou « armer ».
- Pipeline de tracé ([05](05-trace-cordon.md)) : ré-échantillonnage → lissage → segmentation lignes/arcs → M7 ; géométrie `point_sur_segment` pour le suivi.
- Principe « **propriétaire unique** » des connexions (robot, port COM) et « **état lu sur la réalité** » (check-list).
- Règles de sécurité : flashs courts, doseur coupé avant R4, arrêt à l'arrivée estimée, relecture du relais, retour 0/0/0.

## À repenser
1. **Machine à états explicite côté serveur** plutôt que des booléens (`_en_cours`, `_exec`, `arme`…) :
   `deconnecte → connecte → arme → initialise → pret → trace_en_cours → pause_arret → retour_origine`. Une seule source de vérité exposée en un endpoint
   (`GET /api/etat`) et en SSE ; l'interface s'y abonne au lieu d'interroger plusieurs routes.
2. **Un flux temps réel unique** (SSE ou WebSocket) pour : état machine, position estimée, progression, erreurs, état du doseur, journal. Aujourd'hui `GET /api/events`
   ne vit que le temps d'un cordon et un seul client est supporté (une file `asyncio.Queue` globale) → file par abonné, flux permanent.
3. **Séparer le « job de cordon » du serveur HTTP** : objet `Cordon` (plan, état, résultats, mesures) créé par `POST /api/cordons`, consultable/annulable par id ;
   garder un historique (durées estimées vs réelles de M7, version de la config, erreurs) → étalonnage et reproductibilité.
4. **Typage des requêtes/réponses** (Pydantic partout, schéma OpenAPI), erreurs homogènes `{code, message, aide}` en français avec la piste de dépannage de [07](07-demarrage-exploitation.md).
5. **Config** : schéma validé (bornes : vitesse 1-100, limites cohérentes, `inverser_*` bool) + écriture atomique ; séparer *réglages machine* (IP, limites, miroirs, canaux) de
   *recettes* (matériau, vitesses, Z, débit) pour pouvoir sauvegarder/charger des recettes sans toucher au banc. `trace_continu_m7` et futurs drapeaux exposés dans l'UI.
6. **Frontend** : conserver l'absence de build si l'équipe le veut, mais structurer en modules par fonction (connexion, check-list, dessin, lancement, réglages) et un store
   d'état partagé alimenté par le flux temps réel. Le canvas (zoom/pan, nœuds de débit, aperçu) est à réutiliser ; l'aperçu devrait **montrer les segments réellement envoyés**
   (lignes/arcs après segmentation) plutôt que la polyligne brute.
7. **Calibrations dans l'UI** : repère (miroirs, essai « L » guidé), Z de dépôt (« Lire Z »), `pre_dosage_s`, `decalage_arret_dosage_s` (avec affichage des durées mesurées M7),
   débit ↔ tension (balance) — [10](10-points-ouverts.md).
8. **Sécurité de bout en bout** : bouton ARRÊT toujours visible (déjà fait), confirmation avant tout mouvement non tracé, lecture DI2 (défaut clignotant) en arrière-plan avec arrêt automatique,
   verrouillage de la configuration pendant un cordon, timeouts partout, journal des actions robot.
9. **Tests** : garder « tout en simulation » ; ajouter des tests de scénario (stop pendant M7, perte de liaison, refus `FFFF`) sur `FauxJanomeEthernet` (injection de latence/erreurs), et des tests de
   non-régression de la segmentation sur des tracés enregistrés (cercle, huit, sinusoïde, rectangle bruités).
10. **Observabilité** : vrai logger (au lieu de `print`), niveau par module, fichier tournant ; trace des trames robot en mode debug (déjà `--debug` en console).

## Fonctions à prévoir (au-delà de l'existant)
- Enchaîner plusieurs cordons / passes, points isolés (dépose), recettes nommées.
- Vitesse variable le long du tracé (M7 accepte une vitesse par segment) ; débit asservi à la vitesse.
- Anticipation de la latence du débit ; modulation asservie à la vitesse réelle.
- Gestion de plusieurs Z (profil de hauteur), calibration de hauteur, axe R si confirmé.
- Import de tracés (DXF/SVG/CSV) → même pipeline.
- Synchronisation DB37 (sortie robot → DI3, CH4 → entrée robot) si on veut déléguer des trajectoires au programme du robot.

## Pièges de conception à éviter
- Ne pas supposer que `perime` n'arrive pas : toute lecture robot pendant une action est périmée.
- Ne pas dépendre de la réponse finale du robot pour couper le dosage ([03](03-janome-comportements.md)).
- Ne pas rouvrir une connexion avant d'avoir fermé l'ancienne ; ne pas lancer deux instances du serveur.
- Ne pas exposer `F8`/`T3`/`R2` ou toute commande non validée sans verrou explicite.
