<!--
  DEMO VIDEO — to fill in once the video is online.
  Replace VIDEO_ID below with the YouTube id (the part after "v=" in the URL), then delete this comment
  and the "coming soon" line underneath.

  [![Watch the demo](https://img.youtube.com/vi/VIDEO_ID/maxresdefault.jpg)](https://www.youtube.com/watch?v=VIDEO_ID)
-->
> ▶ **Demo video: coming soon.**

# VFR Robot — a dispensing bench driven by a web app

[![tests](https://github.com/423x15/VFR_Robot/actions/workflows/tests.yml/badge.svg)](https://github.com/423x15/VFR_Robot/actions/workflows/tests.yml)

A web app that drives, from a Windows PC, a **ViscoTec preeflow eco-PEN dispenser** (**EC200 2.0** controller) mounted on a **Janome JR3303N-BC table-top robot**.
You draw dispensing dots, beads and text on a tablet (iPad + stylus) or with the keyboard, or **ask an AI assistant to create the recipe for you**; the app turns the drawing into trajectories, sends them to the robot
over Ethernet and modulates the dispenser flow while the robot moves. Use cases: customer demos and dispensing trials.

**You do not need any hardware to try it**: robot, relays and analogue module all have simulators, so the whole app runs on any computer (see [Try it](#try-it-in-simulation)).

![Workshop: text, shapes and dots, with the dispensing flow shown in colour along each path](docs/img/atelier-texte.jpg)

*The Workshop: write text, draw shapes, vary the flow along a path. The colour is the flow.*

### Dispense on a 3D part

![3D view: a logo and two seals following the surface of a domed part, with the needle replaying the path](docs/img/piece-3d.jpg)

*Import an STL file, draw on it, replay the needle in 3D: the tip height follows the surface.*

### Ask Claude, watch it draw

![Live view: a flower-shaped gasket drawn by Claude, the last shape highlighted with its sinusoidal flow curve](docs/img/live-claude.jpg)

*“Create a round gasket with a flower-shaped seal inside, twelve dots around it and a sinusoidal flow.” The shapes appear as the assistant adds them.*

![Recipes: saved drawings as cards](docs/img/recettes.jpg)

## What the application does

| Screen | Role |
|---|---|
| **Workshop** | Drawing with stylus / finger / mouse: dots, free-hand beads, curves, shapes (line, rectangle, circle, spiral, sine wave), text, filled areas, imported images and 3D parts (STL) to dispense on. Flow profiles shown as a graph (constant, ramp, sine, custom), path **coloured by flow**. Multi-selection (move or delete a whole word at once), multi-element execution, dry run, **trade-show demo mode** (table only, for the iPad). |
| **Manual** | Keyboard JOG and touch pad, step-by-step moves, dispenser (start / stop / hold / suck-back), **stylus follow** (grab the red dot and the robot follows), configurable keys. |
| **Recipes** | Save a drawing, reopen it, simulate it; the “tested on the real robot” status is set automatically by the server. **Live with Claude** shows a recipe while an AI assistant builds it. |
| **Bench** | Guided start-up (network, ping, connection, robot mode, arming, initialisation, dispenser), table calibration with 3 corners, needle-height calibration, working area, heights and speeds, diagnostics. |
| Top bar | Robot / dispenser states, position, an always-visible **STOP** (Esc), **Go home** (return to 0/0/0), light / dark theme. |

## Create recipes with an AI assistant (MCP)

The project ships a local [MCP](https://modelcontextprotocol.io) server, so Claude (desktop app or Claude Code) or another MCP client such as the ChatGPT desktop app can:

- **create and edit recipes** from a plain-language request: shapes, text strokes, flow profiles;
- **draw from a picture**: import a drawing, a logo or a photo of a part (such as a circuit board), straighten the photo to its real dimensions, zoom on each area to place beads and dots, and check the result on a top view with a millimetre grid;
- **write text** with the Workshop's single-stroke letters, **move, scale or centre** a drawing, and **repeat a pattern** on a grid;
- **check** them (table limits, voltage, speed, whether the dispenser can deliver that bead);
- **find similar recipes already done**, with a local similarity search (embeddings computed on your computer), to reuse an existing demo video.

**It cannot move the robot or run the dispenser**: it only reads and writes recipe files, and an automated test checks that it imports no hardware code. A person opens the recipe and runs it. Recipes stay on your computer.

To connect it, open **Recipes › Live with Claude** in the app: it gives you a text to paste into Claude, which does the installation. On macOS you can also double-click `Lancer-MCP-VFR.command`. Details (in French): [`docs/14-serveur-mcp.md`](docs/14-serveur-mcp.md).

## Key technical points

- **Robot control implemented from the manufacturer's manual and validated on the hardware**: Ethernet frames (length + `0x0303` + ASCII), positions in 0.0005 mm/count, commands R0/R1/R3/R4,
  M1/M2/M3, **M7 (continuous path without stopping)**, JOG M4/M5/M6. Every detail was checked with a real test, never taken for granted from a third-party source.
- **Path pipeline**: resampling, smoothing, line / arc segmentation, continuous M7 path split at sharp corners, **estimated** position during the
  move (the link is busy), dispensing synchronised with and stopped at the estimated arrival.
- **Drawing on 3D parts**: an imported STL part is shown in relief on the table and in 3D, the tip height is computed at every point, steep slopes and collisions are refused (the needle shape is configurable), and a dry run is mandatory before dispensing.
- **Layered safety**: hardware emergency stop (never bypassed), explicit arming, dispense / suck-back interlock in the driver, dispensing always in short flashes,
  watchdogs (JOG, dispensing, follow), PIN + cross-site protection + brute-force protection.
- **Everything can be simulated**: relays, analogue module and robot have a simulator at the serial-port / socket level, which decodes the real frames. You develop and test
  without hardware, and CI runs without hardware.
- **Front end in plain JavaScript, no build step**: ES modules tested with `node --test`, pure logic separated from the DOM, accessible, touch-friendly (44 px targets, stylus, pinch),
  light / dark themes.
- **Readable diagnostics**: when the robot refuses a path, the app shows its state and error codes, and the refused path is recorded so it can be replayed.

## Architecture

```mermaid
flowchart LR
  subgraph NAV["Browser / iPad"]
    UI["Plain-JS front end<br/>Workshop · Manual · Recipes · Bench"]
  end
  AI["AI assistant<br/>(Claude, ChatGPT desktop)"]
  subgraph PC["Windows PC: FastAPI"]
    API["api/: HTTP · SSE · WebSocket (PIN)"]
    SRV["services/: robot · dispenser · trajectory · manual · recipes"]
    DRV["banc-dosage/: drivers + simulators"]
    MCP["serveur_mcp/: MCP server<br/>no access to the hardware"]
    REC[("Recipe files")]
  end
  UI <--> API --> SRV --> DRV
  AI -- "MCP (stdio)" --> MCP --> REC
  SRV <--> REC
  DRV -- "Ethernet · TCP 10031" --> ROBOT["Janome JR3303N-BC robot"]
  DRV -- "RS485 Modbus RTU" --> MOD["Relay (D) + AO 8CH (B)"]
  MOD --> DOS["EC200 2.0 controller + eco-PEN"]
```

- `banc-dosage/`: hardware drivers independent of the web app (Modbus RTU, relays, analogue module, RS232 and Ethernet robot) + simulators + test consoles.
- `webapp/`: FastAPI API (`api/`), business logic (`services/`), front end (`front/`), MCP server (`serveur_mcp/`).
- `docs/`: technical notes on the robot protocol, the dispenser, wiring and the path pipeline (in French).

## Try it in simulation

Python 3.10+, no hardware needed:
```bash
pip install -r webapp/requirements.txt -r banc-dosage/requirements.txt
cd webapp
python -m uvicorn main:app --port 8000      # the access PIN is printed in the console
```
Open `http://localhost:8000`, enter the PIN, then:
1. **Bench › Start-up**: tick “Simulation” and go through the checklist (simulated robot and dispenser).
2. **Bench › Calibration**: press *Corners at the ends of the robot travel*, tick “Area clear”, press *Measure the needle height* and follow the three guided corner steps (you lower the simulated needle with the on-screen pad). A table must be calibrated before anything can run.
3. **Workshop**: pick a tool (dot, bead, shapes, text…), draw, then press **Dry run** or **Run**; the simulated robot moves on the Manual screen and in the position readout.

On macOS, you can double-click `Lancer-VFR-Robot.command` instead.

**On the real bench (Windows)**: double-click `Lancer-VFR-Robot.bat` (updates the code, starts the server, opens the browser and shows the address to type on the iPad).

## Tests

```bash
cd banc-dosage && python -m pytest -q        #  92 tests: drivers and simulators
cd webapp      && python -m pytest -q        # 869 tests: API, services, trajectories, safety, MCP server
cd webapp      && node --test "front/tests/*.test.mjs"   # 614 tests: front-end logic (Node ≥ 22)
```

## What has been validated on real hardware

- ✅ Relays, analogue module, dispenser and flow modulation; robot over Ethernet (read, R0/R1/R3/R4, M1/M2/M3, **M7**, JOG); table calibration.
- ✅ The front end on the real robot, at about 30 mm/s: start-up, calibration, JOG, stylus follow, multi-element dry run, dispensing (dots, lines, square, spiral), flow profiles and painted flow, stop in the middle of dispensing, variable Z, drawing on an imported STL part, return to start, recipes, demo mode, iPad access.
- 🔶 **Not yet tried on the robot**: the Text tool (writing messages), the “Needle height” calibration, volumes on a scale, running a recipe created by an AI assistant (tried in simulation only), the accuracy of beads placed from a photo (never measured on a real part: always use “Check position with robot” before dispensing), the MCP installation on Windows.
- 🔶 **Known limits**: speeds well above 30 mm/s are not validated (a 100 mm/s path locked up the robot); fault detection of the EC200 2.0 controller (fixed level or blinking?) is not validated, so a real dispenser fault is only covered in simulation; flow / voltage calibration is still to be done.

## How it was built

With Claude Code. For each feature we first talk it through and agree on a plan, then work on a branch: tests first, then the code. A second agent reviews the diff, I try the result, and it is merged once CI passes. Trials on the real robot and anything related to safety are my call.

The project rules the agent works from are in [`CLAUDE.md`](CLAUDE.md).

## Disclaimers

- **Independent project**: not affiliated with Janome, ViscoTec or the other brands mentioned (Janome, ViscoTec, preeflow, plug'n'dose, Waveshare…), which are named only to identify the hardware being driven.
- **Source of the robot protocol**: the manufacturer's “External Control” documentation for the Janome robot, completed by trials on the real hardware. No software or firmware was decompiled and the manual is not redistributed; `docs/02-janome-protocole.md` is a description written by us.
- **Safety**: this software commands a robot and a dispenser. It replaces neither the hardware emergency stop nor the risk analysis of your installation. Use it at your own risk, with the area clear and a hand on the emergency stop.

## Licence

**Source-available, not open source**: reading and trying it in simulation are allowed; any use on real hardware, any commercial use, and any copy / modification / redistribution require the author's written permission. See [`LICENSE`](LICENSE); trademarks, logo and fonts: [`NOTICE.md`](NOTICE.md). Commercial licences on request.
