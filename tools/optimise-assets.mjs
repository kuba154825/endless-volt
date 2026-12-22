// Compress raw Blender exports: Meshopt geometry (KHR_mesh_quantization + EXT_meshopt_compression) and KTX2/Basis textures.
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRTextureBasisu } from '@gltf-transform/extensions';
import { dedup, prune, reorder, quantize, weld, listTextureSlots } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { encodeToKTX2 } from 'ktx2-encoder';
import sharp from 'sharp';
import { readdirSync, mkdirSync, statSync } from 'node:fs';
import { copyFileSync } from 'node:fs';

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
mkdirSync('public/assets', { recursive: true }); mkdirSync('public/basis', { recursive: true });
for (const f of ['basis_transcoder.js', 'basis_transcoder.wasm']) copyFileSync(`node_modules/three/examples/jsm/libs/basis/${f}`, `public/basis/${f}`);
const only = process.argv.slice(2);
const decode = async b => { const { data, info } = await sharp(Buffer.from(b)).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { width: info.width, height: info.height, data: new Uint8Array(data) }; };
if (!only.length || only.includes('foliage')) {
  const data = await encodeToKTX2(new Uint8Array(await sharp('blender/textures/foliage.png').png().toBuffer()), { isUASTC: false, qualityLevel: 230, compressionLevel: 2, generateMipmap: true, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, isKTX2File: true, imageDecoder: decode });
  (await import('node:fs')).writeFileSync('public/assets/foliage.ktx2', data); console.log('foliage.ktx2', (data.length / 1024) | 0, 'KB');
}
if (!only.length || only.includes('ground')) await Promise.all(['forest', 'moss', 'meadow', 'rock', 'asphalt', 'dirt'].map(async n => {
  for (const k of ['c', 'n']) {
    const png = new Uint8Array(await sharp(`blender/textures/ground/${n}_${k}.png`).ensureAlpha().png().toBuffer());
    const data = await encodeToKTX2(png, k === 'c' ? { isUASTC: false, qualityLevel: 200, compressionLevel: 2, generateMipmap: true, isPerceptual: true, isSetKTX2SRGBTransferFunc: true, isKTX2File: true, imageDecoder: decode } : { isUASTC: false, qualityLevel: 235, compressionLevel: 2, generateMipmap: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, isKTX2File: true, imageDecoder: decode });
    mkdirSync('public/assets/ground', { recursive: true }); (await import('node:fs')).writeFileSync(`public/assets/ground/${n}_${k}.ktx2`, data); console.log('ground', n, k, (data.length / 1024) | 0, 'KB');
  }
}));
if (!only.length || only.includes('cabin')) await Promise.all(['leather', 'worn', 'perf', 'plastic', 'brushed', 'suede', 'carpet', 'gloss', 'cloth'].map(async n => {
  const fs = await import('node:fs'); fs.mkdirSync('public/assets/cabin', { recursive: true });
  for (const k of ['c', 'n']) {
    const png = new Uint8Array(await sharp(`blender/textures/cabin/${n}_${k}.png`).ensureAlpha().png().toBuffer()), colour = k === 'c';
    const data = await encodeToKTX2(png, { isUASTC: false, qualityLevel: colour ? 160 : 220, compressionLevel: 2, generateMipmap: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, isKTX2File: true, imageDecoder: decode });
    fs.writeFileSync(`public/assets/cabin/${n}_${k}.ktx2`, data); console.log('cabin', n, k, (data.length / 1024) | 0, 'KB');
  }
}));
for (const f of readdirSync('.tmp/raw').filter(f => f.endsWith('.glb') && (!only.length || only.some(o => f.startsWith(o))))) {
  const doc = await io.read(`.tmp/raw/${f}`);
  if (/_lod[12]/.test(f)) for (const t of doc.getRoot().listTextures()) t.dispose();
  await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE, PropertyType.MESH] }), weld(), prune({ keepAttributes: !/_lod[12]/.test(f), keepExtras: true }));
  let ktx = false;
  for (const t of doc.getRoot().listTextures()) {
    const slots = listTextureSlots(t).join(), colour = /baseColor|emissive/.test(slots), normal = /normal/i.test(slots);
    const img = sharp(Buffer.from(t.getImage())).ensureAlpha(), meta = await img.metadata();
    const max = /ao_atlas|r6_ao/.test(t.getName() + t.getURI()) ? 2048 : 1024, w = Math.min(max, meta.width), h = Math.min(max, meta.height);
    const buf = await img.resize(w, h).png().toBuffer();
    const data = await encodeToKTX2(new Uint8Array(buf), {
      isUASTC: normal, enableRDO: normal, rdoQualityLevel: 1.5, qualityLevel: 190, compressionLevel: 2, needSupercompression: normal, generateMipmap: true, isNormalMap: normal,
      isPerceptual: colour, isSetKTX2SRGBTransferFunc: colour, isKTX2File: true,
      imageDecoder: decode,
    });
    t.setImage(data).setMimeType('image/ktx2'); ktx = true;
  }
  if (ktx) doc.createExtension(KHRTextureBasisu).setRequired(true);
  await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize({ pattern: /^(car_lod0|r6_lod0|driver)/.test(f) ? /^(NORMAL|TANGENT|TEXCOORD|COLOR)/ : /.*/, quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 14 }));
  const { EXTMeshoptCompression } = await import('@gltf-transform/extensions');
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(`public/assets/${f}`, doc);
  console.log(f, (statSync(`.tmp/raw/${f}`).size / 1024) | 0, 'KB ->', (statSync(`public/assets/${f}`).size / 1024) | 0, 'KB', doc.getRoot().listTextures().map(t => `${t.getName()}:${(t.getImage().length / 1024) | 0}K`).join(' '));
}
