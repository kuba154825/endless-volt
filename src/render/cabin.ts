import * as THREE from 'three';
import type { PatchOptions } from './shared';

/** Order of the layers in the two cabin texture arrays. */
export const CABIN_LAYERS = ['leather', 'worn', 'perf', 'plastic', 'brushed', 'suede', 'carpet', 'gloss', 'cloth'] as const;
type Layer = (typeof CABIN_LAYERS)[number];
const blank = (px: number[]): THREE.DataArrayTexture => { const n = CABIN_LAYERS.length, d = new Uint8Array(n * 4); for (let i = 0; i < n; i++) d.set(px, i * 4); const t = new THREE.DataArrayTexture(d, 1, 1, n); t.needsUpdate = true; return t; };
/** Filled after the first frame is on screen; until then every surface is plain. */
/** Daylight bounced around between seats, floor and roof lining: rgb = light from the glass side, set every frame. */
export const cabinLight = { value: new THREE.Color(0, 0, 0) };
export const CABIN = { uCabC: { value: blank([128, 128, 128, 128]) as THREE.Texture }, uCabN: { value: blank([128, 128, 150, 255]) as THREE.Texture } };

/** texture layer, repeats per metre, relief, roughness offset, kind: 0 plain, 1 leather, 2 plastic, 3 bare metal, 4 coated metal, 5 gloss, 6 cloth with its own colours */
const LOOK: Record<string, [Layer, number, number, number, number]> = {
  leather_dark: ['leather', 3.3, 0.95, 0, 1], leather_dark2: ['leather', 3.0, 0.95, 0.03, 1], leather_tan: ['leather', 3.3, 0.9, 0, 1], leather_perf: ['perf', 8.3, 0.6, 0, 1],
  glove: ['leather', 5.5, 0.8, 0.04, 1], glove_tan: ['leather', 5.5, 0.8, 0, 1], headliner: ['suede', 6.25, 0.55, 0, 0], sleeve: ['suede', 9, 0.8, 0, 0], sleeve_band: ['suede', 14, 0.8, 0, 0], seatbelt: ['suede', 16, 0.8, -0.18, 0],
  carpet: ['carpet', 11, 0.75, 0, 0], cloth: ['cloth', 8.3, 0.55, 0, 6], soft_plastic: ['plastic', 5.5, 0.8, 0.04, 2], plastic: ['plastic', 5.5, 0.8, 0.08, 2], trim_black: ['gloss', 4.5, 1, 0.05, 5],
  satin_metal: ['brushed', 6.25, 1, 0, 3], dial_bezel: ['brushed', 9, 1, -0.10, 3], metal_dark: ['brushed', 6.25, 1.4, 0.06, 4],
};

// brighter from the windscreen and side glass (above, ahead), dimmer from the floor; keeps the grain readable
const BOUNCE = 'outgoingLight+=diffuseColor.rgb*(1.-.6*metalnessFactor)*uCabL*AO*(.55+.45*dot(normal,normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz)))*(.75+.25*normal.z);';

