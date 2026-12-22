import * as THREE from 'three';

const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const mesh = new THREE.Mesh(geo);
mesh.frustumCulled = false;
export const FSQ_VERT = 'varying vec2 vUv;void main(){vUv=position.xy*.5+.5;gl_Position=vec4(position.xy,1.,1.);}';

/** Draw a full-screen pass. */
export function pass(r: THREE.WebGLRenderer, m: THREE.Material, target: THREE.WebGLRenderTarget | null): void {
  const prev = r.getRenderTarget(), auto = r.autoClear;
  r.autoClear = false;
  r.setRenderTarget(target);
  mesh.material = m;
  r.render(mesh, cam);
  r.setRenderTarget(prev);
  r.autoClear = auto;
}
export function shader(frag: string, uniforms: Record<string, THREE.IUniform>, extra: Partial<THREE.ShaderMaterialParameters> = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ vertexShader: FSQ_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
}
