import * as THREE from 'three';
import { G, LIFE_GLSL, LIFE_UNIFORMS, pickG } from '../core/globals.js';

/** 给标准材质注入代码。hooks: { uniforms, vPars, vBegin, vNormal, vEnd, fPars, fColor, fRough, fNormal, fEmissive, transl } */
export function patch(mat, key, h) {
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, h.uniforms || {});
    let v = s.vertexShader, f = s.fragmentShader;
    v = v.replace('#include <common>', `#include <common>\n${h.vPars || ''}`);
    if (h.vNormal) v = v.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${h.vNormal}`);
    if (h.vBegin) v = v.replace('#include <begin_vertex>', `#include <begin_vertex>\n${h.vBegin}`);
    if (h.vEnd) v = v.replace('#include <fog_vertex>', h.vEnd);
    f = f.replace('#include <common>', `#include <common>\n${h.fPars || ''}`);
    if (h.fColor) f = f.replace('#include <color_fragment>', `#include <color_fragment>\n${h.fColor}`);
    if (h.fRough) f = f.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${h.fRough}`);
    if (h.fNormal) f = f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${h.fNormal}`);
    if (h.fEmissive) f = f.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${h.fEmissive}`);
    if (h.fAO) f = f.replace('#include <aomap_fragment>', h.fAO);
    if (h.transl) {
      // 透光：背光面让阳光穿过叶片 / 翼膜（directLight.color 已含阴影）
      f = f.replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>
        ${h.translPars || ''}
        void RE_Direct_T(const in IncidentLight directLight, const in vec3 gp, const in vec3 gn, const in vec3 gv, const in vec3 gc, const in PhysicalMaterial material, inout ReflectedLight reflectedLight){
          RE_Direct_Physical(directLight,gp,gn,gv,gc,material,reflectedLight);
          ${h.transl}
        }
        #undef RE_Direct
        #define RE_Direct RE_Direct_T`);
    }
    s.vertexShader = v;
    s.fragmentShader = f;
  };
  return mat;
}

const W_PARS = `varying vec3 vWP; varying vec3 vWN;`;

