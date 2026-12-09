# VFR Robot — a dispensing bench driven by a web app

[![tests](https://github.com/423x15/VFR_Robot/actions/workflows/tests.yml/badge.svg)](https://github.com/423x15/VFR_Robot/actions/workflows/tests.yml)

A web app that drives, from a Windows PC, a **ViscoTec preeflow eco-PEN dispenser** (**EC200 2.0** controller) mounted on a **Janome JR3303N-BC table-top robot**:
you draw dispensing dots and beads on a tablet (iPad + stylus) or with the keyboard, the app converts them into trajectories, sends them to the robot
over Ethernet and modulates the dispenser flow while the robot moves. Use cases: customer demos and dispensing trials.

> *In short — A FastAPI + vanilla-JS web app that drives a dispensing robot (Janome JR3303N-BC over the Ethernet external-control protocol documented in the manufacturer's manual) and a
> ViscoTec dispenser (Modbus RTU relays + 0-10 V flow setpoint). Draw dots and beads on an iPad, run them with synchronised flow control, with layered
> safety (hardware e-stop, software watchdogs, PIN). Hardware drivers have simulators, so the whole stack (≈ 980 tests) runs without any hardware.
> The UI, messages, code comments and documentation are all in English.*

![Workshop: drawing beads and dots, flow shown in colour](docs/img/atelier-clair.jpg)

<p>
<img src="docs/img/atelier-sombre.jpg" width="49%" alt="Dark theme">
<img src="docs/img/manuel.jpg" width="49%" alt="Manual control">
</p>

## What the application does

| Screen | Role |
|---|---|
| **Workshop** | Drawing with stylus / finger / mouse: dots, free-hand beads, shapes (line, rectangle, circle, spiral, sine wave). Flow profiles shown as a graph (constant, ramp, sine, custom), path **coloured by flow**. Multi-element execution, dry run, **trade-show demo mode** (table only, for the iPad). |
| **Manual** | Keyboard JOG and touch pad, step-by-step moves, dispenser (start / stop / hold / suck-back), **stylus follow** (grab the red dot and the robot follows), configurable keys. |
| **Recipes** | Save a drawing, reopen it, simulate it; the “tested on the real robot” status is set automatically by the server. |
| **Bench** | Guided start-up (network, ping, connection, robot mode, arming, initialisation, dispenser), table calibration with 3 corners, working area, heights and speeds, diagnostics. |
| Top bar | Robot / dispenser states, position, an always-visible **STOP** (Esc), **Go home** (return to 0/0/0), light / dark theme. |

## Key technical points

- **Robot control implemented from the manufacturer's manual and validated on the hardware**: Ethernet frames (length + `0x0303` + ASCII), positions in 0.0005 mm/count, commands R0/R1/R3/R4,
  M1/M2/M3, **M7 (continuous path without stopping)**, JOG M4/M5/M6. Every detail was checked with a real test, never taken for granted from a third-party source
  (lessons: [`docs/08`](docs/08-lecons-pieges.md)).
- **Path pipeline**: resampling, smoothing, line / arc segmentation, continuous M7 path split at sharp corners, **estimated** position during the
  move (the link is busy), dispensing synchronised with and stopped at the estimated arrival ([`docs/05`](docs/05-trace-cordon.md)).
- **Layered safety**: hardware emergency stop (never bypassed), explicit arming, dispense / suck-back interlock in the driver, dispensing always in short flashes,
  watchdogs (JOG, dispensing, follow), path stopped if the dispenser stops answering (detection of the dispenser fault signal **not validated** on the EC200 2.0, see the open points), PIN + cross-site protection + brute-force protection.
- **Everything can be simulated**: relays, analogue module and robot have a simulator at the serial-port / socket level, which decodes the real frames. You develop and test
  without hardware, and CI runs without hardware.
- **Front end in plain JavaScript, no build step**: ES modules tested with `node --test`, pure logic separated from the DOM, accessible, touch-friendly (44 px targets, stylus, pinch),
  light / dark themes.
- **Readable diagnostics**: when the robot refuses with `FFFF`, the app shows its state and error codes, and the refused path is recorded so it can be replayed
  (case study in [`docs/12`](docs/12-journal-du-projet.md)).

## Architecture

```mermaid
flowchart LR
  subgraph NAV["Browser / iPad"]
    UI["Plain-JS front end<br/>Workshop · Manual · Recipes · Bench"]
  end
  subgraph PC["Windows PC: FastAPI"]
    API["api/: HTTP · SSE · WebSocket (PIN)"]
    SRV["services/: robot · dispenser · trajectory · manual · recipes"]
    DRV["banc-dosage/: drivers + simulators"]
  end
  UI <--> API --> SRV --> DRV
  DRV -- "TCP 10031" --> ROBOT["Janome JR3303N-BC robot"]
  DRV -- "RS485 Modbus RTU" --> MOD["Relay (D) + AO 8CH (B)"]
  MOD --> DOS["EC200 2.0 controller + eco-PEN"]
```

- `banc-dosage/`: hardware drivers independent of the web app (Modbus RTU, relays, analogue module, RS232 and Ethernet robot) + simulators + consoles.
- `webapp/`: FastAPI API (`api/`), business logic (`services/`), front end (`front/`).
- `docs/`: technical documentation, project journal, plans, specifications, list of trials.

## Getting started

**Without hardware (simulation)** — Python 3.10+:
```bash
pip install -r webapp/requirements.txt -r banc-dosage/requirements.txt
cd webapp
python -m uvicorn main:app --port 8000      # the access PIN is printed in the console
```
Open `http://localhost:8000`, enter the PIN, then **Bench › Start-up**: tick “Simulation” and go through the checklist.

On macOS, double-click `Lancer-VFR-Robot.command`.

**On the bench (Windows)**: double-click `Lancer-VFR-Robot.bat` (updates the code, starts the server, opens the browser and shows the address to type on the iPad).
Full sequence, network and troubleshooting: [`docs/07`](docs/07-demarrage-exploitation.md).

## Tests

```bash
cd banc-dosage && python -m pytest -q        #  92 tests: drivers and simulators
cd webapp      && python -m pytest -q        # 464 tests: API, services, trajectories, safety
cd webapp      && node --test "front/tests/*.test.mjs"   # 430 tests: front-end logic (Node ≥ 22)
```

## Where the project stands (honest status)

- ✅ **Validated on the real hardware**: relays, analogue module, dispenser and flow modulation, robot over Ethernet (read, R0/R1/R3/R4, M1/M2/M3, **M7**, JOG),
  table calibration, the original web app end to end (continuous path, emergency stop, synchronised dispensing).
- ✅ **New front end tried on the real robot (December 2026)**, qualitative validation at 30 mm/s: start-up, calibration, JOG, stylus follow, multi-element dry run, dispensing (dots, lines, square, spiral), flow profiles and painted flow, stop in the middle of dispensing, variable Z, return to start, recipes, demo mode, iPad access.
- 🔶 **Not yet tried on the robot**: drawing on an imported STL part, needle animation, detection of a real dispenser fault, volumes on a scale, high speeds (100 mm/s locked up the robot).
  The list of trials to run with the real robot is in [`docs/superpowers/BANC-A-TESTER.md`](docs/superpowers/BANC-A-TESTER.md).
- 🔶 **Drawing on an STL part (simulation only)**: part shown in relief on the table and in 3D, tip height computed at every point, steep slopes and collisions refused, dry run mandatory before dispensing.
- ❓ **Open points**: M7 behaviour at sharp corners and high speed, fault detection specific to the EC200 2.0 (fixed level or blinking?),
  flow / voltage calibration. See [`docs/10`](docs/10-points-ouverts.md).

## Documentation

| To… | Read |
|---|---|
| Understand the project and its history (stages, decisions, case studies) | [`docs/12-journal-du-projet.md`](docs/12-journal-du-projet.md) |
| Index of the technical documentation | [`docs/README.md`](docs/README.md) |
| Resume development | [`docs/superpowers/REPRISE.md`](docs/superpowers/REPRISE.md) |
| Wire the bench | [`docs/11-branchements.md`](docs/11-branchements.md) |

## Way of working

Developed in pairs with a coding assistant (Claude Code): the human sets the requirements, does **all the trials on the hardware** and makes the safety decisions;
the assistant writes and tests the code, in a loop of design → plan → tests first → check in the browser → review → fix. The evidence of what was
verified (and of what was not) is recorded in `docs/superpowers/conformite/`.

## Disclaimers

- **Independent project**: not affiliated with Janome, ViscoTec or the other brands mentioned (Janome, ViscoTec, preeflow, plug'n'dose, Waveshare…), which are named only to identify the hardware being driven.
- **Source of the robot protocol**: the manufacturer's “External Control” documentation for the Janome robot, completed by trials on the real hardware. No software or firmware was decompiled and the manual is not redistributed; `docs/02-janome-protocole.md` is a description written by us.
- **Safety**: this software commands a robot and a dispenser. It replaces neither the hardware emergency stop nor the risk analysis of your installation. Use it at your own risk, with the area clear and a hand on the emergency stop.

## Licence

**Source-available, not open source**: reading and trying it in simulation are allowed; any use on real hardware, any commercial use, and any copy / modification / redistribution require the author's written permission. See [`LICENSE`](LICENSE); trademarks, logo and fonts: [`NOTICE.md`](NOTICE.md). Commercial licences on request.
