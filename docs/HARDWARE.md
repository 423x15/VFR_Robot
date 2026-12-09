# Hardware and wiring

What you need, and how it is connected, to run this software with a **real dispenser and a real robot**.
(Without hardware the whole application runs in simulation: see the README.)

> **Licence reminder.** The code is source-available: running it with real equipment requires the author's prior written permission (see [`LICENSE`](../LICENSE)).
> This document describes the author's own bench; it is not a licence to use the software on yours.
>
> **Safety.** The software never replaces a hardware emergency stop or a risk assessment of your installation.
> Wire everything with the power off, keep the area clear and a hand on the robot's emergency stop for every move.

## 1. What is on the bench

| # | Item | Role | Link to the PC |
|---|---|---|---|
| 1 | **PC** running Windows (Python 3.10+) | Runs the web app; serves the browser / iPad | — |
| 2 | **Janome JR3303N-BC** table-top robot, with its pendant (teach box) | Moves the dispensing needle | Ethernet (TCP port 10031) |
| 3 | **ViscoTec preeflow eco-PEN** dispenser with its **EC200 2.0** controller | Dispenses; flow set by a 0-10 V input | Wires to items 4 and 5 |
| 4 | **Waveshare Modbus RTU Relay (D)** — 8 relays (10 A) + 8 inputs (5-36 V) | Start dispensing, suck-back, read the fault signal | RS485 (Modbus address **1**) |
| 5 | **Waveshare Modbus RTU Analog Output 8CH (B)** — 8 × 0-10 V, 12 bit | Flow setpoint (channel **AO5**) | RS485, same bus (Modbus address **2**) |
| 6 | **USB → RS485 adapter** (Waveshare USB TO RS485, CH343 chip) | Bridges the PC to the Modbus bus | USB |
| 7 | **24 V DC power supply, 3 A** | Powers items 3, 4, 5 | Mains |
| 8 | **Emergency stop** (normally-closed contact) | Cuts the +24 V of the relay contacts | In series, see §4 |
| 9 | Ethernet cable (RJ45) | PC ↔ robot LAN port | — |
| 10 | *(Optional)* tablet (iPad + stylus) | Draws on the table in the browser | Same network as the PC |
| 11 | *(Optional)* potentiometer + series resistor + PC/Manual switch | Manual flow knob for demos | On the setpoint wire |
| 12 | *(Optional)* DB37 I/O link robot ↔ relay | Fine synchronisation of beads | Not required to run programs over Ethernet |

Not included here: the dispensed material and its cartridge/tank, the nozzle (needle), the fixture holding the part, and the tubing.
Part numbers, suppliers and prices are not listed: use the product families above and check each datasheet.

**To confirm with the vendors before buying** (not verified by this project): whether your Janome robot needs any option or licence to accept external control over Ethernet, and which controller / eco-PEN size matches your material.

## 2. Overview

```mermaid
flowchart LR
  PC["PC (Windows)"]
  PC -- "USB" --> ADP["USB-RS485 adapter"]
  ADP -- "RS485 A/B/GND" --> RELAY["Relay (D) — Modbus 1"]
  ADP -- "RS485 A/B/GND" --> AO["Analog Output 8CH (B) — Modbus 2"]
  PC -- "Ethernet, TCP 10031" --> ROBOT["Janome JR3303N-BC"]
  PSU["24 V / 3 A"] --> RELAY
  PSU --> AO
  PSU --> EC["EC200 2.0 + eco-PEN"]
  PSU -- "+24 V via E-stop" --> COM["Relay COM1 / COM2"]
  RELAY -- "CH1: dispense / CH2: suck-back" --> EC
  AO -- "AO5: 0-10 V flow" --> EC
  EC -- "fault output" --> RELAY
```

The PC talks to the relay and the analogue module over one two-wire RS485 bus, to the dispenser controller through wires (relay contacts and a 0-10 V level), and to the robot over Ethernet.
One 24 V supply with a **common 0 V** powers the dispenser side; the robot has its own mains supply.

## 3. Power (24 V)

| Destination | +24 V | 0 V |
|---|---|---|
| Relay (D) | `V+` | `V−` (GND) |
| Analog Output 8CH (B) | `7-36 V` terminal | `GND` (a single GND terminal, shared with the RS485 bus) |
| Dispenser controller | its +24 V wire (see §6) | its 0 V wire (see §6) |
| Relay contacts CH1 and CH2 | +24 V **through the emergency stop** to `COM1` and `COM2` | — |
| Relay inputs (DI) | — | input `COM` tied to 0 V (PNP signals) |

