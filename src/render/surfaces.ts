import * as THREE from 'three';
import type { PlanetId } from '../config/planets';
import { FSQ_VERT } from './fsq';
import { GLSL_COMMON, patch, U } from './shared';

export const PALETTES: Record<PlanetId, [string, string, string, string]> = {
  earth: ['#5c6b2a', '#4a5a24', '#7d766b', '#b9a583'],
  mars: ['#a86a48', '#74503f', '#92614a', '#cf9a74'],
  moon: ['#6d6b68', '#4d4c4b', '#807e7a', '#8a8783'],
  titan: ['#8a5a26', '#4b3017', '#6d4a28', '#a9763a'],
  nyx: ['#1f4a4a', '#35285e', '#3b3a55', '#6a4d86'],
};
export function applyPalette(p: PlanetId, index: number): void {
  U.uPlanet.value = index;
  PALETTES[p].forEach((c, i) => U.uPal.value[i]!.set(c));
}

/** Ground colour shared by terrain and grass so that tufts melt into the meadow. */
export const GROUND_GLSL = /* glsl */ `
vec3 seasonMix(vec3 sp, vec3 su, vec3 au, vec3 wi){
  float s=mod(uSeason,4.); vec4 w=max(vec4(0.),1.-abs(vec4(s,s-1.,s-2.,s-3.))); w.x+=max(0.,s-3.);
  return sp*w.x+su*w.y+au*w.z+wi*w.w;
}
// b: forest, alpine, highland, desert weights. n: noise at two scales
vec3 meadowColor(vec4 b, vec4 n, float canopy){
  if(uPlanet>3.5) return mix(uPal[0],uPal[1],smoothstep(.38,.62,n.r))*(.75+.5*n.a);
  if(uPlanet>.5) return mix(uPal[0],uPal[1],smoothstep(.35,.7,n.r)*.6)*(.8+.4*n.a);
  float dry=smoothstep(.42,.7,n.r);
  vec3 g=seasonMix(mix(vec3(.112,.178,.030),vec3(.165,.215,.045),dry), mix(vec3(.082,.128,.025),vec3(.158,.158,.047),dry),
                   mix(vec3(.150,.128,.035),vec3(.225,.155,.050),dry), mix(vec3(.118,.108,.055),vec3(.170,.145,.085),dry));
  vec3 litter=seasonMix(vec3(.062,.066,.022),vec3(.052,.058,.020),vec3(.165,.080,.022),vec3(.085,.062,.036));
  vec3 heath=seasonMix(vec3(.098,.112,.036),vec3(.120,.096,.050),vec3(.155,.092,.042),vec3(.098,.076,.048));
  heath=mix(heath,heath*vec3(1.05,.72,1.15),smoothstep(.5,.75,n.a)*.6);
  vec3 sand=mix(vec3(.36,.235,.125),vec3(.29,.165,.085),smoothstep(.35,.65,n.r));
  vec3 alp=seasonMix(vec3(.10,.135,.036),vec3(.090,.118,.034),vec3(.140,.112,.038),vec3(.10,.09,.05));
  float me=max(0.,1.-dot(b,vec4(1.)));
  vec3 c=g*me+mix(g*.85,litter,.45)*b.x+alp*b.y+heath*b.z+sand*b.w;
  c=mix(c,litter,canopy*.6*(1.-b.w));
  return c*(.78+.44*n.a);
}`;