/** 浮空岛：三平面岩石 + 苔草 + 沉积色带 + 枯蚀 */
export function terrainMaterial(tex) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  return patch(m, 'terrain', {
    uniforms: { ...LIFE_UNIFORMS, ...pickG('uTime', 'uCorona'), tRock: { value: tex.rock }, tMoss: { value: tex.moss }, tW: { value: tex.weather } },
    vPars: `${W_PARS} attribute float ao; varying float vAO;`,
    vEnd: `vWP=(modelMatrix*vec4(position,1.)).xyz; vWN=normalize(mat3(modelMatrix)*normal); vAO=ao;`,
    fPars: `${W_PARS} varying float vAO; uniform sampler2D tRock,tMoss,tW; uniform float uTime,uCorona; ${LIFE_GLSL}
      vec4 gR,gR2,gM; float gGrass; vec3 gW; vec2 gLife; vec3 gBump;
      vec4 tri(sampler2D t, vec3 p, vec3 w){ return texture2D(t,p.zy)*w.x+texture2D(t,p.xz)*w.y+texture2D(t,p.xy)*w.z; }
      vec3 triN(sampler2D t, vec3 p, vec3 w, vec3 n){ vec2 a=texture2D(t,p.zy).xy*2.-1., b=texture2D(t,p.xz).xy*2.-1., c=texture2D(t,p.xy).xy*2.-1.;
        return vec3(0.,a.y,a.x)*w.x+vec3(b.x,0.,b.y)*w.y+vec3(c.x,c.y,0.)*w.z; }`,
    fColor: `
      vec3 N0=normalize(vWN); gW=pow(abs(N0),vec3(5.)); gW/=gW.x+gW.y+gW.z;
      gR=tri(tRock,vWP*.017,gW); gR2=tri(tRock,vWP*.083+.37,gW); gM=tri(tMoss,vWP*.06,gW);
      float macro=texture2D(tW,vWP.xz*.0016+vWP.y*.0007).r;
      gLife=lifeAt(vWP);
      float hgt=gR.z*.62+gR2.z*.38;
      float band=vWP.y*.052+macro*2.6+gR.w*.7;
      float b1=fract(band), b2=fract(band*.37+.2);
      vec3 rock=mix(vec3(.30,.235,.21),vec3(.60,.50,.42),hgt);
      rock=mix(rock,vec3(.72,.62,.52)*(.6+.6*hgt),smoothstep(.55,.62,b1)*smoothstep(.98,.86,b1)*.75);
      rock=mix(rock,vec3(.50,.25,.17)*(.6+.8*hgt),smoothstep(.2,.3,b2)*smoothstep(.52,.44,b2)*.6);
      rock=mix(rock,vec3(.19,.20,.25)*(.6+hgt),smoothstep(.70,.74,b2)*.5);
      rock*=mix(.45,1.12,smoothstep(.2,.62,gR.z))*mix(.7,1.1,gR2.z);
      gGrass=smoothstep(.52,.74,N0.y+(hgt-.5)*.42+(macro-.5)*.2);
      float mossy=smoothstep(.12,.6,N0.y+(gR.z-.5)*.8+(macro-.5)*.8)*(1.-gGrass);
      vec3 grass=mix(vec3(.10,.20,.10),vec3(.42,.46,.13),gM.z*.75+.25*macro);
      grass=mix(grass,vec3(.60,.42,.13),smoothstep(.5,.78,texture2D(tW,vWP.xz*.0052).g)*.62);
      grass=mix(grass,vec3(.13,.28,.21),smoothstep(.55,.3,macro)*.5);
      vec3 alive=mix(rock,vec3(.16,.20,.09)*(.6+gM.z),mossy*.65); alive=mix(alive,grass*(.55+.75*gM.z),gGrass);
      vec3 dead=mix(vec3(.12,.11,.135),vec3(.33,.30,.33),hgt)*mix(1.,.75+.5*gM.z,gGrass);
      diffuseColor.rgb=mix(dead,alive,gLife.x);
      diffuseColor.rgb*=mix(.35,1.,vAO);`,
    fNormal: `
      { vec3 N0=normalize(vWN); vec3 b=triN(tRock,vWP*.017,gW,N0)*1.0+triN(tRock,vWP*.083+.37,gW,N0)*.8; vec3 g=triN(tMoss,vWP*.06,gW,N0)*.9;
        float far=smoothstep(900.,150.,length(vViewPosition)); b=mix(b*.75,b,far);
        vec3 wn=normalize(N0+mix(b,g,gGrass)*1.0); normal=normalize((viewMatrix*vec4(wn,0.)).xyz); }`,
    fRough: `roughnessFactor=mix(mix(.78,.97,gR.z),.95,gGrass);`,
    fEmissive: `
      { float cr=smoothstep(.36,.16,gR.z)*(1.-gGrass*.7); float pul=.6+.4*sin(uTime*1.3+vWP.x*.02+vWP.z*.03);
        totalEmissiveRadiance+=vec3(1.,.10,.22)*cr*(1.-gLife.x)*pul*1.5;
        totalEmissiveRadiance+=vec3(1.,.66,.26)*max(gLife.y,0.)*1.5*smoothstep(.35,.75,gR.z+.25*gGrass)+vec3(1.,.08,.2)*max(-gLife.y,0.)*2.4; totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.72,.42)*uCorona*gLife.x*.34*(.4+.6*vAO); }`,
    fAO: `reflectedLight.indirectDiffuse*=vAO*vAO*mix(.55,1.,gR.z); reflectedLight.indirectSpecular*=vAO*.4;`,
  });
}

const WIND = `
  uniform float uTime;
  vec3 windAt(vec3 p,float k){ float t=uTime; float g=sin(p.x*.02+t*.9)*.5+.5; return vec3(sin(t*1.7+p.x*.13+p.z*.09)+.5*sin(t*4.1+p.z*.5),sin(t*2.3+p.x*.3)*.35,cos(t*1.4+p.z*.12))*k*(.45+g); }`;