The 0 V is the common reference: relay `GND`, analogue module `GND` **and** `AGND`, controller 0 V.
If the optional DB37 link to the robot is wired, connect this 0 V to the robot's I/O ground — **never the +24 V**.
Check polarity with a multimeter before connecting the modules.

## 4. Emergency stop

The hardware emergency stop is in series between the +24 V and the relay `COM1` / `COM2` terminals.
When it opens, no dispense or suck-back order can reach the controller, whatever the software does. The software is never the only safety.
The robot has its **own** emergency stop (pendant / controller); the software never bypasses it.

## 5. PC ↔ relay and analogue module (USB-RS485)

One RS485 bus, 9600 baud, 8 data bits, no parity, 1 stop bit. Both modules are connected **in parallel** on the same A and B wires.

| USB-RS485 adapter | Relay (D) | Analog Output 8CH (B) |
|---|---|---|
| `A` | `A` | `A` |
| `B` | `B` | `B` |
| `GND` | `GND` | `GND` (already the 24 V 0 V) |

| Module | Modbus address | What the PC does |
|---|---|---|
| Relay (D) | **1** | closes / opens CH1-CH8; closes a relay for a set time (“flash”); reads inputs DI1-DI8 |
| Analog Output 8CH (B) | **2** (factory default is 1: change it once, with this module alone on the bus) | writes each channel in millivolts, 0-10000 (5000 = 5 V) |

If nothing answers, swap `A` and `B` first. Never change a module's address or speed without a reason: the PC would lose it.
On Windows the adapter appears as a COM port (Device Manager › Ports); the number can change with the USB socket. The start-up page of the app lists the ports.

## 6. Dispenser controller wiring

The controller has a small number of wires, each with one function. **The wire colours depend on the controller model:** the EC200 2.0 uses different colours from the older plug'n'dose, and the same colour can mean a different function. Do not mix the two tables, and check the colours against the manual delivered with your controller before powering anything. The manual says that unused (“reserved”) wires must stay unconnected, or the controller can be damaged.

### Functions and where they connect

| Function | Connects to |
|---|---|
| +24 V supply | 24 V supply `+` |
| 0 V | 24 V supply `−` **and** `AGND` of the analogue module |
| Dispense (start) | Relay `NO1` (CH1) |
| Suck-back | Relay `NO2` (CH2) |
| Fault output | Relay input `DI2` |
| Flow setpoint, 0-10 V | Analogue module `AO5` |

### Wire colours by model

| Function | Older plug'n'dose | EC200 2.0 (per its manual) |
|---|---|---|
| +24 V | yellow | white/red |
| 0 V | grey | white/green |
| Dispense | white | yellow |
| Suck-back | brown | grey |
| Flow setpoint 0-10 V | green | black |
| Fault | pink (output, **blinks** every 0.5 s on a fault) | blue (output, **high level** = error) |
| Error reset | not used | red |
| Reserved — do not connect | none (all six used) | white, violet, brown, green |

Warning: on the 2.0 the **yellow** wire is the *dispense* input, whereas on the older model yellow is the **+24 V**. A mistake here is serious.

### Controller settings

- **Set the controller to the “Analog input Voltage” mode**, otherwise the 0-10 V setpoint has no effect.
- The controller performs its own suck-back at the end of each dose (about 250 ms). A new dispense must not start during it; the software enforces a delay (setting `suckback_t_r_s`).
- The external start signal on the EC200 2.0 must be wider than about 20 ms (90 ms if its confirmation output is not read).
- The relay works in steps of 100 ms: the shortest timed dose is 0.1 s.
- The fault output of the **EC200 2.0 is a level, not a blink**, and the software's fault detection (written for the blinking old model) is **not validated** for it: do not rely on it as a safety.
- The voltage-to-flow relation is not calibrated in this project: calibrate it with a scale for your material.

## 7. Relay (D) terminal map

| Terminal | Connected to | Function |
|---|---|---|
| `V+`, `V−` | 24 V supply | module power |
| `A`, `B` | RS485 bus | PC link |
| `COM1` | +24 V via emergency stop | feeds contact 1 |
| `NO1` | controller, dispense wire | CH1: dispense order |
| `COM2` | +24 V via emergency stop | feeds contact 2 |
| `NO2` | controller, suck-back wire | CH2: suck-back order |
| `NO4` | robot input (DB37) | CH4: “dispensing finished” *(optional)* |
| CH5-CH8 | free | lamp, light column… |
| `DI2` | controller, fault wire | fault reading |
| `DI3` | robot output (DB37) | “in position, dispense” *(optional)* |
| input `COM` | 0 V | reference of PNP inputs |

