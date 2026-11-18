# TODO — prochaine session avec le robot + le doseur

> État au 2026-11-18 : M2/M3/**M7**, tracé webapp, arrêt + retour 0/0/0 validés. Liste à jour des points ouverts : [`docs/10-points-ouverts.md`](docs/10-points-ouverts.md).

Mis à jour le 2026-11-14. Les résultats détaillés (trames exactes) sont dans `CLAUDE.md`.

Sécurité à chaque étape « armer » : Alexis présent, zone robot dégagée, main
sur l'arrêt d'urgence. On ne contourne jamais ça.

## Avant de commencer
- PC en IP statique `192.168.200.250/24`, robot `192.168.200.180`.
- Pendant : `MODE` → **External Run Mode** (B1 doit afficher mode `02` ; en mode `01` le
  robot refuse R3 avec `r3FFFF`), Start Channel = Ethernet.
- Webapp : `cd webapp && python -m uvicorn main:app --port 8000`, puis
  `POST /robot/connecter {"ip":"192.168.200.180"}`. Le robot n'accepte qu'UNE connexion TCP :
  fermer la console `robot_console.py` avant de lancer la webapp (et inversement).

## Fait et validé sur le robot réel
- R0, R1 (intermittent, vérifié par B1), R3 (programme 12 : 11,3 s), R4 (arrêt en mouvement,
  réponse tardive ~6 s), sortie de pause par R3 (retour au départ), B1, N0.
- **M1, M2, M3** : validés (0,0005 mm/compte ; M2/M3 avec vitesse en 0,1 mm/s). Trame : Righty + X Y Z R MT1 MT2.
- Service robot webapp + routes `/robot/*` testés en réel (lancer programme, arrêt, annuler).

## Reste à faire

### A. Robot — mouvements
1. ~~M2 (ligne) et M3 (arc)~~ ✅ validés le 2026-11-18 (petits mouvements en XY, Z=0). Reste à les
   enchaîner pour un vrai cordon (plusieurs segments, arrêt à chaque point ? continuité ?) :
   M7 (jusqu'à 250 points) est cité par NotebookLM mais jamais vu — à voir si M2/M3 en série suffisent.
2. **Axe R** : R=5° demandé en M1, `N0` renvoie R=0. Voir si l'outil tourne vraiment ;
   sinon R inactif sur ce montage.
3. **R2 (retour home)** : jamais testé. Quelle position exacte ?
4. **R4** : confirmer s'il stoppe net ou finit un segment (réponse reçue ~6 s après l'envoi).
   Conséquence : le doseur doit être coupé tout de suite côté PC, sans attendre le robot.
5. **R1 intermittent** : programme 100 jamais sélectionné par R1. Comprendre pourquoi
   (plage de numéros ? délai ?). La webapp contourne en vérifiant B1.
6. Vitesse des déplacements M1 : pas de champ dans la trame — voir si elle se règle
   au pendant / par un autre moyen avant de faire des cordons.

### B. Webapp — à tester sur le vrai matériel (codée et testée en simulation le 2026-11-18)
- Ouvrir `http://localhost:8000/demarrage.html` et dérouler la check-list avec le vrai robot
  (réseau, ping, connexion, mode, R0, armer, doseur) jusqu'au bandeau vert.
- Tracer un petit chemin réel depuis la page Test (rectangle, cercle) : lignes M2 / arcs M3,
  **vitesse basse (10 mm/s)** d'abord ; vérifier Z de dépôt (« Lire Z » en setup) et les limites plateau.
- Vérifier que le dosage ne démarre qu'à l'arrivée au 1er point, et que « ARRÊT » coupe doseur + robot
  (puis `POST /robot/annuler` / bouton « Ramener au départ »).
- Page démo (dessin main levée) avec le robot connecté ; doseur réel (`POST /doseur/connecter` : ports vus
  COM3 / COM4 sur ce PC — lequel est le RS485 ?).
- `pip install httpx` pour faire passer les 4 tests `test_trajectoire.py` (TestClient).
- Continuité : le robot s'arrête brièvement entre deux segments M2/M3 ; si ça marque trop le cordon,
  voir M7 (jusqu'à 250 points, jamais vu).

### C. Robot — E/S DB37 (synchro robot ↔ doseur)
1. Brochage DB37 réel (manuel « External Control I (I/O-SYS) ») : sorties « prêt/en position »,
   entrées « dosage terminé ».
2. Lire `es 0` / `es 3` pendant un programme pour corréler bits ↔ fonctions.
3. Câbler : sortie robot → `DI3` du Relay ; `CH4` → entrée robot ; vérifier avec `relay_console.py`.

### D. Doseur — calibration
1. Latence réelle entre `doser` et l'écoulement visible.
2. Débit mesuré à la balance pour 1, 2, 4, 6, 8, 10 V → table tension → débit.
3. Essai qualitatif « dosage pendant un déplacement » (vitesse raisonnable d'un cordon).

## À la fin de la session
Mettre à jour `CLAUDE.md` avec ce qui est confirmé ou infirmé (trames exactes, valeurs mesurées).
