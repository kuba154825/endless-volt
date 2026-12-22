# Status and handoff

**Read this first after any context reset. Then open the reference images in `.tmp/ref/`, tell the user in a few lines what is already done, and only then carry on.**

## References (`.tmp/ref/`)
- `01`-`08`: the look the user wants on Ultra. Copy only light, shaders and mood, never that game's map, car, name or UI.
- `11`, `12`: the sports car and cockpit the user asked for as inspiration for the Halden R6.
- `09`, `10`: our own v1.0 (forest chase view, cockpit). They show what to beat.

What 01-08 have: forest closing over the road, ferns/flowers/bushes/boulders up to the kerb, dark stained wet asphalt with mirror puddles, fallen leaves, stone kerbs, long steel guardrails, yellow-on-black chevrons, sun shafts through the canopy, contact shadows, warm low-key grade, paint reflecting real trees, water beads, motion blur, cable-stayed bridge, craggy snow peaks, mist over a lake.

## User rules
- Graphics first. Interior work comes at the very end. Optimisation comes after the look, target 30+ fps on Ultra.
- About 60% dense forest, 40% other Earth biomes. **No forests on other planets.**
- Surfaces must never be one flat colour: real grain, wear, fatigue, dust.
- Do not keep re-running Blender or rendering previews. Batch changes, patch small things in code, check in the game.
- Keep commands short.

## Done (all committed)
v1.0: headless Blender pipeline, Volt GT car, EV powertrain and physics, endless road, seasons, weather, wipers, five planets, audio, UI, autodrive, photo mode.
v2 graphics overhaul: 60 % forest with undergrowth, cliffs, kerbs and rails, cable-stayed bridge, photo-style ground, cascaded shadows, sun shafts, AO, live light probe, puddle reflections, motion blur, film grade, foliage pre-pass, frame pacing, cabin seams closed, 5.6 s first start. 34 tests pass. README, DECISIONS and `screenshots/` are current.

Second car (Dec 23): Halden R6 petrol coupé, default car, own engine physics with tests, flat-six sound, ivory dials with real needles, driver's hands, aged leather/plastic/metal/cloth cabin for both cars. 47 tests pass.

## Open
- **Not on the live site yet**: hands, Halden R6 and the new cabin. Needs the user's OK to deploy and push.
- The engine sound was checked by measurement only (pitch, level, no clipping), never by ear.
- The long accelerated soak (`npm run soak`) has not been repeated since the overhaul: the user stopped it. Run it only when they agree.
- The old 75 s autodrive stall was never reproduced. Likely cause (traffic moving once per frame under time-warp) is fixed; unconfirmed in the full game.
- First start is 5.6 s, target was 5 s. High averages 51 fps at 1080p in dense forest, target was 60.

## Live site
https://endless-volt.vercel.app (Vercel project `endless-volt`, team `j116596491s-projects`). Not linked to GitHub: a push does not deploy. To update: `npm run build`, then `npx vercel link --cwd dist --project endless-volt --yes` and `npx vercel deploy --cwd dist --prod --yes`. Link writes a token to `dist/.env.local`; delete it afterwards. Source: private repo `kuba154825/endless-volt`.