export const uOrgY = { value: 0 };
export function terrainMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  return patch(m, {
    key: 'terrain', uniforms: { uOrgY },
    vertPars: 'attribute vec2 aMorph; attribute vec4 aMask,aMask2; varying vec4 vMask,vMask2; varying vec3 vLoc;',
    vert: `
      if(aMorph.y>0.){ float md=distance((modelMatrix*vec4(position,1.)).xz,cameraPosition.xz)/aMorph.y; transformed.y+=aMorph.x*smoothstep(1.62,2.12,md); }
      vMask=aMask; vMask2=aMask2; vLoc=position;`,
    fragPars: `varying vec4 vMask,vMask2; varying vec3 vLoc; ${GROUND_GLSL}
      uniform float uOrgY; float tRock,tSnow,tWet,gA; vec2 tBump,gN;`,
    color: /* glsl */ `
      if(inTunnel(vEvPos)>.5) discard;
      vec2 P=vLoc.xz; float dist=distance(vEvPos,cameraPosition);
      vec3 N0=normalize(vEvNor);
      vec4 n1=texture2D(uNoise,P/128.), n2=texture2D(uNoise,P/32.), n3=texture2D(uNoise,P/8.);
      vec4 nL=texture2D(uNoise,(vEvPos.xz+uOrg)/2048.);
      float near=1.-smoothstep(30.,160.,dist);
      vec4 nn=vec4(mix(n1.r,nL.r,.5),n2.g,n3.b,mix(n1.a,n2.a,.5));
      float des0=vMask.w; vec3 c=meadowColor(vMask,nn,vMask2.a);
      // photo-style ground layers, sampled at two unrelated scales so that the tiling never shows
      gN=vec2(0.); gA=1.;
      if(uPlanet<.5&&dist<260.){
        float gr=1.-smoothstep(110.,260.,dist); vec2 u1=P/2.,u2=P.yx/5.12+.37; float mixS=smoothstep(.40,.60,n2.r);
        float woods=clamp(vMask.x*1.15,0.,1.), moss=smoothstep(.44,.62,n1.a+.25*(n2.a-.5))*woods, litter=woods*(1.-moss*.85);
        vec4 t1=mix(texture(uGC,vec3(u1,2.)),texture(uGC,vec3(u2,2.)),mixS*.5); vec3 lay=t1.rgb/vec3(.062,.074,.030)*c; gN=texture(uGN,vec3(u1,2.)).rg-.5; gA=texture(uGN,vec3(u1,2.)).b;
        if(litter>.01){ vec4 f=mix(texture(uGC,vec3(u1,0.)),texture(uGC,vec3(u2,0.)),mixS*.55); vec3 fn=texture(uGN,vec3(u1,0.)).rgb; float k=smoothstep(.28,.62,litter*(.55+.9*f.a)); vec3 fc=f.rgb*seasonMix(vec3(.85,.95,.8),vec3(.82,.9,.78),vec3(1.45,1.12,.82),vec3(.9,.85,.8)); lay=mix(lay,fc,k); gN=mix(gN,(fn.rg-.5)*1.5,k); gA=mix(gA,fn.b,k); }
        if(moss>.01){ vec4 m=mix(texture(uGC,vec3(P/1.28,1.)),texture(uGC,vec3(u2,1.)),mixS*.5); vec3 mn=texture(uGN,vec3(P/1.28,1.)).rgb; float k=smoothstep(.3,.6,moss*(.6+.7*m.a)); lay=mix(lay,m.rgb*seasonMix(vec3(1.25,1.3,1.),vec3(1.05),vec3(1.05,.9,.8),vec3(.85,.8,.8)),k); gN=mix(gN,(mn.rg-.5)*1.3,k); gA=mix(gA,mn.b,k); }
        c=mix(c,lay,gr*(1.-.8*des0)); gN*=gr*(1.-smoothstep(40.,150.,dist)); gA=mix(1.,gA,gr);
      } else c*=mix(1.,.62+.76*n3.r,near*.8);
      c*=.86+.28*n2.r;
      float slope=1.-N0.y;
      float des=vMask.w, alp=vMask.y;
      float rk=smoothstep(.19,.36,slope+(n2.r-.5)*.16+(n1.a-.5)*.10+alp*.05);
      // layered rock, projected from the side on cliffs
      vec2 Q=abs(N0.x)>abs(N0.z)?vLoc.zy:vLoc.xy; float yy=vEvPos.y;
      float sd=smoothstep(.30,.55,slope); vec4 r1=mix(texture2D(uNoise,P/64.),texture2D(uNoise,Q/vec2(64.,32.)),sd), r2=mix(texture2D(uNoise,P/16.),texture2D(uNoise,Q/16.),sd);
      vec3 rock; vec2 rN=vec2(0.);
      if(uPlanet<.5){
        rock=mix(vec3(.175,.165,.150),vec3(.285,.27,.245),r1.r)*(.62+.76*r2.r); { vec4 k1=mix(texture(uGC,vec3(P/6.4,3.)),texture(uGC,vec3(Q/6.4,3.)),sd), k2=mix(texture(uGC,vec3(P/42.67,3.)),texture(uGC,vec3(Q/42.67,3.)),sd); rock=k1.rgb*(.30+2.1*k2.g)*(.75+.5*r1.r); vec3 kn=mix(texture(uGN,vec3(P/6.4,3.)).rgb,texture(uGN,vec3(Q/6.4,3.)).rgb,sd); rN=(kn.rg-.5)*1.6*(1.-smoothstep(80.,320.,dist)); }
        rock=mix(rock,vec3(.12,.13,.085),smoothstep(.55,.75,r1.a)*.45*(1.-des));
        float band=texture2D(uNoise,vec2(yy/70.+r1.a*.07,.37)).r;
        rock=mix(rock,mix(vec3(.40,.19,.095),vec3(.56,.36,.21),smoothstep(.4,.6,band))*(.65+.6*r2.r),des);
      } else if(uPlanet<1.5){
        float band=texture2D(uNoise,vec2(yy/90.+r1.a*.05,.61)).r; rock=mix(uPal[1],uPal[3],smoothstep(.36,.64,band))*(.55+.8*r2.r);
      } else rock=mix(uPal[2],uPal[1],r1.r*.7)*(.55+.8*r2.r);
      c=mix(c,rock,rk); gN=mix(gN,rN,rk);
      // stony ground
      float peb=smoothstep(.30,.12,n3.g)*near;
      if(uPlanet>.5&&uPlanet<3.5) c*=mix(1.,.72+.5*n3.g,near);
      else c=mix(c,rock*1.1,peb*(.15*alp+.35*des));
      // dirt beside the road
      vec3 dirt=uPlanet<.5?mix(vec3(.17,.135,.095),vec3(.30,.21,.13),des):uPal[0]*.9;
      if(uPlanet<.5){ vec4 dt=texture(uGC,vec3(P/1.6,5.)); dirt=mix(dt.rgb*1.1,dt.rgb*vec3(1.6,1.15,.8),des); vec4 fl=texture(uGC,vec3(P/2.,0.)); dirt=mix(dirt,fl.rgb,vMask.x*.75); c=mix(c,dirt,vMask2.y*smoothstep(.2,.6,n2.a+vMask2.y*.35)*.85); }
      else c=mix(c,dirt*(.7+.6*n3.r),vMask2.y*smoothstep(.25,.65,n2.a+vMask2.y*.35)*.75);
      c*=mix(.80,1.12,vMask2.z);
      // shores
      tWet=smoothstep(.12,.72,vMask2.x+(n2.r-.5)*.25);
      vec3 shore=uPlanet<.5?vec3(.21,.185,.14):uPal[3]*.7; c=mix(c,shore*(.6+.7*n3.g),smoothstep(.25,.6,vMask2.x)); c*=1.-.5*tWet;
      if(uPlanet>3.5){ float vein=smoothstep(.022,.0,abs(n1.r-.5))*(1.-rk); c=mix(c,vec3(.02,.05,.06),vein*.5); }
      tRock=rk;
      float hi=smoothstep(330.,470.,yy+uOrgY+nL.r*170.-90.*slope)*(uPlanet<.5?1.:0.);
      float sAmt=clamp(uSnow+hi,0.,1.);
      tSnow=uPlanet<.5?smoothstep(1.-sAmt*1.05,1.18-sAmt*1.05,(.55+.45*n2.r)*smoothstep(.52,.80,N0.y+.12*n2.a))*step(.01,sAmt):0.;
      c*=1.-.34*uWet*(1.-tSnow);
      c=mix(c,vec3(.80,.84,.90)*(.93+.09*n2.r),tSnow);
      diffuseColor.rgb=c;
      tBump=(texture2D(uDetail,P/4.).rg-.5)*near*1.3+(texture2D(uDetail,P/16.).ba-.5)*1.1*(1.-smoothstep(80.,600.,dist));
      tBump*=mix(1.,.35,tSnow)*(1.+rk)*(uPlanet<.5?.45:1.); tBump+=gN*1.25*(1.-tSnow); diffuseColor.rgb*=gA*(1.-.30*uDamp*vMask.x);`,
    rough: 'roughnessFactor=mix(mix(.96,.62,uWet*.5+uDamp*.3),.22,tWet*.8); if(tSnow>.5) roughnessFactor=.72;',
    normal: /* glsl */ `
      { vec3 w=inverseTransformDirection(normal,viewMatrix); w=normalize(w+vec3(tBump.x,0.,tBump.y)*.9); normal=normalize((viewMatrix*vec4(w,0.)).xyz); }`,
    emissive: `if(uPlanet>3.5){ float nv=texture2D(uNoise,vLoc.xz/128.).r-.5; float v=smoothstep(.016,.0,abs(nv))*(.55+.45*sin(uTime*.5+vLoc.x*.06+vLoc.z*.05))+.18*smoothstep(.05,.0,abs(nv)); float v2=smoothstep(.07,.0,texture2D(uNoise,vLoc.xz/16.).g); totalEmissiveRadiance+=(vec3(.04,.62,.55)*v+vec3(.55,.15,.9)*v2*.6)*uNight*.13*(1.-tRock); }`,
  });
}

