import * as THREE from 'three';

/** Uniforms shared by reference across every patched material. */
export const U = {
  uTime: { value: 0 },
  uSky: { value: null as THREE.Texture | null },
  /** x base density, y height falloff, z base height, w uniform haze density */
  uFog: { value: new THREE.Vector4(0, 0.02, 0, 0.00004) },
  uFogTint: { value: new THREE.Color(1, 1, 1) },
  uOrg: { value: new THREE.Vector2() }, // floating origin, wrapped
  uNoise: { value: null as THREE.Texture | null },
  uDetail: { value: null as THREE.Texture | null },
  uSeason: { value: 1 }, // 0 spring, 1 summer, 2 autumn, 3 winter, wraps at 4
  uSnow: { value: 0 },
  uWet: { value: 0 },
  uPuddle: { value: 0 },
  uRain: { value: 0 },
  uWind: { value: new THREE.Vector4(1, 0, 1, 0) }, // dir xz, strength, phase
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Color(1, 1, 1) },
  uNight: { value: 0 },
  uCloud: { value: new THREE.Vector4(0, 0, 0, 0) }, // offset xz, coverage, shadow strength
  uTunA: { value: [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)] }, // segment start x,y,z, half width (0 = off)
  uTunB: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }, // segment end
  uBiome: { value: new THREE.Vector4() }, // forest, alpine, highland, desert at the camera
  uPal: { value: [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()] },
  uPlanet: { value: 0 },
  uSceneTex: { value: null as THREE.Texture | null },
  uSceneDepth: { value: null as THREE.Texture | null },
  uPrevVP: { value: new THREE.Matrix4() },
  uPrevInv: { value: new THREE.Matrix4() },
  uSsr: { value: 0 },
  uRev: { value: 0 }, // 1 when the depth buffer is reversed
  uCar: { value: new THREE.Matrix4() }, // world -> car space
  uIndoor: { value: 0 },
  /** main camera position in render space; valid in shadow passes too */
  uEye: { value: new THREE.Vector3() },
};
export type SharedUniforms = typeof U;

export const GLSL_COMMON = /* glsl */ `
#ifndef EV_COMMON
#define EV_COMMON
uniform float uTime, uSeason, uSnow, uWet, uPuddle, uRain, uNight, uPlanet, uSsr, uIndoor, uRev;
uniform sampler2D uSky, uNoise, uDetail;
uniform vec4 uFog, uWind, uCloud, uBiome;
uniform vec3 uFogTint, uSunDir, uSunCol;
uniform vec2 uOrg;
uniform vec3 uEye;
uniform vec4 uTunA[4], uTunB[4];
uniform vec3 uPal[4];
float hash12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 skyUV(vec3 d){
  float el=asin(clamp(d.y,-1.,1.))/1.5707963;
  return vec2(atan(d.x,-d.z)/6.2831853+.5, .5+.5*sign(el)*sqrt(abs(el)));
}
vec3 skyAt(vec3 d){ return texture2D(uSky, skyUV(d)).rgb; }
float fogAmount(float dist, float dy){
  float b=uFog.y, h0=max(cameraPosition.y-uFog.z,-30.);
  float k=dy*b*dist;
  float f=abs(k)>1e-3 ? (1.-exp(-clamp(k,-30.,30.)))/k : 1.;
  return 1.-exp(-(uFog.x*exp(-b*h0)*f+uFog.w)*dist);
}
vec3 applyFog(vec3 col, vec3 wp){
  vec3 v=wp-cameraPosition; float dist=length(v); v/=max(dist,1e-4);
  float a=fogAmount(dist, v.y);
  vec3 fc=skyAt(normalize(vec3(v.x,max(v.y,0.)*.8+.035,v.z)))*uFogTint;
  return mix(col, fc, a);
}
float cloudShadow(vec3 wp){
  if(uCloud.w<=0.) return 1.;
  vec2 p=(wp.xz+uOrg-uSunDir.xz/max(uSunDir.y,.15)*(1400.-wp.y))/4096.+uCloud.xy;
  float n=texture2D(uNoise,p).r*.65+texture2D(uNoise,p*3.).a*.35;
  return 1.-uCloud.w*smoothstep(.66-uCloud.z*.55,.80-uCloud.z*.5,n);
}
float inTunnel(vec3 wp){
  float r=0.;
  for(int i=0;i<4;i++){
    vec4 a=uTunA[i]; if(a.w<=0.) continue;
    vec3 ab=uTunB[i].xyz-a.xyz; vec3 ap=wp-a.xyz;
    float L=length(ab.xz); vec2 t=ab.xz/L; float s=dot(ap.xz,t);
    float y=wp.y-mix(a.y,uTunB[i].y,clamp(s/L,0.,1.));
    float d=abs(dot(ap.xz,vec2(-t.y,t.x)));
    if(s>-uTunB[i].w&&s<L+uTunB[i].w&&d<a.w&&y>-.6&&y<6.7) r=1.;
  }
  return r;
}
#endif
`;