/** Patch for a cabin material: triplanar detail in the part's own space, aged where the model says it was touched. */
export function cabinLook(name: string): PatchOptions {
  const l = LOOK[name]; if (!l) return { key: 'cabin', noFog: true, steady: true, uniforms: { uCabL: cabinLight }, fragPars: 'uniform vec3 uCabL;', final: BOUNCE.replace('AO', '1.') };
  const [layer, rep, relief, rough, kind] = l;
  return {
    key: `cabin${kind}`, noFog: true, steady: true, final: BOUNCE.replace('AO', 'cAo'), uniforms: { ...CABIN, uCabL: cabinLight, uCab: { value: new THREE.Vector4(CABIN_LAYERS.indexOf(layer), rep, relief, rough) } },
    vertPars: '#ifndef USE_COLOR\nattribute vec4 color;\n#endif\nvarying vec3 vCp,vCn,vAge;', vert: 'vCp=position; vCn=normal; vAge=color.rgb;',
    fragPars: `uniform vec3 uCabL; float cAo=1.; varying vec3 vCp,vCn,vAge; uniform sampler2DArray uCabC,uCabN; uniform vec4 uCab; uniform mat3 normalMatrix; vec3 cG=vec3(0.); float cR=.5,cE=0.;
      void cabTri(float lay,float rep,vec3 n,out vec4 c,out vec3 g,out float r){
        vec3 w=pow(abs(n),vec3(7.)); w/=w.x+w.y+w.z; c=vec4(0.); g=vec3(0.); r=0.; vec3 p=vCp*rep,dx=dFdx(p),dy=dFdy(p); vec3 q;
        if(w.x>.05){ q=vec3(p.zy,lay); c+=textureGrad(uCabC,q,dx.zy,dy.zy)*w.x; vec3 t=textureGrad(uCabN,q,dx.zy,dy.zy).xyz; g+=vec3(0.,t.y*2.-1.,t.x*2.-1.)*w.x; r+=t.z*w.x; }
        if(w.y>.05){ q=vec3(p.xz,lay); c+=textureGrad(uCabC,q,dx.xz,dy.xz)*w.y; vec3 t=textureGrad(uCabN,q,dx.xz,dy.xz).xyz; g+=vec3(t.x*2.-1.,0.,t.y*2.-1.)*w.y; r+=t.z*w.y; }
        if(w.z>.05){ q=vec3(p.xy,lay); c+=textureGrad(uCabC,q,dx.xy,dy.xy)*w.z; vec3 t=textureGrad(uCabN,q,dx.xy,dy.xy).xyz; g+=vec3(t.x*2.-1.,t.y*2.-1.,0.)*w.z; r+=t.z*w.z; }
        float s=1./max(.9,dot(w,vec3(1.))); c*=s; r*=s;
      }`,
    color: `{ vec3 n=normalize(vCn); vec4 c; cabTri(uCab.x,uCab.y,n,c,cG,cR); float slow=texture2D(uNoise,(vCp.xz+vCp.y*vec2(.7,-.4))*1.3).r, mid=texture2D(uNoise,(vCp.zy+vCp.x*vec2(.5,.8))*5.1).g;
      float ao=1.;
      #ifdef USE_AOMAP
        ao=texture2D(aoMap,vAoMapUv).r;
      #endif
      cAo=ao;
      vec3 fp=fwidth(vCp); float px=length(fp); cE=smoothstep(110.,420.,length(fwidth(n))/max(px,1e-5))*(1.-smoothstep(.0015,.005,px));
      float P=vAge.r*smoothstep(.18,.62,mid*.55+slow*.6);
      ${kind === 1 ? `float k=smoothstep(.12,.62,vAge.g*(.45+1.1*slow)); if(k>.01){ vec4 c2; vec3 g2; float r2; cabTri(1.,3.0,n,c2,g2,r2); c=mix(c,c2,k); cG=mix(cG,g2*.85,k); cR=mix(cR,r2,k); }` : ''}
      vec3 b=diffuseColor.rgb; float lum=dot(b,vec3(.3,.6,.1));
      ${kind === 6 ? 'b=c.rgb*c.rgb*1.05; b*=1.-.22*P;' : 'b*=c.rgb*2.;'}
      b*=.86+.30*slow;
      ${kind === 1 ? 'vec3 rub=lum<.08?b*1.5+vec3(.016,.011,.007):b*vec3(.74,.66,.58); b=mix(b,rub,P*(.35+.65*c.a)); b=mix(b,b*1.7+vec3(.02,.013,.008),cE*mid*.55);' : ''}
      ${kind === 2 ? 'b=mix(b,b*1.6+.010,P*.45); b=mix(b,vec3(.10,.10,.10),cE*smoothstep(.35,.75,mid)*.5);' : ''}
      ${kind === 4 ? 'b=mix(b,vec3(.56,.55,.53),clamp(cE*smoothstep(.28,.6,mid)*.8,0.,1.));' : ''}
      ${kind === 3 ? 'b*=1.-.22*P*mid; b=mix(b,b*vec3(.55,.52,.48),(1.-ao)*.5);' : ''}
      ${kind === 5 ? 'b=mix(b,vec3(.13),cE*smoothstep(.45,.8,mid)*.45);' : ''}
      ${kind === 0 ? 'b*=1.-.18*P;' : ''}
      float dust=clamp(vAge.b*(.30+.9*slow)+(1.-ao)*.35*mid,0.,1.)*${kind === 6 ? '.10' : kind === 5 ? '.10' : kind === 1 ? '.12' : '.17'}; b=mix(b,vec3(.215,.190,.155),dust); cR=clamp(cR+uCab.w+dust*.8,.05,1.); cR*=1.-.32*P*${kind === 3 || kind === 0 ? '.0' : '1.'};
      diffuseColor.rgb=b; }`,
    rough: 'roughnessFactor=cR;',
    normal: 'normal=normalize(normal+normalMatrix*cG*uCab.z);',
  };
}
