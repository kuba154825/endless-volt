# Decisions

- **Headless Blender.** The MCP add-on refuses background mode because timers never fire there. `blender/launcher.py` subclasses its server, keeps the main thread alive and runs queued commands on it. The add-on itself is untouched.
- **Car body.** Bicubic B-spline surfaces from an authored control net, cut into panels with booleans, then exact surface normals projected back. That keeps reflections clean across real gaps.
- **Road never crosses itself.** Its heading stays within about 64° of one axis. That makes nearest-road lookup fast and safe forever; the price is no hairpins.
- **One height function** for physics and terrain mesh, so wheels never float or sink.
- **Seasonal foliage is continuous.** Each leaf card carries a drop threshold and is tinted in the shader, instead of separate models per season, so seasons can blend.
- **60 % forest on Earth, none elsewhere.** Biomes follow a fixed 20-cell cycle, 12 of them forest. Nyx has scattered glowing plants only.
- **Woodland roads stay damp** in the visuals even in clear weather. Grip still follows the actual weather.
- **Undergrowth, impostors and shadow casters** are separate instance lists, culled every frame. Shadow cascades use lighter models than the view.
- **Foliage depth pre-pass** so each leaf pixel is lit once. This and the culling took Ultra from 49 to about 28 ms.
- **Ambient light is a live probe** of the surroundings, so forests are dark and green inside, and paint and puddles reflect real trees.
- **Frame queue is limited to two.** Heavy scenes then slow down evenly instead of stuttering.
- **KTX2 encoding** uses the `ktx2-encoder` npm package, so no native tools are needed.
- **Low-gravity worlds** use grippier tyres and scaled springs to stay controllable.
- **Kerbs are visual.** The wheels do not feel them; that keeps driving calm.
- **Autodrive never overtakes** traffic; it follows at a safe gap.