export function roadMaterial(halfWidth: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  return patch(m, {
    key: 'road',
    uniforms: { uHalf: halfWidth, uCar: U.uCar, uSceneTex: U.uSceneTex, uSceneDepth: U.uSceneDepth, uPrevVP: U.uPrevVP, uPrevInv: U.uPrevInv },
    vertPars: 'varying vec2 vR;', vert: 'vR=uv;',
    fragPars: /* glsl */ `varying vec2 vR; uniform float uHalf; uniform sampler2D uSceneTex; uniform highp sampler2D uSceneDepth; uniform mat4 uPrevVP,uPrevInv;
      float rWet,rPud,rSnow,rPaint,rTun,lIn; vec2 rB; uniform mat4 uCar;
      float line(float x,float c,float w){ float a=fwidth(x)*.75; return smoothstep(w+a,w-a,abs(x-c)); }
      vec2 ripple(vec2 p,float t){ vec2 g=floor(p),f=fract(p)-.5; vec2 r=vec2(0.); float h=hash12(g); float a=fract(t*1.1+h); vec2 o=(vec2(hash12(g+7.),hash12(g+13.))-.5)*.5; vec2 q=f-o; float d=length(q); float w=sin((d-a*.42)*58.)*smoothstep(.10,.0,abs(d-a*.42))*(1.-a)*step(hash12(g+floor(t*1.1+h)*3.1),uRain); return d>0.?q/d*w:r; }`,
    color: /* glsl */ `
      float dist=distance(vEvPos,cameraPosition); float near=1.-smoothstep(12.,60.,dist);
      rTun=inTunnel(vEvPos);
      vec4 a1=texture2D(uNoise,vR/2.), a2=texture2D(uNoise,vR/vec2(16.,24.)), a3=texture2D(uNoise,vR/vec2(48.,96.)), a0=texture2D(uNoise,vR*2.);
      float lane=abs(abs(vR.x)-uHalf*.5); float wear=exp(-pow((lane-.78)/.26,2.));
      float agg=a0.g*.5+a1.g*.5;
      vec4 g1=texture(uGC,vec3(vR/vec2(3.,3.),4.)), g2=texture(uGC,vec3(vR.yx/vec2(12.,11.)+.21,4.)); vec3 gn=texture(uGN,vec3(vR/3.,4.)).rgb;
      vec3 asp=mix(g1.rgb,g2.rgb,.35)*(uPlanet<.5?.86:1.3); float bl=a3.r*.40+a2.r*.30+texture2D(uNoise,vR/vec2(5.,7.)).a*.30; asp*=.36+1.25*smoothstep(.34,.66,bl); // broad stains and worn binder
      float patchy=smoothstep(.565,.585,texture2D(uNoise,vR/vec2(60.,34.)+.4).r); asp*=mix(1.,.66,patchy); asp*=1.-.20*wear;
      float seam=smoothstep(.016,.0,abs(abs(vR.x)-.02-.03*(a2.r-.5)))*.35+smoothstep(.022,.0,abs(texture2D(uNoise,vR/vec2(44.,30.)+.7).r-.52))*.55; asp*=1.-.55*seam*near;
      asp=mix(asp,asp*.45,smoothstep(.30,.0,lane)*.35*smoothstep(.3,.8,a2.a));
      if(uPlanet>.5){ asp=mix(asp*1.5,uPal[0]*.55,uPlanet>1.5&&uPlanet<2.5?.25:.30); asp=mix(asp,uPal[0]*.8,smoothstep(.44,.72,a2.r+.35*smoothstep(uHalf*.72,uHalf,abs(vR.x))-.12*wear)*.85); }
      // gravel shoulder
      float sh=smoothstep(uHalf-.05,uHalf+.12+.18*(a1.r-.5),abs(vR.x));
      vec3 gr=uPlanet<.5?mix(texture(uGC,vec3(vR/1.5,5.)).rgb*1.15,texture(uGC,vec3(vR/2.,0.)).rgb,clamp(uBiome.x+uBiome.y*.5,0.,1.)*.85):uPal[0]*(.6+.6*a1.g);
      vec3 c=mix(asp,gr,sh);
      // paint: edge lines and a dashed centre line, slightly worn
      float dash=smoothstep(.0,.06,sin(vR.y*.5235988)-.25);
      float pl=max(line(abs(vR.x),uHalf-.22,.065),line(vR.x,0.,.06)*dash);
      if(uPlanet>1.5&&uPlanet<2.5) pl=max(line(abs(vR.x),uHalf-.22,.05),line(vR.x,0.,.04)*dash*.6);
      float worn=smoothstep(.20,.52,a1.r*.6+a0.g*.5)*(1.-.35*wear); rPaint=pl*mix(.86,worn,near*.75);
      c=mix(c,uPlanet>3.5?vec3(.25,.75,.7):vec3(.68,.68,.65),rPaint);
      // fallen leaves gather at the edges and in the ruts of woodland roads
      float lf=(uBiome.x+.35*uBiome.y)*(1.-uSnow)*(1.-rTun)*(uPlanet<.5?1.:0.); lIn=0.;
      if(lf>.02&&dist<90.){ float au=max(0.,1.-abs(mod(uSeason,4.)-2.)); for(int k=0;k<3;k++){ float sz=k==0?.40:k==1?.27:.62; vec2 q=(vR+float(k)*3.7)/sz,g=floor(q),f=fract(q)-.5; float h=hash12(g+float(k)*31.),e=smoothstep(uHalf*.30,uHalf*1.02,abs(vR.x)); float pr=lf*(.05+.42*e*e+.10*wear)*(.55+1.5*au)*smoothstep(.30,.62,a2.a+.25*e); if(h<pr){ float an=hash12(g+9.)*6.283; vec2 o=(vec2(hash12(g+3.),hash12(g+5.))-.5)*.55; f-=o; f=mat2(cos(an),-sin(an),sin(an),cos(an))*f/(.20+.10*hash12(g+7.)); float sh2=abs(f.x)-(.46*(1.-f.y*f.y)*(1.+.25*sin(f.y*14.))); float m=smoothstep(.06,-.06,sh2)*step(abs(f.y),1.); float r=hash12(g+1.); vec3 lc=mix(vec3(.24,.105,.030),mix(vec3(.38,.23,.045),vec3(.13,.115,.035),step(.7,r)),fract(r*3.)); lc*=.55+.6*hash12(g+2.); lc*=1.-.35*smoothstep(.06,.0,abs(f.x)); c=mix(c,lc,m*.95); lIn=max(lIn,m); } } }
      // water: film everywhere, puddles in ruts and dips
      float w=max(uWet,uDamp*(.40+.55*smoothstep(.35,.62,a3.a+.2*(a2.r-.5))))*(1.-rTun);
      float low=a3.r*.55+a2.r*.33+.16*wear+.12*smoothstep(uHalf*.7,uHalf,abs(vR.x));
      float pu=max(uPuddle,uDamp*.62); low=low*.72+.34*smoothstep(.30,.70,texture2D(uNoise,vR/vec2(17.,29.)+.13).a); rPud=smoothstep(.700-.27*pu,.728-.255*pu,low)*step(.01,pu)*(1.-rTun)*(1.-sh*.8)*(1.-lIn*.9);
      rWet=max(w,rPud);
      c*=mix(1.,.50,rWet*(1.-rPaint*.5)); c=mix(c,c*.35,rPud*(1.-rPaint*.6));
      // snow: packed tracks stay darker
      float sc=uSnow*(1.-rTun); float track=wear*smoothstep(.35,.75,a2.r+.25);
      rSnow=smoothstep(1.-sc*1.15,1.22-sc*1.15,.62+.38*a2.a-.52*track*(1.25-sc)+.25*sh)*step(.01,sc);
      c=mix(c,vec3(.76,.80,.86)*(.9+.14*a1.r)*(1.-.18*track),rSnow);
      diffuseColor.rgb=c;
      rB=((gn.rg-.5)*1.5+(texture2D(uDetail,vR/2.).ba-.5)*.14)*(1.-smoothstep(14.,70.,dist))*(1.-rPaint*.6);
      rB*=mix(1.,.45,rWet)*(1.-rPud)*(1.-.5*rSnow);
      if(uRain>.01&&rPud>.02&&dist<45.) rB+=(ripple(vR*3.3,uTime)+ripple(vR*4.7+3.3,uTime*1.13+.4))*rPud*.30*(1.-dist/45.);
      if(rPud>.02) rB+=(texture2D(uDetail,vR/3.+uTime*.02*uWind.xy).ba-.5)*.03*rPud*uWind.z;`,
    rough: 'roughnessFactor=mix(mix(.88,.55,rPaint),mix(.30+.16*g1.a,.02,rPud),rWet); roughnessFactor=mix(roughnessFactor,.55,lIn); roughnessFactor=mix(roughnessFactor,.78,rSnow);',
    normal: '{ vec3 w=inverseTransformDirection(normal,viewMatrix); w=normalize(w+vec3(rB.x,0.,rB.y)); normal=normalize((viewMatrix*vec4(w,0.)).xyz); }',
    emissive: `{ vec3 q=(uCar*vec4(vEvPos,1.)).xyz; float z=q.z-2.35; if(z>-.6&&z<9.&&uTail.x+uTail.y>.01){ float g=exp(-abs(q.x)*.95)*smoothstep(-.6,.5,z)*exp(-z*.55); totalEmissiveRadiance+=vec3(1.,.035,.02)*g*(uTail.x*.035+uTail.y*.17)*(diffuseColor.rgb*5.+.03+.16*rWet)*(.55+.9*smoothstep(.2,.8,texture2D(uNoise,vR/2.).a)); } }`,
    final: /* glsl */ `
      if(uSsr>.5&&rWet>.05&&rSnow<.7&&distance(vEvPos,cameraPosition)<150.){
        vec3 V=normalize(vEvPos-cameraPosition); vec3 Nw=inverseTransformDirection(normal,viewMatrix); vec3 Rw=reflect(V,normalize(mix(vec3(0.,1.,0.),Nw,.75))); Rw.y=max(Rw.y,.02);
        float F=.025+.975*pow(1.-clamp(dot(-V,mix(Nw,vec3(0.,1.,0.),rPud)),0.,1.),4.6); float dist=distance(vEvPos,cameraPosition);
        float st=.22+dist*.018; float tt=st*(.4+hash12(gl_FragCoord.xy+fract(uTime)*61.)); vec3 hit=vec3(0.); float ok=0.;
        float lt=0.; for(int i=0;i<34;i++){
          vec3 p=vEvPos+Rw*tt; vec4 q=uPrevVP*vec4(p,1.); if(q.w<=0.) break; vec3 s=q.xyz/q.w*.5+.5; if(s.x<0.||s.x>1.||s.y<0.||s.y>1.) break;
          float dz=textureLod(uSceneDepth,s.xy,0.).r; 
          vec4 a=uPrevInv*vec4(s.xy*2.-1.,uRev>.5?dz:dz*2.-1.,1.); float zs=distance(a.xyz/a.w,cameraPosition), zr=distance(p,cameraPosition);
          if(zr>zs+.05&&zr<zs+max(1.2,tt*.35)){ float a0=lt,b0=tt; for(int j=0;j<5;j++){ float m=(a0+b0)*.5; vec3 pm=vEvPos+Rw*m; vec4 qm=uPrevVP*vec4(pm,1.); vec2 sm=qm.xy/qm.w*.5+.5; float dm=textureLod(uSceneDepth,sm,0.).r; vec4 am=uPrevInv*vec4(sm*2.-1.,uRev>.5?dm:dm*2.-1.,1.); if(distance(pm,cameraPosition)>distance(am.xyz/am.w,cameraPosition)+.02) b0=m; else a0=m; s.xy=sm; } hit=textureLod(uSceneTex,s.xy,0.).rgb; vec2 e=smoothstep(0.,.12,s.xy)*smoothstep(0.,.12,1.-s.xy); ok=e.x*e.y; break; }
          lt=tt; tt*=1.19; 
        }
        float k=F*mix(.35,1.,rPud)*rWet*(1.-rSnow);
        // swap the blurry probe reflection for the exact one where the ray found something
        outgoingLight=mix(outgoingLight,outgoingLight-min(reflectedLight.indirectSpecular,outgoingLight)*.92,ok*smoothstep(.2,.9,rPud+.25*rWet)); outgoingLight+=min(hit,vec3(40.))*ok*k;
      }`,
  });
}

