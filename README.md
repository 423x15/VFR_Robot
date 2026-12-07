# VFR Robot — banc de dosage piloté par une webapp

[![tests](https://github.com/423x15/VFR_Robot/actions/workflows/tests.yml/badge.svg)](https://github.com/423x15/VFR_Robot/actions/workflows/tests.yml)

Pilotage depuis un PC Windows d'un **doseur ViscoTec preeflow eco-PEN** (contrôleur **EC200 2.0**) monté sur un **robot de table Janome JR3303N-BC** :
on dessine des points et des cordons de dosage sur une tablette (iPad + stylet) ou au clavier, la webapp les convertit en trajectoires, les envoie au robot
par Ethernet et module le débit du doseur pendant le déplacement. Usage : démos clients et essais de dosage.

> *English summary — A FastAPI + vanilla-JS web app that drives a dispensing robot (Janome JR3303N-BC over the Ethernet external-control protocol documented in the manufacturer's manual) and a
> ViscoTec dispenser (Modbus RTU relays + 0-10 V flow setpoint). Draw dots and beads on an iPad, run them with synchronised flow control, with layered
> safety (hardware e-stop, software watchdogs, PIN). Hardware drivers have simulators, so the whole stack (≈ 980 tests) runs without any hardware.
> The UI and messages are in English; code comments and docs are in French.*

![Atelier (Workshop) : dessin de cordons et de points, débit en couleur](docs/img/atelier-clair.jpg)

<p>
<img src="docs/img/atelier-sombre.jpg" width="49%" alt="Thème sombre">
<img src="docs/img/manuel.jpg" width="49%" alt="Pilotage manuel">
</p>

## Ce que fait l'application

| Écran | Rôle |
|---|---|
| **Workshop** (Atelier) | Dessin au stylet / doigt / souris : points, cordons libres, formes (ligne, rectangle, cercle, spirale, sinusoïde). Profils de débit en graphique (constant, rampe, sinus, personnalisé), tracé **coloré selon le débit**. Exécution multi-éléments, essai à blanc, **mode démo salon** (plateau seul pour l'iPad). |
| **Manual** (Manuel) | JOG clavier et pavé tactile, pas à pas, doseur (start / stop / maintenir / retrait), **suivi du stylet** (on attrape le point rouge et le robot suit), touches réglables. |
| **Recipes** (Recettes) | Enregistrer un dessin, le rouvrir, le simuler ; statut « testé sur le vrai robot » posé automatiquement par le serveur. |
| **Bench** (Banc) | Mise en route guidée (réseau, ping, connexion, mode du robot, armement, initialisation, doseur), calibration du plateau par 3 coins, zone de travail, hauteurs et vitesses, diagnostics. |
| Barre du haut | États robot / doseur, position, **STOP** toujours visible (Échap), **Go home** (retour 0/0/0), thème clair / sombre. |

## Points techniques marquants

- **Pilotage du robot implémenté à partir du manuel constructeur et validé sur le matériel** : trames Ethernet (longueur + `0x0303` + ASCII), positions en 0,0005 mm/compte, commandes R0/R1/R3/R4,
  M1/M2/M3, **M7 (chemin continu sans arrêt)**, JOG M4/M5/M6. Chaque détail a été vérifié par un essai réel, jamais pris pour acquis d'une source tierce
  (leçons : [`docs/08`](docs/08-lecons-pieges.md)).
- **Pipeline de tracé** : ré-échantillonnage, lissage, segmentation lignes / arcs, tracé continu M7 découpé aux virages serrés, position **estimée** pendant le
  déplacement (la liaison est occupée), dosage synchronisé et arrêté à l'arrivée estimée ([`docs/05`](docs/05-trace-cordon.md)).
- **Sécurité en couches** : arrêt d'urgence matériel (jamais contourné), armement explicite, verrouillage dosage / retrait dans le pilote, dosage toujours en flash court,
  chiens de garde (JOG, dosage, suivi), arrêt du tracé si le doseur ne répond plus (détection du signal de défaut du doseur **non validée** sur l'EC200 2.0, voir les points ouverts), PIN + protection inter-sites + anti force brute.
- **Tout est simulable** : relais, module analogique et robot ont un simulateur au niveau du port série / du socket, qui décode les vraies trames. On développe et on teste
  sans matériel, et la CI tourne sans matériel.
- **Front en JavaScript natif, sans build** : modules ES testés avec `node --test`, logique pure séparée du DOM, accessible, tactile (cibles 44 px, stylet, pincement),
  thèmes clair / sombre.
- **Diagnostics lisibles** : un refus `FFFF` du robot s'accompagne de son état et de ses codes d'erreur, et le tracé refusé est enregistré pour être rejoué
  (cas d'étude dans [`docs/12`](docs/12-journal-du-projet.md)).

## Architecture

```mermaid
flowchart LR
  subgraph NAV["Navigateur / iPad"]
    UI["Front JS natif<br/>Workshop · Manual · Recipes · Bench"]
  end
  subgraph PC["PC Windows : FastAPI"]
    API["api/ : HTTP · SSE · WebSocket (PIN)"]
    SRV["services/ : robot · doseur · trajectoire · manuel · recettes"]
    DRV["banc-dosage/ : pilotes + simulateurs"]
  end
  UI <--> API --> SRV --> DRV
  DRV -- "TCP 10031" --> ROBOT["Robot Janome JR3303N-BC"]
  DRV -- "RS485 Modbus RTU" --> MOD["Relay (D) + AO 8CH (B)"]
  MOD --> DOS["Contrôleur EC200 2.0 + eco-PEN"]
```

- `banc-dosage/` : pilotes matériel indépendants de la webapp (Modbus RTU, relais, module analogique, robot RS232 et Ethernet) + simulateurs + consoles.
- `webapp/` : API FastAPI (`api/`), logique métier (`services/`), front (`front/`).
- `docs/` : documentation technique, journal du projet, plans, spécifications, liste d'essais.

## Démarrer

**Sans matériel (simulation)** — Python 3.10+ :
```bash
pip install -r webapp/requirements.txt -r banc-dosage/requirements.txt
cd webapp
python -m uvicorn main:app --port 8000      # le PIN d'accès s'affiche dans la console
```
Ouvrir `http://localhost:8000`, saisir le PIN, puis **Bench › Start-up** : cocher « Simulation » et dérouler la check-list.

Sur macOS, double-clic sur `Lancer-VFR-Robot.command`.

**Sur le banc (Windows)** : double-clic sur `Lancer-VFR-Robot.bat` (met à jour le code, démarre le serveur, ouvre le navigateur et affiche l'adresse à taper sur l'iPad).
Séquence complète, réseau et dépannage : [`docs/07`](docs/07-demarrage-exploitation.md).

## Tests

```bash
cd banc-dosage && python -m pytest -q        #  92 tests : pilotes et simulateurs
cd webapp      && python -m pytest -q        # 464 tests : API, services, trajectoires, sécurité
cd webapp      && node --test "front/tests/*.test.mjs"   # 430 tests : logique du front (Node ≥ 22)
```

## Où en est le projet (état honnête)

- ✅ **Validé sur le matériel réel** : relais, module analogique, doseur et modulation du débit, robot par Ethernet (lecture, R0/R1/R3/R4, M1/M2/M3, **M7**, JOG),
  calibration du plateau, webapp historique de bout en bout (tracé continu, arrêt d'urgence, dosage synchronisé).
- ✅ **Nouveau front essayé sur le robot réel (décembre 2026)**, validation qualitative à 30 mm/s : mise en route, calibration, JOG, suivi du stylet, essai à blanc multi-éléments, dosages (points, lignes, carré, spirale), profils de débit et débit peint, arrêt en plein dosage, Z variable, retour au départ, recettes, mode démo, accès iPad.
- 🔶 **Pas encore essayé sur le robot** : dessin sur pièce STL importée, animation de l'aiguille, détection d'un défaut réel du doseur, volumes à la balance, vitesses élevées (100 mm/s a bloqué le robot).
  La liste des essais à dérouler avec le robot réel est dans [`docs/superpowers/BANC-A-TESTER.md`](docs/superpowers/BANC-A-TESTER.md).
- 🔶 **Dessin sur pièce STL (simulation seulement)** : pièce en relief sur le plateau et en 3D, hauteur de la pointe calculée en tout point, refus des pentes et collisions, essai à blanc obligatoire avant de doser.
- ❓ **Points ouverts** : comportement du M7 aux virages serrés et à haute vitesse, détection de défaut propre à l'EC200 2.0 (niveau fixe ou clignotement ?),
  étalonnage débit / tension. Voir [`docs/10`](docs/10-points-ouverts.md).

## Documentation

| Pour… | Lire |
|---|---|
| Comprendre le projet et son histoire (étapes, décisions, cas d'étude) | [`docs/12-journal-du-projet.md`](docs/12-journal-du-projet.md) |
| Index de la documentation technique | [`docs/README.md`](docs/README.md) |
| Reprendre le développement | [`docs/superpowers/REPRISE.md`](docs/superpowers/REPRISE.md) |
| Câbler le banc | [`docs/11-branchements.md`](docs/11-branchements.md) |

## Méthode de travail

Développement en binôme avec un assistant de code (Claude Code) : l'humain fixe les besoins, fait **tous les essais sur le matériel** et tranche les choix de sécurité ;
l'assistant écrit et teste le code, dans une boucle design → plan → tests d'abord → vérification dans le navigateur → revue → correction. Les preuves de ce qui a été
vérifié (et de ce qui ne l'a pas été) sont consignées dans `docs/superpowers/conformite/`.

## Avertissements

- **Projet indépendant** : non affilié à Janome, ViscoTec ni aux autres marques citées (Janome, ViscoTec, preeflow, plug'n'dose, Waveshare…), qui ne sont nommées que pour identifier le matériel piloté.
- **Source du protocole robot** : la documentation constructeur « External Control » du robot Janome, complétée par des essais sur le matériel réel. Aucun logiciel ni firmware n'a été décompilé et le manuel n'est pas redistribué ; `docs/02-janome-protocole.md` est une description rédigée par nos soins.
- **Sécurité** : ce logiciel commande un robot et un doseur. Il ne remplace ni l'arrêt d'urgence matériel ni l'analyse de risques de votre installation. Utilisez-le à vos risques, zone dégagée, main sur l'arrêt d'urgence.

## Licence

Code **consultable mais non libre** (« source-available ») : lecture et essai en simulation autorisés, tout usage sur matériel réel, commercial, ou toute copie / modification / redistribution exigent l'accord écrit de l'auteur. Voir [`LICENSE`](LICENSE) ; marques, logo et polices : [`NOTICE.md`](NOTICE.md). Licences commerciales sur demande.
