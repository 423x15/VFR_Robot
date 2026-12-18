[← Back to the README](../README.md)


# Case study: setting up a dispensing job without programming the robot

**In short.** Creating a dispensing recipe on a 3-axis robot usually means teaching points one by one on the teach pendant, then going back and forth between trials and corrections, with one piece of software for the robot and another for the dispenser. I built a web app that drives both from a single interface, on a computer: you import a photo or the 3D model of the part, draw the bead on it (at scale, it comes out at the right size), and the resulting recipe is close to right on the first try. Parameters are easy to change, and an MCP server lets you describe the recipe to an AI assistant. It drives a real Janome robot and a ViscoTec dispenser. Rescoll, an engineering consultancy specialised in bonding among other things, tried it in simulation and estimates that creating a path is **5 to 10 times faster**. I developed it as a volunteer for ViscoTec France.

### The problem
The end customer wants to dispense in production. They first work it out with their engineering or R&D department, then receive one integrator for the robot and another for the dispenser: two pieces of software, two interfaces. They can already talk to each other a little: the robot, once configured, can send a "start dosing" signal to the dispenser. But it is not practical: you go through a remote control or software that is unpleasant to use, with few features. You need to know how to program both, and a wrong Z means redoing the recipe. According to Rescoll, they are not aware of a solution this simple to use.

![Today, two impractical pieces of software; with VFR Robot, one interface links the operator, the AI assistant, the robot and the dispenser](img/schema-architecture-en.svg)

### The case
Rescoll had to apply a bead of adhesive around the neck of perfume bottles, for a crate of 30 bottles arranged 5 x 6.

Their method: measure the bottle neck circle from three points to get its size, turn it into a DXF, convert that into a program, place the bottle under the needle and set the Z. At the slightest offset (bead too far inside, or squashed), the program has to be reworked and tried again.

![One bottle seen from above, the crate of 30 bottles in 5 x 6, and the back-and-forth loop](img/schema-cas-rescoll-en.svg)

The DXF makes it easy to repeat the circle over the 30 positions. What costs time is everything else: the Z is not necessarily the same from one bottle to the next, and every correction is one more round trip. It was by thinking back on this case that they saw the value of the tool: trials and corrections are still needed, but each round trip is shorter.

![Teach-pendant programming today, versus a recipe created from a computer with VFR Robot](img/schema-probleme-en.svg)

### What I built
- **From a computer**: import photos of the parts to dispense on (at scale, a bead drawn on them comes out at the right size) and their 3D models, with beads drawn directly on top. This is what gives a recipe that is close to right on the first try.
- **Parameters that are easy to change**: correcting a trial means changing a value, not reworking a program.
- **An MCP server**: the operator describes the need to an AI assistant, which prepares the recipe. The AI does not drive the robot: the operator reviews it in simulation or in a dry run, then starts it themselves.
- Computed trajectory and flow modulated during the move.
- A safety layer (explicit arming, watchdogs, a hardware emergency stop that is never bypassed), hardware simulators, and more than 1,500 tests.

### What Rescoll says
The team tried the application in simulation in December 2026. They see a tool for feasibility studies and rapid prototyping, usable without knowing how to program or touching the pendant. Their estimate, given orally and not timed: creating a path would be **5 to 10 times faster**. Their example: a circle takes about 5 minutes today, under 20 seconds with the app. At project scale, they estimate that the dispensing trial run for their customer, which took roughly several weeks, could be done in several days.

### Where it stands
- Validated on the real robot: drawing and dispensing, flow profiles, STL import, a recipe prepared by the AI, and photo import: bead drawn over the photo of the part, then a satisfactory dispense (the photo being at scale, the bead comes out at the right size).
- Not done yet: volume calibration with a scale (the deposited quantity has not yet been checked by weighing), and support for robots other than the Janome. This is the next step.

### What's next: ways to turn it into a product
These ideas were discussed with Rescoll in December 2026. **Nothing is built and nothing is committed**: they will first be shown in simulation.
- **Engineering and R&D departments first**: feasibility and rapid prototyping, which is what the tool already does. The gain is in creating the recipe.
- **Then production**, on the customer's own robot and dispenser: sensors and a camera to spot a dispensing anomaly and trace it back to the batch concerned, and recipes tracked per project and versioned.
- **Starting condition**: working with robots other than the Janome, which is not the case today.
