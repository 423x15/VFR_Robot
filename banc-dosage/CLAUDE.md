# banc-dosage — contexte pour Claude Code

Le contexte complet et à jour est dans [`../CLAUDE.md`](../CLAUDE.md) (racine du projet) ; la documentation détaillée dans [`../docs/README.md`](../docs/README.md).

**Règles de sécurité (non négociables)** : elles sont dans le `CLAUDE.md` racine, sections « Règles de sécurité — non négociables dans le code » et
« Règles de sécurité supplémentaires (robot) ». Les lire avant de toucher un pilote.

## Ce dossier contient
Les **pilotes matériel** (aucune dépendance à la webapp) et leurs simulateurs.
```
banc/
  modbus_rtu.py       client Modbus RTU (CRC, FC01/02/03/05/06)
  relay_d.py          pilote Waveshare Relay (D) : relais + entrées, verrouillage dosage/retrait
  ao_b.py             pilote Waveshare AO 8CH (B) : sorties 0-10 V
  janome.py           pilote RS232 (COM1) du robot Janome JR3303N-BC + décodage B1
  janome_ethernet.py  pilote Ethernet (TCP 10031) : R0/R1/R3/R4, M1/M2/M3/M7, JOG M4/M5/M6, N0
  simulation.py       FauxRelayD, FauxAoB, FauxJanome, FauxJanomeEthernet (tests sans matériel)
relay_console.py      console Relay (D)
dosage_console.py     console doseur (relais + AO + cycle + défaut)
robot_console.py      console robot Janome (lecture seule + actions armées), --port (COM1) ou --ip (Ethernet)
tests/                92 tests pytest (simulateur uniquement)
```
Les messages d'erreur des pilotes sont en **anglais** (ils remontent dans l'interface) ; commentaires et docstrings restent en français.

## Lancer
```bash
pip install -r requirements.txt
python -m pytest -q                          # 92 tests, tous verts, sans matériel
python relay_console.py --sim
python dosage_console.py --sim
python robot_console.py --sim
python robot_console.py --ip 192.168.200.180 --debug   # vrai robot (lecture seule tant qu'on n'arme pas)
```
