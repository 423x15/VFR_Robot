> **Next step and plan: `docs/superpowers/PLAN-REFONTE-ET-VERIFICATION.md`** (robot trials → refactoring → English → clean-up → architecture).
> **Context for resuming (findings, decisions, pitfalls): `docs/superpowers/REPRISE.md`.**

# plug'n'dose dispensing bench — context for Claude Code

## Project
Python software that drives, from a Windows PC:
- a **preeflow eco-PEN** dispenser through its **plug'n'dose (old model)** controller: dispensing, suck-back, 0-10 V flow;
- a **Janome JR3303N-BC table-top robot** (trajectories), over Ethernet.

Use: ViscoTec France customer demos and dispensing trials (dots, beads, shape following).
Language of the project: **everything the user sees is in English** — user interface, messages, API texts, diagnostics, launcher, README, console tools. **Code comments, docstrings, documentation under `docs/`, test names and commit messages may be in French or English** (decision by Alexis, 2026-12-09: translating all of them was judged not worth the effort); keep one language within a given file. Alexis talks to Claude in French. Domain identifiers in Python stay in French where they are business vocabulary (`allumer`, `entrees`, `debit`), in English for the rest where clearer. Glossary used in the UI: Atelier=Workshop, Banc=Bench, Cordon=Bead, Plateau=Table, Doseur=Dispenser, Retrait=Suck-back, Essai à blanc=Dry run. The old `*_console.py` consoles are in English (commands such as `arm`, `status`, `goto`); older documents under `docs/` still name the former French commands (`armer`, `--lister`…). File names (e.g. `docs/08-lecons-pieges.md`) are French and stay.

## Way of working (validated by Alexis on 2026-12-04)
Alexis works alone on the repository; this process applies to every feature or code fix.

1. **Branch** from an up-to-date `master`.
2. **Scoping**: short for a small change; design and plan for a real feature.
3. **Work**: test first, one commit per task.
4. **Trial** by Alexis in simulation.
5. **Diff review** by a subagent for any code change that touches the robot, the dispenser or several files, followed by **a single pass** of fixes. Small, safe change: Claude reviews it itself.
6. **PR** (kept even when solo: CI runs there before the code reaches `master`, which the launcher downloads onto the bench PC), stating what was verified and what was not.
7. **Merge** once CI is green **and Alexis has said yes**.
8. **Clean-up**: branch deleted on GitHub and locally, `master` updated.

**Exception**: a documentation fix or a typo goes straight to `master`, with no branch or PR.
This process counts as approval for commits on the working branch; **merging always waits for Alexis's yes**.

## Permanent rule: everything the user sees is in ENGLISH
The product targets an **English-speaking, international audience** (trade-show demos, ViscoTec customers). Alexis talks to Claude in French, but **everything that an end user will read is written in English, for every new feature or change**, without waiting to be asked:
- UI labels, buttons, titles, tooltips (`title`, `aria-label`, `placeholder`), error / warning / confirmation messages, help texts, API messages (`detail`, `msg`), diagnostics, `Lancer-VFR-Robot.bat`, example recipe names, README screenshot text.
- **Free choice (French or English)**: code comments, docstrings, `docs/`, `CLAUDE.md` files, test names, commit messages. Do not translate existing ones.
- Use the glossary above (Workshop, Bench, Bead…) to stay consistent.
- **Pitfall**: some messages are used as a condition in the code (e.g. “robot error”): change the text AND the test / condition together.
- **Before finishing a task**: re-read the diff looking for French strings visible to the user (accents, “le/la/pas/avec/hors…” inside quoted strings, outside comments and docstrings). Tests that assert a text must be updated with it.
- Last check (2026-12-09): no user-visible French string found in `webapp/front/`, `webapp/api/`, `webapp/services/` (analysis of the code, not a read of every screen: dynamic or browser-rendered text can slip through). README, CSS comments, `banc-dosage` consoles, mock-ups and the `CLAUDE.md` files were translated (PR 21).

## Detailed documentation
**Project presentation: [`README.md`](README.md); journal and case studies: [`docs/12-journal-du-projet.md`](docs/12-journal-du-projet.md). See [`docs/README.md`](docs/README.md)** (architecture, Janome protocol incl. M7, observed behaviours, dispenser, path pipeline, API, start-up,
lessons, refactoring recommendations, open points). This file keeps the chronological history of the robot trials.
**Front-end rebuild: progress, roadmap, how to resume → [`docs/superpowers/REPRISE.md`](docs/superpowers/REPRISE.md); trials to run with the real robot → [`docs/superpowers/BANC-A-TESTER.md`](docs/superpowers/BANC-A-TESTER.md).**

