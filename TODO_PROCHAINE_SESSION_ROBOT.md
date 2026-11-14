# TODO — prochaine session avec le robot + le doseur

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
- **M1** : XYZ validés (0,0005 mm/compte). Trame : Righty + X Y Z R MT1 MT2.
- Service robot webapp + routes `/robot/*` testés en réel (lancer programme, arrêt, annuler).

## Reste à faire

### A. Robot — mouvements
1. **M2 (ligne) et M3 (arc)** : format de trame inconnu. Demander à NotebookLM la trame
   complète (champs dans l'ordre, place de la vitesse en 0,1 mm/s, exemple chiffré) pour M1, M2,
   M3 — puis tester petit et sûr, un axe à la fois, en gardant les trames brutes. Ne pas deviner.
2. **Axe R** : R=5° demandé en M1, `N0` renvoie R=0. Voir si l'outil tourne vraiment ;
   sinon R inactif sur ce montage.
3. **R2 (retour home)** : jamais testé. Quelle position exacte ?
4. **R4** : confirmer s'il stoppe net ou finit un segment (réponse reçue ~6 s après l'envoi).
   Conséquence : le doseur doit être coupé tout de suite côté PC, sans attendre le robot.
5. **R1 intermittent** : programme 100 jamais sélectionné par R1. Comprendre pourquoi
   (plage de numéros ? délai ?). La webapp contourne en vérifiant B1.
6. Vitesse des déplacements M1 : pas de champ dans la trame — voir si elle se règle
   au pendant / par un autre moyen avant de faire des cordons.

### B. Webapp — à tester sur le vrai matériel
- `executer_chemin` (M1 point par point) sur le vrai robot : jamais lancé en réel.
- Page `index.html` / démo / test / setup : jamais essayées avec le robot connecté.
- Câblage doseur dans la webapp : `POST /doseur/connecter` avec le vrai port COM.
- Un script de lancement `--sim` / `--ip` n'existe pas (connexion via les routes).
- `pip install httpx` pour faire passer les 4 tests `test_trajectoire.py` (TestClient).
- Synchronisation dosage ↔ mouvement du robot (latence, ordre des commandes).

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