/** Weathered kerb stones: 1 m blocks with dark joints and moss. */
export function kerbMaterial(): THREE.MeshStandardMaterial {
  return patch(new THREE.MeshStandardMaterial({ roughness: 0.85 }), {
    key: 'kerb', cover: true, vertPars: 'varying vec2 vR;', vert: 'vR=uv;', fragPars: 'varying vec2 vR; vec2 kN;',
    color: `{ float id=floor(vR.y/1.05); float f=fract(vR.y/1.05); vec4 r=texture(uGC,vec3(vR*vec2(1.6,.9)+id*.37,3.)); vec4 g=texture(uGC,vec3(vR/1.4+id*.19,5.)); vec3 c=mix(r.rgb,g.rgb*1.5,.35)*(.62+.5*hash12(vec2(id,3.)))*1.05; float jt=smoothstep(.0,.030,f)*smoothstep(1.,.970,f); c*=mix(.18,1.,jt); vec4 m=texture(uGC,vec3(vR/1.1,1.)); c=mix(c,m.rgb,smoothstep(.55,.75,texture2D(uNoise,vR/vec2(3.,7.)).r+(1.-jt)*.25)*uBiome.x*.85); c*=1.-.42*max(uDamp*.8,uWet); c=mix(c,vec3(.72,.76,.83),uSnow*.75); diffuseColor.rgb=c; kN=(texture(uGN,vec3(vR*vec2(1.6,.9)+id*.37,3.)).rg-.5)*1.2; }`,
    rough: 'roughnessFactor=mix(.88,.45,max(uDamp*.7,uWet));',
    normal: '{ vec3 w=inverseTransformDirection(normal,viewMatrix); normal=normalize((viewMatrix*vec4(normalize(w+vec3(kN.x,0.,kN.y)),0.)).xyz); }',
  });
}

