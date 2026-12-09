# banc-dosage — context for Claude Code

The full, up-to-date context is in [`../CLAUDE.md`](../CLAUDE.md) (project root); detailed documentation in [`../docs/README.md`](../docs/README.md).

**Safety rules (non-negotiable)**: they are in the root `CLAUDE.md`, sections “Safety rules — non-negotiable in the code” and
“Additional safety rules (robot)”. Read them before touching a driver.

## What this folder contains
The **hardware drivers** (no dependency on the web app) and their simulators.
```
banc/
  modbus_rtu.py       Modbus RTU client (CRC, FC01/02/03/05/06)
  relay_d.py          Waveshare Relay (D) driver: relays + inputs, dispense/suck-back interlock
  ao_b.py             Waveshare AO 8CH (B) driver: 0-10 V outputs
  janome.py           RS232 (COM1) driver of the Janome JR3303N-BC robot + B1 decoding
  janome_ethernet.py  Ethernet (TCP 10031) driver: R0/R1/R3/R4, M1/M2/M3/M7, JOG M4/M5/M6, N0
  simulation.py       FauxRelayD, FauxAoB, FauxJanome, FauxJanomeEthernet (tests without hardware)
relay_console.py      Relay (D) console
dosage_console.py     dispenser console (relays + AO + cycle + fault)
robot_console.py      Janome robot console (read-only + armed actions), --port (COM1) or --ip (Ethernet)
tests/                92 pytest tests (simulator only)
```
Everything is in English: driver error messages (they surface in the interface), comments, docstrings and console texts. Python identifiers stay in French where they are business vocabulary.

## Running
```bash
pip install -r requirements.txt
python -m pytest -q                          # 92 tests, all green, no hardware
python relay_console.py --sim
python dosage_console.py --sim
python robot_console.py --sim
python robot_console.py --ip 192.168.200.180 --debug   # real robot (read-only until armed)
```