/** 叶片：Alpha 剪裁 + 球形法线 + 透光 + 风 */
export function leafMaterial(map, o = {}) {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.72, metalness: 0, alphaToCoverage: false });
  return patch(m, 'leaf' + (o.key || ''), {
    uniforms: { ...LIFE_UNIFORMS, ...pickG('uTime', 'uCorona'), uA: { value: new THREE.Color(o.a) }, uB: { value: new THREE.Color(o.b) }, uWind: { value: o.wind ?? 0.35 }, uGlow: { value: new THREE.Color(o.glow || '#000') }, uT: { value: o.trans ?? 0.9 }, uLod: { value: o.lod ?? 0.42 } },
    vPars: `varying vec3 vWP; varying vec3 vTint; ${WIND} uniform float uWind; attribute vec3 aInfo; varying vec3 vInfo; ${LIFE_GLSL}`,
    vBegin: `
      { vec3 ip=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz; vec2 lf=lifeAt(ip);
        transformed=mix(vec3(aInfo.z)*0.+transformed*vec3(.82,.94,.82),transformed,lf.x);
        transformed+=windAt(ip+position*2.,uWind)*aInfo.x; vWP=ip; vTint=vec3(fract(ip.x*.137+ip.z*.071),lf); vInfo=aInfo; }`,
    fPars: `varying vec3 vWP; varying vec3 vTint; varying vec3 vInfo; uniform vec3 uA,uB,uGlow; uniform float uT,uTime,uLod,uCorona;`,
    fColor: `
      { vec2 td=vMapUv*512.; float lod=max(0.,.5*log2(max(dot(dFdx(td),dFdx(td)),dot(dFdy(td),dFdy(td))))); diffuseColor.a*=1.+lod*uLod; float k=clamp(vTint.x*.75+vInfo.y*.45-.1,0.,1.); vec3 c=mix(uA,uB,k); float lum=texture2D(map,vMapUv,-1.).r/max(texture2D(map,vMapUv,-1.).a,.25);
        c*=.45+.95*lum; vec3 dead=vec3(.17,.15,.18)*(.5+lum);
        diffuseColor.rgb=mix(dead,c,vTint.y)*mix(.38,1.,vInfo.y); }`,
    fNormal: `normal=normalize(vNormal);`,
    fEmissive: `totalEmissiveRadiance+=vec3(1.,.66,.26)*max(vTint.z,0.)*.9+vec3(1.,.08,.2)*max(-vTint.z,0.)*1.6+uGlow*vTint.y*diffuseColor.a*(.6+.4*sin(uTime*1.1+vWP.x*.2))+diffuseColor.rgb*vec3(1.,.78,.5)*uCorona*vTint.y*.36*vInfo.y;`,
    fAO: `reflectedLight.indirectDiffuse*=mix(.35,1.,vInfo.y); reflectedLight.indirectSpecular*=.25;`,
    translPars: `uniform float dummyT;`,
    transl: `float bk=saturate(dot(-gn,directLight.direction))*.55+pow(saturate(dot(-gv,directLight.direction)),4.)*.9; reflectedLight.directDiffuse+=directLight.color*material.diffuseColor*bk*${(o.trans ?? 0.9).toFixed(2)}*(.25+.75*vInfo.y)*.45;`,
  });
}

export function barkMaterial(tex, color, key) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.92 });
  return patch(m, 'bark' + key, {
    uniforms: { ...LIFE_UNIFORMS, tRock: { value: tex.rock } },
    vPars: `varying vec2 vU; varying vec2 vL; ${LIFE_GLSL}`,
    vBegin: `vU=uv; vL=lifeAt((modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz);`,
    fPars: `varying vec2 vU; varying vec2 vL; uniform sampler2D tRock;`,
    fColor: `{ vec4 r=texture2D(tRock,vU*vec2(1.,.22)); diffuseColor.rgb*=.35+1.05*r.z; diffuseColor.rgb=mix(vec3(.10,.09,.11)*(.5+r.z),diffuseColor.rgb,vL.x); }`,
    fAO: `reflectedLight.indirectDiffuse*=.7;`,
  });
}