export function tunnelMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.12 });
  return patch(m, {
    key: 'tunnel', vertPars: 'varying vec2 vR;', vert: 'vR=uv;', fragPars: 'varying vec2 vR;',
    color: `
      vec4 a=texture2D(uNoise,vR/8.), b=texture2D(uNoise,vR/vec2(3.,40.));
      vec3 c=vec3(.34,.335,.32)*(.7+.5*a.r); float seam=smoothstep(.035,.0,abs(fract(vR.y/8.)-.5)*8.); c*=1.-.45*seam;
      float low=smoothstep(3.0,2.6,vR.x)+smoothstep(17.6,18.0,vR.x); c=mix(c,vec3(.55,.56,.55)*(.85+.2*a.r),clamp(low,0.,1.)*.7);
      c*=1.-.45*smoothstep(.55,.8,b.r); if(uPlanet>.5) c=mix(c,uPal[2]*1.2,.35);
      diffuseColor.rgb=c;`,
    emissive: `
      float u=vR.x; float on=smoothstep(.10,.06,abs(u-6.1))+smoothstep(.10,.06,abs(u-14.7)); float seg=step(.16,fract(vR.y/4.));
      vec3 lc=uPlanet>3.5?vec3(.35,1.,.9):vec3(1.,.86,.66);
      totalEmissiveRadiance+=lc*on*seg*3.4;
      float pool=.55+.45*cos((fract(vR.y/4.)-.58)*6.2832); totalEmissiveRadiance+=diffuseColor.rgb*lc*(.55+.75*exp(-pow((u-6.1)/2.6,2.))+.75*exp(-pow((u-14.7)/2.6,2.)))*(.82+.18*pool)*.27;`,
  });
}

