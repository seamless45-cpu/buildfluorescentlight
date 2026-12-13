# Lumen

First-person fluorescent lighting sandbox built with Vite, React, TypeScript and Three.js. The circuit graph, component ratings and ignition behaviors are game abstractions. They are not electrical instructions or calibrated engineering measurements.

## Running

Run `npm install`, then `npm run dev`. A WebGL 2 browser is required. For production, serve the entire `dist` directory from `npm run build`, including the maps and carry sprites. Run `npx tsc --noEmit` and `npx tsx --test tests/*.test.ts` for static and simulation checks.

## Publishing

[Open Lumen on GitHub Pages](https://seamless45-cpu.github.io/buildfluorescentlight/). Pages serves the root of `main` as static files. It cannot compile TypeScript or JSX.

- Edit `src/index.html` and the files in `src/`, not the generated root `index.html`.
- Run `npm run build` before committing changes. It creates `dist/` for standalone hosting and refreshes the root `index.html` for Pages. Commit that page with the source changes. It uses the existing `public/` folder, so no duplicate textures or `dist/` files need to be committed.
- Use `npm run preview` to test `dist/`, or serve the repository root with a static server to check the Pages version. Keep asset URLs relative so either version works in a project subdirectory.

## Getting started

- Drag to turn or use L for mouse lock. Walk with WASD or the joystick. Hold Shift to run, C to crouch, Space to jump or Z to zoom.
- Use 1 through 8 or open the backpack with Tab. Picking an item never mounts it. Click to preview, rotate with R or X/Y/Z, then click to mount. E uses the center crosshair. Arrow keys and the wheel adjust offsets. T toggles the grid, B fine increments, V free placement.
- Each gear type starts differently: glow starters flicker and may need several strikes, electronic starters and programmed-start ballasts preheat once, instant-start gear lights at once. Tubes start dim and brighten as they warm. Use Circuits > Test lights to watch a restart.
- Try a single T8 batten from Fixtures. Fit a matching magnetic choke, glow starter and tube by clicking the housing with each part. Dimmable electronic gear does not accept a separate starter. The empty sandbox has no existing circuits.
- Place a virtual source and control. Carry a cable and select endpoints, placing intermediate anchors on any surface. Use a clip, conduit or junction along the route. Enter finishes an unconnected run. Click a switch to operate it, or a dimmer to adjust it. P opens circuit diagnostics.
- Stow with Q, pick up with G, inspect with F, and open housings with O. In inspection, drag to rotate, Shift-drag to pan, scroll to zoom, or select individual parts. H opens the field guide. Ctrl+Z undoes a world change.
- Worlds are stored in browser local storage. Use the world name at the top left to open, create or export worlds. Export before clearing browser data. Settings include render resolution, accelerated aging, a reduced-flashing option and an optional bloom pass, which is off by default.

## Structure

`src/game` holds the serializable world, signal graph, compatibility checks, tool transforms, session state and the lamp model. `components.ts` is the catalogue of real parts, and it is the only source of them: tubes, magnetic and electronic ballasts, starters, holders and terminal blocks from Philips, Osram, Sylvania, General Electric, Narva, Tridonic, Helvar, BJB and Vossloh-Schwabe, each with the nameplate figures and lineage (rated hours, starts, maintenance) that drive its behaviour in `catalog.ts`. A housing's own metalwork — holder shell, bracket, reflector, starter base — stays as generic subassemblies, because those ship with the fitting and carry no maker's name. `LampSim` in `power.ts` is a per-lamp state machine: starter glow, cathode preheat, strike attempts, arc spread, warm-up, and end-of-life behaviour, each depending on the ballast and starter fitted. It is seeded per lamp, so tests are deterministic.

The lamp is modelled from the real thing rather than from an arcade version of it. `physics.ts` holds the measured quantities (arc volts and amps per lamp type, cathode heating, the strike pulse of a 1.1 H choke, the 100 Hz ripple of a magnetic ballast, emitter lost per start by each starting method, lumen depreciation) and `power.ts` derives behaviour from them. `docs/fluorescent-physics.md` records where each number comes from, what it makes the simulation do, and what is deliberately left out.

Sound is a Web Audio graph, not a set of audio elements: `audio.ts` decodes the samples in `public/sounds`, places each cue with a panner and a distance lowpass, sends it to a generated convolution room, and synthesises the ballast's hum live from the same ripple harmonics the light model uses, so a choke that buzzes in the picture buzzes in the head. `node scripts/sounds.mjs` rebuilds the samples (48 kHz, loudness-matched, loops rendered seamless).

`src/engine` builds each object and its replaceable subassemblies procedurally. Rendering notes:

- The discharge is drawn along each tube in its shader (`shading.ts`): lit fraction growing from the electrodes, orange cathode glow, striations in a cold tube, and end blackening with age. A cathode that has lost its emitter shows a small glow-mode bead at the coil instead, which is the only light a tube that can no longer strike gives off.
- Six nearest fixtures light the scene directly as line emitters. All other lamps contribute through a shared, approximate one-bounce irradiance volume.
- The scene renders in linear HDR. A single post pass adds contact shading, then a soft-shoulder tone curve, and a separate bright-pass/blur chain adds bloom around over-range pixels. Bloom is a settings toggle and off by default; when it is off the pass samples a black texture, so the tone curve and the rest of the picture are identical either way. Exposure adapts to the light level around the player with a fast cone term and a slower rod term, not one exponential.
- Closed fixtures are merged to a few draws each, and all building and furniture geometry is merged per material. The unmerged originals are kept only for picking.
- Resolution scales down automatically when frames run long and recovers when there is headroom. Picking runs at 30 Hz. Idle frames are paced.

`src/ui` contains the play HUD, independent model viewer, catalog, saves and test controls.

The start image is a cached render of the initial workshop from this engine. It is only displayed during first-load shader preparation, never as the world during play. The glove and quick-access artwork are 2D assets; installed, previewed and inspected parts are 3D geometry.

## Materials

The environment uses modified CC0 textures from [Poly Haven](https://polyhaven.com/license): `concrete_floor_damaged_01`, `hangar_concrete_floor`, `concrete_block_wall_03`, `concrete_wall_009`, `painted_metal_shutter`, `box_profile_metal_sheet`, `whitewashed_brick` and `wood_table_worn`. UI icons are from Lucide. Inter is distributed via Fontsource.