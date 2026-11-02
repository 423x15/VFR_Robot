# banc-dosage — contexte pour Claude Code

Le contexte complet et à jour est dans `/Users/lalanne/Desktop/VFR_Robot/CLAUDE.md` (racine du projet).

## Ce dossier contient
```
banc/
  modbus_rtu.py   client Modbus RTU (CRC, FC01/02/03/05/06)
  relay_d.py      pilote Waveshare Relay (D) : relais + entrées
  ao_b.py         pilote Waveshare AO 8CH (B) : sorties 0-10 V
  janome.py       pilote RS232 robot Janome JR3303N-BC
  simulation.py   FauxRelayD, FauxAoB, FauxJanome (tests sans matériel)
relay_console.py  console Relay (D)
dosage_console.py console doseur (relay + AO + cycle + défaut)
robot_console.py  console robot Janome (lecture seule + actions armées)
tests/            44 tests pytest (simulateur uniquement)
```

## Lancer
```bash
source .venv/bin/activate
python -m pytest -q                          # 44 tests, tous verts
python relay_console.py --sim
python dosage_console.py --sim
python robot_console.py --sim
python robot_console.py --port COMx --debug  # vrai robot
```
