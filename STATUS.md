# Status and handoff

**Read this first after any context reset. Then open the reference images in `.tmp/ref/`, tell the user in a few lines what is already done, and only then carry on.**

## References (`.tmp/ref/`)
- `01`-`08`: the look the user wants on Ultra. Copy only light, shaders and mood, never that game's map, car, name or UI.
- `09`, `10`: our own v1.0 (forest chase view, cockpit). They show what to beat.

What 01-08 have: forest closing over the road, ferns/flowers/bushes/boulders up to the kerb, dark stained wet asphalt with mirror puddles, fallen leaves, stone kerbs, long steel guardrails, yellow-on-black chevrons, sun shafts through the canopy, contact shadows, warm low-key grade, paint reflecting real trees, water beads, motion blur, cable-stayed bridge, craggy snow peaks, mist over a lake.

## User rules
- Graphics first. Interior work comes at the very end. Optimisation comes after the look, target 30+ fps on Ultra.
- About 60% dense forest, 40% other Earth biomes. **No forests on other planets.**
- Do not keep re-running Blender or rendering previews. Batch changes, patch small things in code, check in the game.
- Keep commands short.

## Done in v1.0 (all committed)
Headless Blender MCP pipeline, Volt GT car with interior and LODs, scenery kit, EV powertrain and vehicle physics (27 tests pass), endless road with bridges/tunnels/lakes, worker streaming, seasons, weather, windscreen rain and wipers, five planets, audio, UI, autodrive, photo mode, optional traffic. 30 simulated minutes of autodrive: no gaps, no leak.

## Open
- Graphics overhaul (in progress, see `git log`).
- Interior: gaps beside the vents, headliner tint, overall cabin light.
- Autodrive once stood still for about 75 s in a soak with traffic; cause not found yet (`tools/soak.mjs` now logs it).
- README.md, DECISIONS.md, final screenshots, performance pass, full soak on every planet.
