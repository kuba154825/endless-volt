# Endless Volt

An endless, relaxing drive in a petrol sports car or an electric grand tourer. Opens straight into the car: no menus, no goals, no fail state. Everything runs in the browser on WebGL 2.

![Bridge View](screenshots/bridge.jpg)


```
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
npm test           # physics, world, autodrive and collision tests
```

Use a browser with hardware acceleration. On PCs with two graphics chips, make sure the browser uses the fast one: the settings panel shows which chip is active.

## Controls

| Key | Action | Key | Action |
|---|---|---|---|
| W A S D / arrows | Drive | R | Back on the road, tank or battery full |
| C | Camera | F | Autodrive |
| V | Wipers | L | Lights |
| B | Tour / Sport (petrol), regeneration level (electric) | T | Time of day |
| N | Weather | E | Engine or energy panel |
| P | Photo mode | H | Hide display |
| Esc | Settings | Mouse | Look around, wheel zooms |

Gamepads (standard mapping) and touch work too: on touch screens the left half steers and the right half is throttle (up) and brake (down). Photo mode moves with W A S D, Q, E and Shift; Enter saves the image.

The address always contains the seed, so copying it shares the exact road.

## Cars

- **Halden R6** (default): rear-engined petrol coupé, 3.0 l twin-turbo flat six, about 300 kW, seven-speed dual-clutch gearbox, all-wheel drive. 0-100 km/h in 3.8 s, 309 km/h, 6.6 l/100 km at a steady 100 km/h.
- **Volt GT**: electric grand tourer, 220 kW, 80 kWh.

Change car in Settings, Car; the page reloads and you carry on at the same place. `?car=r6` or `?car=volt` in the address does the same.

## World

Earth is about 60 % dense forest; meadows, alpine valleys, highlands and desert share the rest. Bridges, tunnels and lakes are placed by the road generator. Mars, the Moon, Titan and Nyx change gravity, air density, grip, sky, terrain, weather and sound.

## Quality presets

Mean frame time while driving through forest at 1920×1080 on a GeForce RTX 3050:

| Preset | Mean | About |
|---|---|---|
| Low | 7.8 ms | 128 fps |
| Medium | 14.0 ms | 71 fps |
| High | 19.6 ms | 51 fps |
| Ultra | 27.5 ms | 36 fps |

The heaviest known place (autumn forest facing a low sun, `node tools/heavy.mjs`) runs at 31-37 ms on Ultra.

"Adaptive sharpness" lowers the internal resolution when a scene is too heavy. `node tools/profile.mjs` repeats the measurement.

## Architecture

- `src/physics`: battery, motor, powertrain (`powertrain.ts` electric, `engine.ts` petrol, one interface in `drivetrain.ts`), tyres and rigid body. Both cars are described in `src/config/cars.ts`. No rendering code. Fixed 120 Hz step.
- `src/world`: seeded noise, clothoid road (`road.ts`), landforms and biomes, terrain carving (`terrain.ts`), chunk builder (`build.ts`) and the worker pool that streams chunks around a floating origin (`world.ts`). Physics and rendering read the same height functions.
- `src/render`: atmosphere and clouds (`sky.ts`), shared shader code (`shared.ts`), ground, road and water (`surfaces.ts`), all plants and props (`props.ts`), windscreen water (`windshield.ts`), aged cabin materials (`cabin.ts`), instrument faces (`dials.ts`), the driver's hands (`driver.ts`), light probe (`probe.ts`) and the post pipeline (`post.ts`).
- `src/game`: loop, climate, cameras, autodrive, traffic, input, settings. `src/audio`: fully synthesised sound. `src/ui`: HUD and panels.

A frame: three shadow cascades, one light-probe face every other frame, foliage depth pre-pass, lit scene with 4× MSAA, ambient occlusion, sun shafts marched through the shadow maps, motion blur (the car stays sharp), bloom, metered exposure, film grade.

## Battery model

A 96s46p pack (about 80 kWh) as an equivalent circuit: open-circuit voltage from a state-of-charge curve, series resistance that depends on charge and temperature, and two RC pairs for sag and recovery. Current comes from the requested power,

`I = (Voc − √(Voc² − 4·R·P)) / 2R`

with the RC voltages included in `Voc`; impossible requests stop at the maximum-power point. Charge is tracked by coulomb counting only. The motor has constant torque to about 75 km/h, constant power to about 155 km/h, then field weakening, with copper, iron, windage, inverter and gearbox losses. Lift-off and brake-pedal regeneration are limited by charge, temperature, grip and speed. All constants live in `src/config/vehicle.ts`.

Tested: 14.6 kWh/100 km at 100 km/h, 19.7 at 130 km/h, 0-100 km/h in 5.4 s, energy balance within about 0.2 %.

## Engine model

Full-load torque curve, friction and pumping torque, and fuel from a Willans line (indicated work at constant efficiency). The gearbox is a slipping clutch at launch and between gears, locked otherwise, so the engine's inertia is felt through the wheels in every gear. Trailing throttle cuts the fuel. Oil and water temperatures are simple first-order approximations.

## Rebuilding the assets

All models and textures are original and generated by the scripts in `blender/scripts` (Blender 5.x).

```
blender --background --python blender/launcher.py    # headless Blender MCP server on port 9876
```

Through MCP, or with `blender --background --python <script>`, run in this order: `bake_tiles.py`, `leaf_atlas.py`, `ground_tiles.py`, `scenery.py`, `car_build.py`, `r6_build.py`, `driver.py`. The cabin textures come from plain Python: `python blender/scripts/cabin_tiles.py`. Then `npm run assets` compresses everything (Meshopt, KTX2) into `public/assets`. `car_renders.py` makes the review renders.

`node tools/run-shots.mjs <list.json> <folder>` captures screenshots of chosen states, `npm run soak` runs a long accelerated autodrive on the production build.