export function waterMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uColor: { value: new THREE.Color('#0b2a30') } }, transparent: true, depthWrite: true, toneMapped: false,
    vertexShader: 'varying vec3 vP;varying vec2 vL;void main(){vL=uv;vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader: `varying vec3 vP;varying vec2 vL;${GLSL_COMMON} uniform vec3 uColor;
      void main(){
        vec2 p=vP.xz+uOrg; vec2 w=uWind.xy; float s=.35+.65*clamp(uWind.z*.5,0.,1.);
        vec2 n=(texture2D(uDetail,p/22.+w*uTime*.018).ba-.5)*.55+(texture2D(uDetail,p/7.-w.yx*uTime*.035).ba-.5)*.38+(texture2D(uDetail,p/61.+w*uTime*.008).ba-.5)*.5;
        float dist=distance(vP,cameraPosition); 
        if(uRain>.01) n+=(texture2D(uDetail,p*.9+fract(uTime*7.)).rg-.5)*.5*uRain*(1.-smoothstep(20.,90.,dist));
        n*=s*(uPlanet>.5?.45:1.)*mix(.5,.07,smoothstep(20.,900.,dist));
        vec3 N=normalize(vec3(n.x,1.,n.y)); vec3 V=normalize(cameraPosition-vP);
        float F=.02+.98*pow(1.-max(dot(N,V),0.),5.);
        vec3 R=reflect(-V,N); R.y=abs(R.y)+.01; vec3 sky=skyAt(normalize(R));
        float sh=cloudShadow(vP);
        vec3 H=normalize(V+uSunDir); float sp=pow(max(dot(N,H),0.),900.)*60.; 
        vec3 body=uColor*(uSunCol*max(uSunDir.y,0.)*.10*sh+skyAt(vec3(0.,1.,0.))*.9);
        if(uPlanet>3.5) body+=vec3(.03,.5,.45)*uNight*(.10+.35*smoothstep(.55,.8,texture2D(uNoise,p/30.+uTime*.004).r));
        vec3 c=mix(body,sky*.93,F)+uSunCol*sp*F*sh*step(0.,uSunDir.y)*.5;
        float ice=uPlanet<.5?smoothstep(.75,1.,uSnow):0.; float cr=texture2D(uNoise,p/40.).r; 
        c=mix(c,(vec3(.55,.64,.70)*(.75+.4*cr))*(uSunCol*max(uSunDir.y,0.)*.28*sh+skyAt(vec3(0.,1.,0.))*2.6),ice*.75);
        gl_FragColor=vec4(applyFog(c,vP),1.);
      }`,
  });
}
export { FSQ_VERT };
