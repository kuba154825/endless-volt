import * as THREE from 'three';

/**
 * Live light probe: one cube face of the real surroundings per frame, prefiltered after each full turn.
 * It is both the ambient light (dark and green under trees) and what paint and puddles reflect.
 */
export class Probe {
  private readonly cube: THREE.WebGLCubeRenderTarget; private readonly cams: THREE.PerspectiveCamera[] = []; private readonly pm: THREE.PMREMGenerator; private env: [THREE.WebGLRenderTarget | null, THREE.WebGLRenderTarget | null] = [null, null]; private face = 0; texture: THREE.Texture | null = null;
  constructor(private readonly r: THREE.WebGLRenderer, size: number) {
    this.cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false }); this.pm = new THREE.PMREMGenerator(r);
    const cc = new THREE.CubeCamera(0.3, 9000, this.cube); cc.coordinateSystem = r.coordinateSystem; cc.updateCoordinateSystem(); for (const c of cc.children) this.cams.push(c as THREE.PerspectiveCamera);
  }
  reset(): void { this.face = 0; this.texture = null; }
  /** Render `faces` more faces; returns true when a new environment is ready. */
  update(scene: THREE.Scene, at: THREE.Vector3, faces: number, before: () => void, after: () => void): boolean {
    const r = this.r, prev = r.getRenderTarget(), auto = r.shadowMap.autoUpdate; let done = false; before(); r.shadowMap.autoUpdate = false;
    for (let i = 0; i < faces; i++) { const c = this.cams[this.face]!; c.position.copy(at); c.updateMatrixWorld(true); r.setRenderTarget(this.cube, this.face); r.clear(); r.render(scene, c); if (++this.face >= 6) { this.face = 0; done = true; } }
    r.shadowMap.autoUpdate = auto; after(); r.setRenderTarget(prev);
    if (done) { const [a, b] = this.env, t = this.pm.fromCubemap(this.cube.texture, b as unknown as THREE.WebGLCubeRenderTarget); this.env = [t, a]; this.texture = t.texture; }
    return done;
  }
}
