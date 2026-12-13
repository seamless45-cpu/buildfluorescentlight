# How the lamps work, and what the simulator does about it

Lumen's lamp model is a game abstraction: it never claims to be a circuit simulator. But the
behaviour a player sees and hears is taken from how real fluorescent gear works, and the numbers
in `src/game/physics.ts` are the measured ones rather than invented ones. This is where they come
from, what they make the simulation do, and what was deliberately left out.

## The components, and what each one is for

| Part | What it does | Modelled as |
| --- | --- | --- |
| **Tube** | A low-pressure mercury-argon (or krypton) discharge at about 0.4 % mercury by mass, whose 254 nm ultraviolet output excites a phosphor coating to visible light. | A lamp part with a rated arc voltage and current, a fill type, a phosphor, an age and a start count. |
| **Phosphor** | Halophosphate (the old, cheaper, slightly green coating) or triphosphor (the narrow-band rare-earth coating that made 3000-6500 K lamps possible). Decays with hours and with heat. | Lumen depreciation per phosphor type; the colour comes from the lamp's tint. |
| **Cathodes** | Coiled tungsten wire coated with barium/strontium/calcium oxides. The coating supplies electrons thermionically at about 800-1100 °C; it is consumed every time the lamp starts. | Two independent electrodes with their own remaining emitter, heated by the ballast. |
| **Mercury** | Sets the discharge's efficiency. Pressure is set by the *coldest* spot on the tube, and it only reaches its design value at about 40 °C. | `warm` state: a cold tube makes a fraction of its output, and striates. |
| **Magnetic ballast (choke)** | A series inductor. Without it the arc is a negative resistance and would destroy itself; the choke's reactance sets the current. It also supplies the strike pulse when the starter opens. | Rated current per lamp, at 88 % efficiency; 100 Hz ripple; the inductive kick. |
| **Electronic ballast** | Switches the lamp at 20-60 kHz so the arc never extinguishes, with a preheat and ignition sequence under control. Runs the lamp at the same current with less loss. | No ripple, 3.2 W loss, preheat time per start type, and a much lower per-start emitter cost. |
| **Glow starter** | A small argon-filled bulb with a bimetal strip. Mains strikes a glow discharge across the strip, it heats and closes, the cathodes preheat; it cools and opens, and the choke's collapsing current strikes the lamp. | Contact cycle, cathode preheat, strike pulse, and a modest extra chance of a failed strike per cycle. |
| **Electronic / thermal starter** | Times the preheat and delivers one correctly shaped strike, with no repetition. | One attempt, always at the right cathode temperature. |
| **Holder and terminal block** | The contacts. A missing block or holder is an open circuit. | A reported fault that gates the supply. |

## Where the numbers come from

- **Arc volts and amps.** A 4 ft 36 W T8 runs at 103 V and 0.43 A (`L 36 W/840` data sheet);
  4 ft T12 and T5 lamps have their own tabulated values. Voltage is a property of arc length and
  fill, which is why current, not watts, is what a ballast is rated in. The current is set by the
  ballast; the volts follow the lamp.
- **Ballast.** A 36 W T8 choke on 230 V 50 Hz measures 1.097 H with 36.8 Ω of copper and
  dissipates 5.5 W (Giangrandi's measurements), so the ballast is 88 % efficient and the lamp sees
  about 137 V of the supply. That is why a magnetic choke cannot be swapped between lamp lengths:
  the volts do not balance.
- **Strike.** The choke gives V = L·di/dt. A glow starter's contacts open in microseconds, so even
  0.43 A through 1 H produces several hundred volts, and real preheat circuits reach 600-1000 V
  peaks. Programmed-start electronic gear delivers a defined 1.6 kV peak after its preheat.
- **Cathode heating.** Preheat and rapid-start circuits power each filament at about 3.6 V and
  0.36 A, which puts the coil around 850-1000 °C. Below about 700 °C the lamp is in glow mode, not
  thermionic emission, and the cathode fall across the electrode is over 100 V rather than 10-15 V.
- **Emitter loss.** Sputtering removes the oxide coating during every start, fastest while the
  discharge is in glow mode. A programmed or preheat start, with the cathodes already hot, costs
  a fraction of an instant start's cold strike; that is the whole reason instant-start gear has a
  reputation for eating lamps, and why the model charges per start rather than only per hour.
- **Hum.** Magnetostriction makes the core expand twice per mains cycle, so the noise is at twice
  mains (100 Hz on a 50 Hz supply) with a harmonic series set by the distorted lamp current. A
  fresh choke hums; a delaminated one buzzes, with more energy in the odd harmonics.
- **Flicker.** A magnetic ballast's light falls to near zero at every current zero crossing and is
  restruck by the rising mains voltage. A worn lamp's higher reignition voltage deepens the dip,
  which is what makes a tired tube look like it is breathing.

## What the simulation does with it

`LampSim` in `src/game/power.ts` steps each lamp at 60 Hz. The phases are the real ones: glow
(starter discharge), preheat (cathodes heating, no arc), flash (the contact opened and the arc did
not hold), spread (the arc propagating from the electrodes along the tube), run (mercury warming
up), and lockout (protected gear refusing to keep trying a spent lamp).

Per step it computes, from the physics module:

- **Per-cathode emitter left**, from the lamp's hours *and* its start count, with a small fixed
  asymmetry between the two ends. This is why one end can fail before the other.
- **Glow mode at a spent cathode.** Once an end has no emitter, the discharge there reverts to a
  glow discharge: a dim orange bead around the coil, a violet haze in the gas, no arc down the
  tube. It is drawn separately from the hot-cathode glow and only for the ends that have actually
  failed, so a worn tube goes dark with a small glow at one end rather than turning orange.
- **Rectification.** One spent cathode means the lamp conducts on alternate half-cycles, so its
  light falls at mains frequency rather than twice mains: violent flicker, alternating with
  darkness. Two means no arc.
- **Ripple.** Worn gear and old lamps deepen the 100 Hz modulation, up to 60 %.
- **Lumen depreciation** from hours plus the dead phosphor in the blackened end bands, and a
  warmer, dimmer start while the mercury vapour pressure builds.
- **Emitter spent per ignition**, charged to the lamp's persisted `starts` count, at a rate that
  depends on the start method: instant start is the expensive one.

The shader draws the consequences: the arc's lit fraction, its striations in a cold tube, the
ashen band around each electrode (a deposit inside the glass, so it can only ever darken), the
cathode's own incandescence, and the glow-mode bead.

## Choices and omissions

- The circuit is a graph of game signals, not a netlist. There is no node-voltage solver, no
  impedance network and no thermal model of the room; fits are judged from ratings.
- The lamp is stepped, not integrated at mains frequency, so the ripple and the rectification are
  reconstructed waveforms at the right frequency rather than solved.
- Phosphor decay is treated as a single exponential, not as the two-component (fast plus slow)
  decay a real triphosphor shows.
- Amalgam lamps, dimming below about 20 % (where a real arc loses stability), and cold-cathode
  lamps are not modelled.
- Fitting a lamp wrong is reported rather than simulated to destruction: nothing in the game
  breaks a tube by overdriving it, which is what would happen to a real one.
