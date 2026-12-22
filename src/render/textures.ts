import * as THREE from 'three';

function hash(x: number, y: number, s: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(s, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
/** Tileable gradient noise with `per` cells across the unit square. */
function tnoise(x: number, y: number, per: number, s: number): number {
  const fx0 = x * per, fy0 = y * per, ix = Math.floor(fx0), iy = Math.floor(fy0), fx = fx0 - ix, fy = fy0 - iy;
  const g = (i: number, j: number, dx: number, dy: number) => {
    const a = hash((ix + i) % per, (iy + j) % per, s) * 6.2831853;
    return Math.cos(a) * dx + Math.sin(a) * dy;
  };
  const u = fade(fx), v = fade(fy);
  const a = g(0, 0, fx, fy), b = g(1, 0, fx - 1, fy), c = g(0, 1, fx, fy - 1), d = g(1, 1, fx - 1, fy - 1);
  return (a + (b - a) * u + (c + (d - c) * u - a - (b - a) * u) * v) * 1.4;
}
const tfbm = (x: number, y: number, per: number, oct: number, s: number) => {
  let v = 0, a = 1, n = 0;
  for (let i = 0; i < oct; i++) { v += a * tnoise(x, y, per << i, s + i); n += a; a *= 0.55; }
  return v / n;
};
function tcell(x: number, y: number, per: number, s: number): number {
  const fx = x * per, fy = y * per, ix = Math.floor(fx), iy = Math.floor(fy);
  let d1 = 9;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = (ix + i + per) % per, cy = (iy + j + per) % per;
    const dx = ix + i + hash(cx, cy, s) - fx, dy = iy + j + hash(cx, cy, s + 9) - fy;
    d1 = Math.min(d1, dx * dx + dy * dy);
  }
  return Math.min(1, Math.sqrt(d1));
}

/** R fbm, G cells, B fine grain, A second fbm */
export function makeNoiseTextures(): { noise: THREE.DataTexture; detail: THREE.DataTexture } {
  const N = 256, a = new Uint8Array(N * N * 4), h1 = new Float32Array(N * N), h2 = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i / N, y = j / N, k = j * N + i;
    const f = tfbm(x, y, 4, 5, 11) * 0.5 + 0.5, c = tcell(x, y, 40, 5), f2 = tfbm(x, y, 8, 4, 31) * 0.5 + 0.5;
    const gr = hash(i, j, 77);
    a[k * 4] = f * 255; a[k * 4 + 1] = c * 255; a[k * 4 + 2] = gr * 255; a[k * 4 + 3] = f2 * 255;
    h1[k] = Math.min(1, c * 1.3) * 0.8 + gr * 0.1;
    h2[k] = tfbm(x, y, 16, 4, 51);
  }
  const d = new Uint8Array(N * N * 4);
  const w = (v: number) => (v + N) % N;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = (j * N + i) * 4;
    const at = (h: Float32Array, x: number, y: number) => h[w(y) * N + w(x)]!;
    d[k] = 128 + (at(h1, i - 1, j) - at(h1, i + 1, j)) * 127; d[k + 1] = 128 + (at(h1, i, j - 1) - at(h1, i, j + 1)) * 127;
    d[k + 2] = 128 + (at(h2, i - 1, j) - at(h2, i + 1, j)) * 420; d[k + 3] = 128 + (at(h2, i, j - 1) - at(h2, i, j + 1)) * 420;
  }
  const mk = (data: Uint8Array) => {
    const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
    return t;
  };
  return { noise: mk(a), detail: mk(d) };
}

/** 3D cloud noise: R perlin-worley base, G worley detail. */
export function makeCloudVolume(): THREE.Data3DTexture {
  const N = 48, a = new Uint8Array(N * N * N * 2);
  const w3 = (x: number, y: number, z: number, per: number, s: number) => {
    const fx = x * per, fy = y * per, fz = z * per, ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    let d = 9;
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const a1 = (ix + i + per) % per, b1 = (iy + j + per) % per, c1 = ((iz + k + per) % per) * 57 + s;
      const dx = ix + i + hash(a1, b1, c1) - fx, dy = iy + j + hash(a1, b1, c1 + 3001) - fy, dz = iz + k + hash(a1, b1, c1 + 6007) - fz;
      d = Math.min(d, dx * dx + dy * dy + dz * dz);
    }
    return 1 - Math.min(1, Math.sqrt(d));
  };
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, w = z / N, k = (z * N * N + y * N + x) * 2;
    a[k] = 255 * Math.min(1, 0.62 * w3(u, v, w, 4, 1) + 0.38 * w3(u, v, w, 8, 2));
    a[k + 1] = 255 * w3(u, v, w, 12, 3);
  }
  const t = new THREE.Data3DTexture(a, N, N, N);
  t.format = THREE.RGFormat; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}