const VERT_FOG = /* glsl */ `
#include <fog_vertex>
vEvPos=(modelMatrix*vec4(transformed,1.)).xyz;
vEvNor=normalize(mat3(modelMatrix)*objectNormal);
`;

export interface PatchOptions {
  /** GLSL before main in each stage */
  vertPars?: string;
  fragPars?: string;
  /** after begin_vertex: may edit `transformed` and `objectNormal` */
  vert?: string;
  /** runs before normals are used: may edit objectNormal */
  vertNormal?: string;
  /** after map/alpha: edit diffuseColor */
  color?: string;
  /** after roughness/metalness are set: edit roughnessFactor, metalnessFactor */
  rough?: string;
  /** after normal_fragment_maps: edit `normal` (view space) */
  normal?: string;
  emissive?: string;
  /** after lighting, before fog: edit outgoingLight */
  final?: string;
  cover?: boolean; // snow and rain affect the surface
  noFog?: boolean;
  uniforms?: Record<string, THREE.IUniform>;
  key?: string;
}

/** Attach the shared atmosphere, cloud shadow, snow and wetness code to a built-in material. */
export function patch<T extends THREE.Material>(m: T, o: PatchOptions = {}): T {
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U, o.uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${GLSL_COMMON}\nvarying vec3 vEvPos;varying vec3 vEvNor;\n${o.vertPars ?? ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${o.vertNormal ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vert ?? ''}`)
      .replace('#include <fog_vertex>', VERT_FOG);
    const cover = o.cover ? /* glsl */ `
      float evUp=normalize(vEvNor).y;
      float evSn=uSnow*smoothstep(.35,.75,evUp+.35*(texture2D(uNoise,(vEvPos.xz+uOrg)*.13).g-.5));
      diffuseColor.rgb=mix(diffuseColor.rgb*(1.-.3*uWet*(1.-uIndoor)),vec3(.86,.89,.94),evSn);` : '';
    const coverR = o.cover ? 'roughnessFactor=mix(mix(roughnessFactor,roughnessFactor*.45,uWet*.8),.8,evSn);metalnessFactor*=1.-evSn;' : '';
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${GLSL_COMMON}\nvarying vec3 vEvPos;varying vec3 vEvNor;\n${o.fragPars ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${o.color ?? ''}\n${cover}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${o.rough ?? ''}\n${coverR}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${o.normal ?? ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${o.emissive ?? ''}`)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(
        'getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight );\ndirectLight.color*=cloudShadow(vEvPos);'))
      .replace('#include <opaque_fragment>', `${o.final ?? ''}\n#include <opaque_fragment>`)
      .replace('#include <fog_fragment>', o.noFog ? '' : 'gl_FragColor.rgb=applyFog(gl_FragColor.rgb,vEvPos);');
  };
  const key = (o.key ?? '') + (o.cover ? 'c' : '') + (o.noFog ? 'n' : '');
  m.customProgramCacheKey = () => `ev:${key}`;
  return m;
}