When the PC closes CH1, the contact sends +24 V to the dispense wire and the dispenser runs; when it opens CH1, it stops. CH2 works the same way for suck-back.

## 8. Analog Output 8CH (B) terminal map

| Terminal | Connected to | Function |
|---|---|---|
| `7-36 V` | 24 V `+` | module power |
| `GND` (single) | 24 V `−` | power and RS485 reference |
| `A`, `B` | RS485 bus | PC link |
| `AO5` | controller, setpoint wire | flow setpoint, 0-10 V |
| `AGND` | controller 0 V | setpoint reference |
| other channels | free | future use |

Tie `AGND` and the controller's 0 V to the same 0 V point of the supply: the motor current flows through the supply, not through the thin AO wire.
For a manual demo, a potentiometer with a series resistor and a PC/Manual switch can replace the AO on the setpoint wire.

## 9. Robot (Janome JR3303N-BC) over Ethernet

A direct Ethernet cable runs from the PC to the robot's **LAN** port. The robot keeps its own mains supply and its pendant. The RS232 COM1 port is not used.

**Network.** Put the PC and the robot in the same subnet, with a fixed IP on the PC (Wi-Fi networks must be avoided). Example from the author's bench:

| Item | Value |
|---|---|
| Robot IP (read on the pendant) | `192.168.200.180`, mask `255.255.255.0` |
| PC IP (fixed, administrator prompt) | `netsh interface ip set address name="Ethernet" static 192.168.200.250 255.255.255.0` (back to DHCP: `... dhcp`) |
| Control TCP port | **10031** (never 10030, reserved for the official Janome software) |

**Settings on the pendant** (otherwise the robot answers nothing, not even a ping):
1. `MODE` → **External Run Mode**;
2. `MODE` → Administration → Administration Settings Mode → **Start Channel = Ethernet**.

Only **one** TCP connection at a time is accepted on port 10031: close any other client (another console, the vendor software) before starting the app.

**Optional DB37 link.** Robot output → relay `DI3`, relay `CH4` → a robot input, for fine synchronisation of beads. Pinout and NPN/PNP type are in the robot's “External Control I (I/O-SYS)” manual. It is not needed for the PC to run programs over Ethernet.

## 10. Before every power-up

- [ ] 24 V polarity checked with a multimeter before connecting the modules
- [ ] 0 V common: relay, analogue module (`GND` and `AGND`), controller 0 V
- [ ] `COM1` and `COM2` receive +24 V **through the emergency stop**
- [ ] Dispense wire on `NO1`, suck-back wire on `NO2`, not swapped
- [ ] Fault wire on `DI2`, setpoint wire on `AO5`; reserved wires not connected
- [ ] `A` and `B` connected on both modules; addresses 1 and 2
- [ ] Controller set to “Analog input Voltage”
- [ ] Dispenser filled with material (**never dispense dry**: the stator would be destroyed)
- [ ] Robot: area clear, emergency stop within reach, pendant in External Run Mode

## 11. If something does not answer

| Symptom | Likely cause | Check |
|---|---|---|
| No COM port for the RS485 adapter | cable, USB socket or driver | Device Manager › Ports; try another USB socket |
| The relay does not answer | no 24 V, `A`/`B` swapped, wrong COM port or address | module power, swap `A`/`B`, test with `banc-dosage/relay_console.py` |
| The relay switches but the dispenser does not run | no +24 V on `COM1`/`COM2` (emergency stop open), dispense wire not on `NO1` | multimeter between `COM1` and 0 V |
| No voltage on `AO5` | module not reachable at address 2, value outside 0-10000 mV, `AGND` not connected | write 5000 mV and measure between `AO5` and `AGND` |
| The flow does not change | setpoint wire not on `AO5`, switch on “Manual”, controller not in “Analog input Voltage” mode | the switch, the wire, the controller mode |
| Permanent fault on `DI2` | the controller reports an error | stop dispensing; check the material and the motor cable |
| The robot does not answer | wrong IP, PC not in the same subnet, cable, pendant mode | cable on the LAN port, RJ45 lights, `ping` the robot IP, External Run Mode + Start Channel Ethernet |

Detailed protocol notes (Modbus registers, Janome frames) are in the other documents of this folder (in French).
