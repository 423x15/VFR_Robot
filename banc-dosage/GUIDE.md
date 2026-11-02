# Guide — Banc de dosage plug'n'dose

## Vue d'ensemble

Le système pilote un doseur preeflow eco-PEN depuis un PC via un bus RS485. Deux modules Waveshare sont connectés en série sur ce bus :

| Module | Adresse Modbus | Rôle |
|---|---|---|
| Waveshare Relay (D) | 1 | 8 relais + 8 entrées numériques |
| Waveshare AO 8CH (B) | 2 | 8 sorties analogiques 0-10 V |

Un adaptateur USB→RS485 relie le PC au bus.

---

## Câblage

### Adaptateur USB→RS485 ↔ modules

Les deux modules sont en **daisy-chain** sur le même bus :

```
PC (USB) → adaptateur USB→RS485 → Relay (D) → AO 8CH (B)
                                  A  B  GND    A  B  GND
```

| Adaptateur | Relay (D) | AO 8CH (B) |
|---|---|---|
| A | A | A |
| B | B | B |
| GND | GND | GND |

> Si la communication ne répond pas, essayer d'inverser A et B sur l'adaptateur.

### Relay (D) ↔ plug'n'dose

| Plug'n'dose | Relay (D) | Rôle |
|---|---|---|
| Blanc | NO1 | Démarrage dosage — CH1 fermé = +24 V sur le blanc |
| Marron | NO2 | Retrait anti-goutte — CH2 fermé = +24 V sur le marron |
| Rose | DI3 | Défaut — le plug'n'dose envoie 24 V clignotant à 0,5 s |
| +24 V (via arrêt d'urgence) | COM1 et COM2 | Chaque relais a son propre COM |
| 0 V | COM des entrées | Nécessaire pour lire un signal PNP comme le rose |

> Le relais ne fait que laisser passer le 24 V amené sur COM. Le jaune (alimentation doseur, jusqu'à 2,7 A) ne passe jamais par un relais.

### AO 8CH (B) ↔ plug'n'dose

| Plug'n'dose | AO 8CH (B) | Rôle |
|---|---|---|
| Vert | AO5 | Consigne de débit, 0 à 10 V |
| Gris | AGND | Référence du 0-10 V |

> Relier AGND et le gris au même point 0 V de l'alimentation (domino commun). Le courant moteur passe par l'alimentation, pas par le fil fin de l'AO.

---

## Installation

```bash
cd banc-dosage
python3 -m venv .venv
source .venv/bin/activate      # macOS/Linux
# .venv\Scripts\activate       # Windows
pip install -r requirements.txt
```

Vérification :

```bash
python -m pytest -q
# 16 passed
```

---

## Connexion

### Trouver le port de l'adaptateur

```bash
python relay_console.py --lister
```

Exemple de sortie :

```
/dev/cu.usbmodem5C682229601   USB Single Serial
```

Sur Windows le port ressemble à `COM5`, sur Linux à `/dev/ttyUSB0`.

### Modifier le port

Le port se passe à chaque script via `--port` :

```bash
python relay_console.py --port /dev/cu.usbmodem5C682229601
python dosage_console.py --port /dev/cu.usbmodem5C682229601
```

Aucune constante à changer dans le code — tout se fait en ligne de commande.

### Modifier l'adresse Modbus d'un module

Les modules ont leur adresse stockée dans le registre `0x4000`. Par défaut ils sortent d'usine à l'adresse 1. Comme les deux sont sur le même bus, l'AO doit être à 2.

Procédure : débrancher tous les autres modules du bus, garder seulement celui à modifier, puis :

```python
from banc import ModbusRTU
bus = ModbusRTU('/dev/cu.usbmodem5C682229601', verbose=True)
bus.write_single_register(1, 0x4000, 2)   # adresse actuelle=1, nouvelle=2
bus.close()
```

> Ne jamais avoir deux modules à la même adresse sur le bus : leurs réponses se chevauchent et le bus cesse de fonctionner.

### Modifier la vitesse du bus (bauds)

Par défaut 9600 bauds. Si on change, il faut changer **tous** les modules et passer `--vitesse` :

```bash
python dosage_console.py --port /dev/cu.usbmodem5C682229601 --vitesse 9600
```

> Règle de sécurité : ne jamais modifier l'adresse ou la vitesse d'un module sans bonne raison — risque de perdre la communication.

---

## Scripts disponibles

### `relay_console.py` — test bas niveau du Relay (D)

```bash
python relay_console.py --port COM5          # matériel réel
python relay_console.py --sim                # simulation sans matériel
python relay_console.py --port COM5 --debug  # affiche les trames Modbus brutes
```

Commandes utiles dans la console :

```
etat              état de tous les relais et entrées
on 1 / off 1      ferme / ouvre le relais CH1
flash 1 2.0       ferme CH1 pendant 2 s (coupure gérée par le module)
surveiller        affiche chaque changement en direct
mode 1 liaison    CH1 suit l'entrée DI1 en temps réel
info              version du firmware
```

### `dosage_console.py` — pilotage doseur

```bash
python dosage_console.py --port /dev/cu.usbmodem5C682229601
python dosage_console.py --sim
python dosage_console.py --port COM5 --defaut   # active la surveillance du défaut DI3
```

Commandes :

```
vitesse 5.0        règle AO5 à 5 V (50 % du débit max)
doser 2.0          ferme CH1 pendant 2 s (flash_on, sécurité matérielle)
retraire 0.3       ferme CH2 pendant 0.3 s après pause de 70 ms
cycle 2.0 0.3      enchaîne dosage 2 s puis retrait 0.3 s
live               passe en mode clavier (voir ci-dessous)
live 3.0 0.4       mode clavier avec durées personnalisées
etat               affiche relais, entrées et tension AO5
```

#### Mode live (clavier)

```
↑ / ↓    vitesse +/- 0.5 V
s        doser (durée configurée, défaut 2 s)
r        retraire (durée configurée, défaut 0.3 s)
d        stop d'urgence (tout ouvert, AO5 = 0 V)
q        quitter le mode live
```

---

## Simulation (sans matériel)

Tous les scripts acceptent `--sim`. Le simulateur reproduit le comportement exact des modules : CRC, réponses Modbus, flash, modes. Les tests pytest tournent exclusivement contre le simulateur.

```bash
python dosage_console.py --sim
dosage> live
```

---

## Architecture du code

```
banc/
  modbus_rtu.py    Client Modbus RTU sur pyserial.
                   Un seul objet ModbusRTU par bus physique.
                   Gère le CRC, les fonctions FC01/02/03/05/06, le verrou de bus.

  relay_d.py       Pilote du Relay (D).
                   allumer/eteindre/basculer/flash_on/flash_off/tout_eteindre
                   entrees/relais/modes/version

  ao_b.py          Pilote de l'AO 8CH (B).
                   ecrire(ch, tension_v) / lire(ch) / lire_tout() / tout_a_zero()

  simulation.py    FauxRelayD et FauxAoB : remplacent serial.Serial.
                   Décodent les vraies trames et répondent comme les modules réels.

relay_console.py   Console interactive pour tester le Relay seul.
dosage_console.py  Console de dosage : vitesse + cycle + mode live + détection défaut.
tests/             pytest — 16 tests, tous contre le simulateur.
```

### Principe du bus partagé

```python
bus = ModbusRTU('/dev/cu.usbmodem5C682229601')
relay = RelayD(bus, adresse=1)   # même objet bus
ao    = AoB(bus,   adresse=2)   # même objet bus
```

Chaque requête Modbus précise l'adresse esclave dans la trame. Le module visé répond, les autres se taisent. Le verrou interne à `ModbusRTU` empêche deux threads d'émettre en même temps.

---

## Règles de sécurité intégrées au code

1. **Démarrage et sortie** : tous les relais ouverts, AO5 = 0 V (même en cas d'exception ou Ctrl+C).
2. **Dosage toujours en `flash_on`** : la coupure est gérée par le module — un plantage PC ne laisse pas le doseur tourner.
3. **CH1 et CH2 jamais simultanément fermés** : `cycle` attend la fin du dosage avant de lancer le retrait.
4. **Pause 70 ms** entre fin de dosage et retrait (sûr pour tous les modèles eco-PEN).
5. **Retrait toujours plus court que le dosage** : vérifié par le code, refus sinon.
6. **Détection de défaut** (optionnelle, `--defaut`) : si DI3 change d'état 3 fois en 1,5 s → arrêt immédiat.