## Progress
- ✅ **2026-12-11 — Recipes page: single Open button, video links, folders (simulation only)**: Simulate/Run removed from the cards, ▶ video panel, ⋯ menu (Move to…, Duplicate, Export, Delete), folder chips; `PATCH /api/recettes/{id}/meta` keeps the version and the “tested” status; the folder stays private from the MCP. Details: `docs/superpowers/REPRISE.md`.
- ✅ **2026-12-11 — the MCP works from pictures, text and patterns (PR 29-32, simulation only; nothing tried on the robot)**: `importer_image`, `apercu_recette(zone)` (zoom), `redresser_image` (photo of a flat part straightened to its real size), `ajouter_texte` (same letters as the Workshop's Text tool, font shared in `atelier/police.js`), `transformer_dessin`, `repeter`; a recipe's background picture (`image_fond`) shows in the Workshop, the Live view and the Recipes cards. Accuracy from a photo never measured on a real part. Details: `docs/14-serveur-mcp.md`, `docs/superpowers/REPRISE.md`.
- ✅ **2026-11-30 — real use and finishing touches (simulation; partial robot trials)**: `.bat` launcher + iPad access; layout without overlaps and collapsible panels; readable errors; **Go home**; travel speed in the Bench; calibrated Z taken over by the Workshop; **stylus follow** (Manual); **M7 cut at corners > 110°** after an `FFFF` refusal (main cause found: speed too high); **interface and messages in English**; cleaned-up repository (README, CI, `config.json` untracked). Details and case studies: `docs/12-journal-du-projet.md`; resuming: `docs/superpowers/REPRISE.md`.
- ✅ **Trade-show demo mode (plan 6) delivered in simulation (2026-11-27)**: the Workshop with the table only (stroke = bead, short press = dot, two-step Run, “Area clear” ticked on entry, exit by long press). Left: iPad finishing touches; next idea: flow from stylus pressure. Real trials: `docs/superpowers/BANC-A-TESTER.md`.
- ✅ **Recipes (plan 5) delivered in simulation (2026-11-27)**: JSON storage, Recipes page (cards, Open/Simulate/Run through the Workshop), saving from the Workshop, automatic “tested on the real robot” status. Left: trade-show demo mode, iPad finishing touches.
- ✅ **New front end (plans 0 to 4) delivered in simulation (2026-11-26)**: Bench, Manual, Workshop (drawing, flow profiles as graphs, coloured path), **multi-element execution** (Run / Dry run). Left: **trade-show demo mode**, iPad finishing touches. **No trial with the real robot for this front end at the time** → `docs/superpowers/BANC-A-TESTER.md`.
- ✅ **Complete web app validated on the bench (2026-11-18)**: smooth **M7** continuous path, slow 0/0/0 approach / return, emergency stop + return to 0/0/0, synchronised dispensing
  (short flashes, stop at the estimated arrival), inverted Y (`inverser_y`), start-up page. Details: `docs/`.
- ✅ **Validated on the real hardware**: Relay (D) (address 1), AO 8CH (B) (address 2), plug'n'dose + eco-PEN: dispensing, suck-back, 0-10 V flow modulation.
- ✅ **Janome JR3303N-BC robot over Ethernet**: reads (B0/B1/N0/N1/F1/F2/I0/K0/K1) and the R0 action
  (mechanical initialisation) confirmed on the real robot. See the Ethernet section below.
- 🔶 **COM1 (RS232) paused**: the USB-RS232 adapter was not detected by Windows
  (no FTDI/CH340/CP210/Prolific driver visible). We went through Ethernet instead, which
  works. To be resumed only if COM1 specifically is needed.

## Janome robot over COM1 (paused, kept for reference)

> The link in use is **Ethernet** (section further down), where the M1/M2/M3/M7 moves and JOG are implemented. This section only concerns COM1.

### Source and level of confidence
Protocol taken from the **“JR2000N External Control II (COM)”** manual (JR family, same principle as the JR3000N). **Not yet confirmed for the JR3303N-BC.** If a command answers `e2` (unknown command), it is probably a model difference: ask Alexis for the JR3000N “External Control II (COM)” manual and guess nothing. Annex A (24-byte position format), annexes B and C, the N0/N1/N2, F1/F2, M6/M7 replies are **not known**: the `M*` moves are therefore **not implemented** over COM1.

### Serial link
- Factory COM1 settings: **9600 baud, 8 bits, 1 stop, no parity**. Adjustable in the robot: Administration mode > [COM Setting] > [COM 1 Communication Setting] (9600/19200/38400/57600/115200).
- The manual speaks of a straight cable with RTS/CTS (pins 7/8); our COM1 only has 3 wires (2, 3, 5). **If “No reply”**: first try swapping TxD/RxD (straight vs null-modem cable), then `--rtscts`, then another speed. Change nothing on the robot without Alexis's agreement.
- **CR (0x0D)** terminator. More than **2 s** between two characters = reception error on the robot side.

### Frame
`$` + command + sub-command + data (**uppercase** ASCII hex, fixed width) + `SUM` (2 chars) + `CR`
- `SUM` = low-order byte of the sum of the ASCII codes, from the command to the end of the data.
- Host → robot: **uppercase** letters. Robot → host: **lowercase**.
- Action commands (R0, R2, R3, R8, R9, M*) first get a **temporary reply** (same uppercase letter, no data), then the final reply `r…`/`m…` when the action is finished.
- `r` reply: 4 result chars, `0000` = OK, `FFFF` = error (−1).
- `e` reply: sub-code 0 link error (parity, overrun…), 1 timeout, 2 unknown command, 4 SUM error.
- Reference frames (tested): `$B072`+CR (robot info), `$B173`+CR (status), `$R1000C56`+CR (program 12), `$R1004C5A`+CR (program 76), `$R385`+CR (start).

### Known commands (JR2000N manual)
| Cmd | Role | Data | Status in the code |
|---|---|---|---|
| B0 | Robot info (hardware, software version) | — | ✅ `info()` |
| B1 | Status: mode (2 chars: 0 Teaching, 2 Run, 4 Test Run, 5 Point Run, 6 Admin), sub-mode (2), **start channel** (2: 0 I/O-SYS, **1 COM1**, 2 user), extension (2), program (4), state code (8), power-on time (8), run time (8) | — | ✅ `statut()` |
| B1 state code | 0004 teaching, 000A Run ready, 0088 waiting for start, 0069 running, 00C8 temporary stop, 05C8 stop on operation error, 0908 stop on system error, **110A emergency stop** | | |
| K0 / K1 | Read the I/O by type (0 sysIn, 1 genIn, 2 handIn, 3 sysOut, 4 genOut, 5 handOut, 6 mv, 7 mkv, 8 sysFlag…); K0: **4-char type** (confirmed on real hardware over Ethernet, 2 chars gives `e2`); K1: 4-char type + 8-char number; state 0 = ON, 1 = OFF | | ✅ reading, widths confirmed |
| K2…K9 | Set an output to 1/0, with delay/pulse | | ❌ not implemented |
| R0 | Servos ON | — | ✅ (armed) |
| R1 | Change program | 4-char number | ✅ (armed) |
| R2 | Return to work origin | — | ❌ |
| R3 | **Start** the program | — | ✅ (armed) |
| R4 | Temporary stop | — | ✅ always allowed |
| R8 / R9 | Start a given program / single point | | ❌ |
| M1 / M2 / M3 | PTP / CP line (speed in 0.1 mm/s) / CP arc: position = 56 chars (Righty+XYZR+MT1+MT2, 0.0005 mm/count) | | ✅ validated on the real robot over Ethernet (see results), `aller_a`/`ligne_a`/`arc_par` |
| M4 / M5 / M6 | JOG: M4 starts (axis/direction/level on 2 chars), M5 every 100 ms, the robot cancels the JOG without M5 (~150 ms), M6 stops | | ✅ validated on the real robot on 2026-11-25 (see `docs/02`) |
| N0-N2, I, Q, F, S, T | Positions, info, report levels, errors, data | | ❌ to be documented |
Conditions for **R2/R3/R8/R9 and M\***: robot in **Run (external)** mode, start channel = **COM1**, start not inhibited, and the external outputs [Ready for Start] / [Robot Stopping] driven. If the result is `FFFF`, check this first with `statut`.

### Code already written (robot step)
- `banc/janome.py`: `construire_trame`, `analyser_trame` (checks the SUM), `Janome` class (`info`, `statut`, `lire_entree`, `lire_es`, `brut` on a read-only whitelist, `servos_on`, `changer_programme`, `demarrer`, `arret_temporaire`). **Actions require `mouvements_autorises = True`** (“arm” command in the console); `arret_temporaire` is always allowed.
- `banc/simulation.py`: `FauxJanome` (B0, B1, K1, R0/R1/R3/R4, `e` errors), same principle as `FauxRelayD`.
- `robot_console.py`: console (`info`, `status`, `input`, `io`, `raw`, `arm`, `servos`, `program`, `start`, `stop`), options `--port --baudrate --rtscts --ip --port-tcp --sim --debug --list`. `--ip` uses the Ethernet transport (`JanomeEthernet`) instead of COM1.
- `banc/janome_ethernet.py`: `construire_trame_eth`, `analyser_trame_eth`, `JanomeEthernet` class — same public interface as `Janome`, TCP transport (port 10031) instead of the serial port. See the Ethernet section below for the protocol details.
- `tests/test_janome.py`, `tests/test_janome_ethernet.py`: manual/hardware frames, SUM, simulators, refusal without arming.

### Cautious plan for the real robot
1. `python robot_console.py --list` then `--port COMx --debug`. Type `info` (`$B072`). **Nothing else until it answers.**
2. If no reply: cable (TxD/RxD), `--rtscts`, speed, the robot's COM1 settings, robot powered on in Run mode.
3. `status`: note mode, start channel, state. Write the real values in this file (field widths are those of the JR2000N).
4. `input` / `io` read-only on the generic I/O to validate the decoding.
5. Only then, with Alexis present, robot clear and hand on the emergency stop: `arm`, `program N`, `start` on a **small test program** saved on the pendant (no dispensing, no tip).
6. PC-driven moves (M1/M2/M3): only after obtaining the position format (annex A of the JR3000N manual). Default strategy: **the robot keeps the trajectories** (programs on its pendant), the PC chooses and starts the programs; fine synchronisation of the beads goes through the DB37 I/O (robot output → Relay DI3, CH4 → robot input).

### Additional safety rules (robot)
- No action command without an explicit “arm”; never an action at start-up; never a loop that resends R3 automatically.
- Dispensing and moving: the dispenser is **never** started during an uncontrolled move; on a link error, an `FFFF` reply or a stop state code (05C8, 0908, 110A): relays open + `arret_temporaire`.
- The robot's emergency stop is never bypassed from the software.
- 0 V of the 24 V supply connected to the robot's I/O ground (never the +24 V) for the DB37.

## Janome robot over Ethernet (LAN) — ✅ works, confirmed on real hardware
Used because the USB-RS232 adapter (COM1) was not detected by Windows (no
FTDI/CH340/CP210/Prolific device in Device Manager). Robot connected directly to the PC by
Ethernet cable (robot LAN port). Protocol confirmed by sending `R0` for real (mechanical
initialisation observed on the real robot) — not a deduction, a successful trial.

### Network configuration (checked)
- Robot IP: **192.168.200.180**, mask **255.255.255.0** (read on the pendant).
- PC with a static IP in the same subnet before talking to the robot:
  `netsh interface ip set address name="Ethernet" static 192.168.200.250 255.255.255.0`
  (**administrator** prompt; go back to DHCP with `... dhcp` afterwards).
- Mandatory settings on the pendant (otherwise the robot answers nothing, not even ping):
  1. `MODE` → **External Run Mode**
  2. `MODE` → Administration → Administration Settings Mode → **Start Channel** → **Ethernet**

### Ethernet frame (different from COM1, confirmed on hardware)
No `$` / SUM / CR as in RS232. Instead:
`length (4 bytes, big-endian, WHOLE frame including these 4 bytes)` + `fixed identifier 0x03 0x03`
+ `ASCII data (cmd + sub_cmd + data, as in COM1)`.
Verified example: `R0` → request `00 00 00 08 03 03 52 30` (= length 8, id, “R0”); temporary reply
`...03 03 52 30` (echo “R0”) then final reply `...03 03 72 30 30 30 30 30` (= “r0” + “0000” = OK).
Same ASCII command set, same `e0/e1/e2/e4` error codes, same temporary+final reply principle for
actions as COM1 — only the framing changes. Implemented in `banc/janome_ethernet.py`
(`construire_trame_eth`, `analyser_trame_eth`, `JanomeEthernet` class, same public interface as
`Janome`). Simulator: `FauxJanomeEthernet` in `banc/simulation.py`.

### TCP ports
- **10031**: external control port, to be used (`PORT_CONTROLE` in `banc/janome_ethernet.py`).
- **10030**: seen open in a scan but **never to be used** — probably reserved for the official Janome software
  (JR C-Points II) according to an unverified source; `JanomeEthernet` raises an
  exception if you try to connect to it.

### Commands confirmed working over Ethernet (tested for reading, + R0 as an action)
`B0`, `B1`, `N0`, `N1`, `F1`, `F2`, `I0`, `K0` (type on **4 hex chars**, not 2 — also fixed in
the COM1 driver since it is the same ASCII protocol), `K1` (4-char type + 8-char number), `R0`.
`R1` too (see the 2026-11-14 results). `R4` answers `e2`.
R3 and M1/M2/M3/M7 validated afterwards (see the results below). Not tested: R2 (same
`mouvements_autorises` guards as COM1; Alexis present, robot clear, hand on the emergency stop).

### B1: confirmed layout (“mode 04” open point resolved)
B1 data: `mode(2) sub-mode(2) channel(2) extension(2) program(4) state(8) …`. Observed:
`02 00 04 00 0001 00000008` = mode **02 Run (external)**, channel **04 = Ethernet**, program **1**,
state **00000008 = standby**. Before `R0`: state `00000002` (waiting for init). The “mode 04” seen before
was actually the channel (old decoding shifted, fixed in `decoder_b1`). The other state codes (00000028 temporary stop,
00000029 running, 00001100 emergency stop…) come from the documentation, not yet seen on the robot.

### Results of the 2026-11-14 session (real hardware)
- `R0` → `r00000`: OK, state 2 → 8.
- **`R1`**: **single** reply `r1` + program (4 hex), **no temporary reply** (`R10001` → `r10001`).
  `changer_programme` therefore uses `_requete`. `R10064` (program 100 “2 points”): **no
  reply** (neither `r1` nor `e_`); program 1 currently selected. Cause not elucidated.
- **R4 ✅ confirmed during a move** (program 12, sent 4.5 s after R3): single reply
  `r40000` (no temporary), state `00000028` (temporary stop), position frozen mid-path
  (X 82.44 / Y 175.03 / Z 36.06). The final R3 reply is **not** sent during the pause
  (no `FFFF` received in 30 s). At rest, R4 answers `e2` (normal: valid only
  while moving). Handled in `JanomeEthernet.arret_temporaire()` (sent without a lock during an action).
- **Resuming with R3 after R4**: the robot answers **`r30000` twice** (no uppercase `R3` echo
  as on a cold start), the state goes back to `00000008` in ~1 s and `N0` returns to 0.
  Cautious interpretation: `demarrer()` accepts the whole thing (the “temporary” check only looks at
  the `R/r` letter). **Seen visually: the robot did NOT resume its path, it went straight back
  to its initial position.** So after an R4, `R3` = abandon the cycle and
  return to the start (contrary to what NotebookLM said: “resume where interrupted”).
  For the web app: R4 = a stop that cancels the bead; do not promise a resume.
- **`N0` ✅ confirmed**: 0 everywhere just after init, then after a move
  `…00039062 0002F12A 0001 3E8E…` = X 116.785 / Y 96.405 / Z 40.775 mm, pendant: +117/+96/+41.
  Scale **0.0005 mm/count** (signed 32 bits) validated for X, Y, Z. R not verified (stayed at 0).
- **Only one TCP connection at a time** on port 10031: a 2nd connection is refused
  (WinError 10061). No B1/N0 tracking from a 2nd client while an `R3` blocks the 1st.
  Tracking during a move must be done on the same connection (thread + lock,
  or non-blocking R3).
- **R1 is intermittent / slow**: `R10001` answered `r10001` immediately once, then stayed
  silent in other trials (timeout 5 s and 15 s). `R10064` never answered, but B1 then
  showed program 100 (0064): the selection may have been applied late, or made at
  the pendant — not elucidated.
- **R3 ✅ confirmed** on program 12 (standby, program selected at the pendant): `R3` → temporary
  echo `R3`, then `r30000` (OK) after **11.2 s** (= duration of the program); state back to
  `00000008`. `N0` = 0 before and after (the program returns to its start point; N0 was non-zero
  only during a pause mid-path). An earlier trial (program 100) had
  stopped in `00000028` (temporary stop), cause not elucidated.

- **R3 refusal = immediate `r3FFFF`** (without an `R3` acknowledgement) when the conditions are not met.
  Seen with B1 mode `01` (instead of `02` until then), standby, program 12, Ethernet channel.
  The driver now handles this case immediately (before: infinite wait). Cause of mode `01` to be
  elucidated at the pendant; as long as B1 does not return mode `02`, R3 is refused.

- **R4: late reply.** On R3 of program 12, R4 sent at t=4.5 s → `r40000` received at t=10.4 s
  (≈ 6 s later); the robot then stays paused (`00000028`) and does NOT send the final
  R3 reply. The driver declares the action interrupted 2 s after the `r40000` (`DELAI_APRES_R4`).
  Stop seen visually (“it stopped”); to be validated later: R4 is perhaps not
  instantaneous (the robot might finish a segment) → the dispenser must be cut right away on the PC side,
  without waiting for the robot. Leaving the pause: R3 → the robot returns to its start point (~1 s).
- **M1 ✅ validated** (2026-11-14, robot in standby, mode 02, start N0 = 0/0/0): frame
  `M1` + `00000001`(Righty) + X + Y + Z + R + MT1 + MT2, each coordinate in 8 signed hex,
  **0.0005 mm/count** (e.g. X=5 mm → `00002710`). Reply: acknowledgement `M1` then `m10000` in ~0.3 s.
  `N0` read back = requested position: (5,0,0), (5,5,0), (5,5,5) and return (0,0,0) exact.
  **R not confirmed**: R=5° requested, `N0` returns R=0 (R axis inactive on this setup, or different
  field/unit) → do not rely on R until verified. M1 speed: not adjustable
  with this frame (robot speed). **M2/M3: see below (validated on 2026-11-18).**

- **M2 ✅ and M3 ✅ validated** (2026-11-18, after a robot restart + `R0`, standby, mode 02).
  Format supplied by NotebookLM, verified (lengths 66/126, SUMs of its examples recomputed) then tested:
  - **M2** (CP line): `M2` + speed(4 hex, 0.1 mm/s step: 10 mm/s = `0064`) + position(56 chars,
    same encoding as M1, MT1=MT2=0). Reply: acknowledgement `M2` then `m20000`.
    (0,0,0)→(10,0,0) at 10 mm/s: **1.2 s**, exact position; return likewise.
  - **M3** (CP arc): `M3` + speed1(4) + intermediate point position(56) + speed2(4) +
    end position(56). Start point = current position. Reply: acknowledgement `M3` then `m30000`.
    Half circle (0,0)→via (5,5)→(10,0) at 10 mm/s: **1.8 s** (≈ arc length 15.7 mm; a 10 mm
    line would have taken 1.0 s), exact arrival. The intermediate point must be near the middle of the arc
    (otherwise error 22 “CP Speed Over” on the robot side, not encountered).
  - The speed is therefore respected (consistent durations). Moves tested only small,
    in the XY plane at Z=0, R=0. Driver: `JanomeEthernet.ligne_a(x,y,z,vitesse_mm_s)` and
    `arc_par(milieu, fin, vitesse_mm_s)`.
  - After a **robot restart**: ping can take a while to come back, B1 goes back to
    `00000002` (waiting for init); redo `R0` after putting External Run Mode + Start Channel back.

### JOG M4/M5/M6 ✅ validated (2026-11-25, branch `feature/config-jog-calibration`)
M4 frame: `M4` + `00` + axis(2: 00 X, 01 Y, 02 Z) + direction(2: 00 +, 01 −) + level(2: 00/01/02) + 56 zeros; reply `m40000`. An old format (axis on 1 char) worked for X only
(Y/Z → `m4FFFE`). Watchdog: stop 260-360 ms after the last M5; N0 readable during JOG; M6 without JOG answers `0000`. Levels 0/1/2 ≈ 5-6 / 7 / 47 mm/s.
Directions: X+ = table moves back, Y+ = right, Z+ = down. Details: `docs/02`, `docs/03`.

### Unreliable sources met during this research (for the record)
Two texts “found online” turned out to be answers from general-purpose AIs (clear signs:
citation numbers pasted in the middle of the text, then a follow-up such as “would you like a code
example?”) and not manual excerpts — their claims about the frame format and the ports
were false or unverifiable, tested and rejected before moving on. A third text,
this time from NotebookLM **querying the real PDF of the manual**, turned out to be right once the detail
of the length encoding was corrected (it said “data length”, actually length of the whole
frame). Remember: a general-purpose AI answer about a hardware protocol is not a source, a RAG
tool on the real document can be one but its precise numeric details must still be
checked by a real test before being considered established — exactly what was just done here.

### Commands listed over Ethernet but **not implemented, not tested**
Seen in one of the texts (origin: NotebookLM on the manual, so probably real, but not yet
verified one by one): `R2/R5/R7/R8/R9`, `K2-K9`/`KA`/`KB` (drive
outputs — could include the dispenser), `S*/SA-SE/S7/SH/SI` (point/program editing), `J0-J4`,
`F8` (**change the robot IP** — never call without absolute certainty, risk of losing access),
`T3` (**remote restart** — same, caution). Do not implement without checking each
individually in reading / minimal effect, with Alexis present for the actions.

## Step 1 (finished): Relay (D) alone + a lamp
Reference wiring: 24 V supply → Relay `V+/V−`; +24 V via emergency stop → `COM1`; `NO1` → receiver; button `DI1`↔`DGND`; USB-RS485 `A/B/GND` → Relay `A/B/GND`.

### Running
```bash
pip install -r requirements.txt
python relay_console.py --list              # find the COM port of the RS485 adapter
python relay_console.py --port COM5         # real module
python relay_console.py --sim               # without hardware
python robot_console.py --port COM3 --debug # real robot (read-only until armed)
python robot_console.py --sim               # simulated robot
python -m pytest -q                         # tests (no hardware)
```

## Code architecture
```
banc/
  modbus_rtu.py   home-made Modbus RTU client on pyserial (CRC, FC01/02/03/05/06, errors in English)
  relay_d.py      Waveshare Relay (D) driver: relays, inputs, flash, modes
  ao_b.py         Waveshare AO 8CH (B) driver: 0-10 V outputs
  janome.py          COM1 client of the Janome robot ($…SUM CR frames), read-only + armed actions
  janome_ethernet.py Ethernet client of the Janome robot (length+0x0303+ASCII frame, port 10031),
                     same public interface as janome.py, actions armed likewise
  simulation.py      FauxRelayD, FauxJanome, FauxJanomeEthernet, FauxAoB: fake ports/sockets that
                     decode the real frames
relay_console.py  interactive Relay console (state, watch, on/off, flash, lamp, modes)
robot_console.py  Janome robot console (info, status, I/O, then actions after “arm”),
                  `--port` (COM1) or `--ip` (Ethernet)
tests/            pytest against the simulator
```
(Tree of `banc-dosage/`; the web app is described in `webapp/CLAUDE.md`.)
Principles:
- **A single `ModbusRTU` object per port**, shared by all modules on the bus (internal lock).
- **Every hardware driver has a simulator**, at the serial-port level, to develop and test without hardware. All new code must run with `--sim`.
- No `minimalmodbus`: the Relay (D) uses non-standard FC05 values (0x5500, flash durations).
- Minimal dependencies: `pyserial`, `pytest`. Ask before adding any.
- Python 3.10+, type annotations, short functions, error messages that say what to check (wiring, address, speed).

## Hardware of the complete system
> Since 2026-11-30 the controller in use is the **EC200 2.0**; the wiring and the blinking-fault rule below describe the **old plug'n'dose** (see `docs/04-doseur.md` and `docs/10-points-ouverts.md`).

| Item | Link | Address / port |
|---|---|---|
| Waveshare **Modbus RTU Relay (D)** (8 × 10 A relays + 8 × 5-36 V NPN/PNP inputs) | RS485 | Modbus **1** |
| Waveshare **Modbus RTU Analog Output 8CH (B)** (8 × 0-10 V, 12 bits) | RS485, same bus | Modbus **2** (to be set, ships as 1) |
| USB → RS485 adapter (FTDI) | “Modbus” COM port | 9600 8N1 by default |
| Waveshare USB to RS232/485 adapter (FT232RNL), in RS232 | “robot” COM port → COM1 of the Janome | **Paused**: adapter not detected by Windows; link never established |
| Janome JR3303N-BC robot | **Ethernet** (TCP 10031); DB37 I/O (I/O-SYS) optional, not wired | Dedicated mains supply |
| plug'n'dose old model + eco-PEN | Wires to Relay and AO | 24 V 3 A supply |
| Potentiometer + series resistor + PC/Manual switch | Green wire (setpoint) | Manual demo mode |

### Target I/O assignment
| I/O | Connected to | Function |
|---|---|---|
| CH1 (NO1) | plug'n'dose **white** | Start dispensing |
| CH2 (NO2) | plug'n'dose **brown** | Anti-drip suck-back |
| CH4 (NO4) | Robot input (DB37) | “Dispensing finished” |
| CH5-8 | free | Lamp, light column… |
| DI2 | plug'n'dose **pink** | Fault (**blinks at 0.5 s**) |
| DI3 | Robot output (DB37) | “In position, dispense” |
| AO5 (AO module) | plug'n'dose **green** | 0-10 V flow (`AO_DEBIT = 5`) |
| AGND | plug'n'dose **grey** | Setpoint reference |
During step 1, the lamp is on CH1 (`LAMPE = 1` in `relay_console.py`).

## Modbus registers — Relay (D) (Waveshare wiki, protocol V2, verified)
| Address | Content | Values | FC |
|---|---|---|---|
| 0x0000-0x0007 | Relays CH1-CH8 | 0xFF00 ON, 0x0000 OFF, 0x5500 toggle | 01, 05, 0F |
| 0x00FF | All relays | same | 05 |
| 0x0200-0x0207 | Flash ON CH1-CH8 | duration = value × 100 ms (max 0x7FFF) | 05 |
| 0x0400-0x0407 | Flash OFF CH1-CH8 | same | 05 |
| 0x0000-0x0007 | Inputs DI1-DI8 | bits | 02 |
| 0x1000-0x1007 | Mode CH1-CH8 | 0 normal, 1 link, 2 toggle, 3 edge | 03, 06, 10 |
| 0x2000 | UART | high byte parity, low byte speed (0x01 = 9600, 0x05 = 115200) | 03, 06 |
| 0x4000 | Modbus address | 1-255 | 03, 06 |
| 0x8000 | Software version | value / 100 | 03 |
Reference frames: `01 05 00 00 FF 00 8C 3A` (CH1 ON), `01 01 00 00 00 08 3D CC` (read relays), `01 02 00 00 00 08 79 CC` (read inputs). The tests check these CRCs.

## Modbus registers — Analog Output 8CH (B)
A channel is written with FC06 at address 0x0000 + (channel − 1), value in **mV** (0-10000): works on the real hardware. Modbus address at 0x4000, address 2.

## Safety rules — non-negotiable in the code
1. **At start-up and on exit** (including exceptions, Ctrl+C): all relays open, setpoint at 0 V.
2. **Dispensing (CH1) and suck-back (CH2) never closed at the same time**: interlock in the driver, not only in the interface.
3. **Dispensing always in `flash_on`** (duration handled by the module): a PC crash must never leave the dispenser running.
4. Minimum pause between the end of dispensing and suck-back: 20 ms (eco-PEN XS 180), 30 ms (300/330/450), 70 ms (600/700).
5. Suck-back always **shorter** than dispensing (risk of running dry, stator destroyed).
6. **Blinking fault** (old plug'n'dose): read DI2 every 100-200 ms; several state changes in ~1.5 s = fault → stop everything immediately.
7. The hardware emergency stop cuts the +24 V of the relay COMs: the software is never the only safety.
8. Never change the Modbus address or speed of a module without an explicit request (risk of losing communication).

## Roadmap
1. ✅ Modbus client + Relay (D) + simulator + console + tests.
2. ✅ Relay, AO 8CH, dispenser and flow modulation validated on the hardware.
3. ✅ Janome robot over Ethernet: read, R0, R1, R3, R4, M1/M2/M3/M7, JOG validated.
4. ✅ Web app (continuous path, stop, return to 0/0/0, synchronised dispensing) validated on the bench on 2026-11-18. 🔶 DI2 fault, suck-back and the CH1/CH2 interlock: **simulation only**. Then the **front-end rebuild**: steps and state in `docs/superpowers/REPRISE.md`.
5. Coming up: see `docs/superpowers/PLAN-REFONTE-ET-VERIFICATION.md` (robot trials first, list in `docs/superpowers/BANC-A-TESTER.md`).

## Open points
- Robot (COM1, paused): the protocol comes from the JR2000N manual; obtain the JR3000N “External Control II (COM)” manual (annexes A, B, C, N/M/F formats) and “External Control I (I/O-SYS)” (DB37 pinout, NPN/PNP) if this route is resumed. USB-RS232 adapter not detected by Windows for now.
- Robot (Ethernet): R1 intermittent (not elucidated); R2 never tested; K2-K9/S*/F8/T3 listed by a third-party source but never tested: do not use them without individual verification. Up-to-date list: `docs/10-points-ouverts.md`.
- Operation of the robot without the pendant (emergency-stop loop).
