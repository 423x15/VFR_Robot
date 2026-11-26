# 01 — Architecture

← [Index](README.md) · suite : [02 Protocole Janome](02-janome-protocole.md)

## Dossiers

```
VFR_Robot/
├── CLAUDE.md                  contexte projet + historique détaillé des essais robot
├── docs/                      cette documentation (index : docs/README.md) ; docs/superpowers/ = refonte du front (spec, reprise, liste des essais au banc)
├── banc-dosage/               pilotes matériel (Python pur, sans web) + consoles + tests
│   └── banc/
│       ├── modbus_rtu.py      client Modbus RTU maison (pyserial) : CRC, FC01/02/03/05/06
│       ├── relay_d.py         Waveshare Relay (D) : 8 relais + 8 entrées, flash
│       ├── ao_b.py            Waveshare AO 8CH (B) : 8 sorties 0-10 V (en mV)
│       ├── janome.py          robot par COM1 (RS232, trames $…SUM CR) + decoder_b1
│       ├── janome_ethernet.py robot par Ethernet (TCP 10031) : lecture, R*, M1/M2/M3/M7
│       └── simulation.py      FauxRelayD, FauxAoB, FauxJanome, FauxJanomeEthernet
└── webapp/                    FastAPI + JS natif (sans build)
    ├── main.py                monte les routers et les fichiers statiques
    ├── config.json            paramètres persistants (voir 06) — c'est la VRAIE config du banc (calibration, Z)
    ├── api/                   routes HTTP minces : robot, doseur, trajectoire (+ /api/execution), manuel (WebSocket JOG), calibration, config, etat, auth
    ├── services/              logique : robot, doseur, trajectoire (cordon, point, liste d'éléments), manuel, calibration, défaut DI2, preparation, config
    ├── front/                 NOUVEAU front servi sous /app/ : js/pages/{banc,manuel,atelier}, public/ (login, polices, CSS) ; tests node dans front/tests/
    ├── static/                anciennes pages (encore servies à la racine /, à retirer à la bascule)
    └── tests/                 pytest (simulation uniquement)
```

## Couches

```
Navigateur (JS vanilla, canvas)
   │  HTTP + SSE
api/*            validation des requêtes, conversion d'erreurs (403 non armé, 409 occupé, 400…)
   │
services/*       ServiceRobot, ServiceDoseur, executer_cordon, preparation
   │
banc/*           JanomeEthernet, RelayD, AoB, ModbusRTU        (+ simulateurs au niveau port/socket)
   │
matériel         robot (TCP 192.168.200.180:10031) · adaptateur RS485 (COM5) → Relay (D) + AO 8CH (B)
```

Principe : **tout pilote a un simulateur au niveau du port/socket**, qui décode les vraies trames. Tout code nouveau doit tourner en simulation
(`ServiceRobot(sim=True)`, `ServiceDoseur(sim=True)`, case « Simulation » de la page de démarrage).

## Propriétaires de connexion (important)

- **Robot : une seule connexion TCP à la fois** sur le port 10031 (une 2ᵉ est refusée, WinError 10061). `ServiceRobot` en est l'unique
  propriétaire dans la webapp. Fermer toute console `robot_console.py` avant de lancer la webapp. Voir [03](03-janome-comportements.md).
- **Bus RS485 : un seul objet `ModbusRTU` par port**, partagé par le relais et la sortie analogique (verrou interne). La webapp tient le
  port COM : un script externe ne peut pas l'ouvrir en même temps (PermissionError).
- Conséquence : pendant une action robot (M7, R3…), la liaison est occupée → `statut()`/`position()` renvoient les dernières valeurs
  avec `perime: true` ; la position affichée pendant un tracé est donc **estimée** (voir [05](05-trace-cordon.md)).

## Threads dans la webapp

| Thread | Rôle |
|---|---|
| requêtes FastAPI | routes courtes ; lecture statut/position quand le robot est libre |
| `robot-<action>` | action de fond (`_lancer_fond`) : init, programme, annulation, retour 0/0/0 |
| tâche du cordon | `executer_cordon` (lancé par `BackgroundTasks`) : exécute le tracé, bloque sur chaque M7 |
| `suivi-position` | pendant un tronçon : publie la position estimée toutes les 100 ms et déclenche l'arrêt du dosage à l'arrivée estimée |
| flash dosage | renouvelle le flash du relais toutes les 0,25 s pendant le cordon |
| `arret-r4` | envoie R4 sans bloquer la requête `/api/stop` |

R4 est envoyé **sans verrou** pendant qu'une action tient la connexion (voir `JanomeEthernet.arret_temporaire`).

## Code clé par fichier

- `banc/janome_ethernet.py` : `construire_trame_eth`/`analyser_trame_eth`, `_requete` (réponse unique), `_action` (temp + finale, verrou,
  `_action_en_cours`, `derniere_action_interrompue`, `DELAI_APRES_R4`), `statut`, `position`, `aller_a` (M1), `ligne_a` (M2), `arc_par` (M3),
  `chemin_continu` (M7), `arret_temporaire` (R4).
- `webapp/services/robot.py` : `ServiceRobot` (armer/désarmer, `execution()`, `initialiser`, `lancer_programme`, `annuler_cycle`,
  `retour_origine`, `executer_chemin`, `_tracer_continu`, `_tracer_segments`, `_deplacer_doucement`, `_suivre_position`), constantes
  `POSITION_INITIALE = (0,0,0)`, `VITESSE_MAX_MM_S = 100`.
- `webapp/services/trajectoire.py` : `clamp_points`, `reechantillonner`, `lisser`, `segmenter_chemin`, géométrie (`longueur_segment`,
  `point_sur_segment`), `interpoler_tensions`, `executer_cordon` (orchestration robot + doseur).
- `webapp/services/preparation.py` : check-list de démarrage ([07](07-demarrage-exploitation.md)).
- `webapp/services/doseur.py` : `ServiceDoseur` (relais CH1 dosage, CH2 retrait, AO5 débit) — voir [04](04-doseur.md).
