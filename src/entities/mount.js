import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch } from '../world/materials.js';
import { G, pickG } from '../core/globals.js';
import { clamp01, mulberry32 } from '../core/math.js';

const SPAN = 7.7, ROOT = 0.7;
const zL = (u) => -1.55 - 0.95 * Math.sin(u * 2.3) + 4.0 * Math.pow(u, 2.3);
const chord = (u) => 3.5 * (1 - Math.pow(u, 1.25) * 0.93) + 0.12 * Math.abs(Math.sin(u * 22));

/** 单侧翼：翼膜 + 四层羽片。aW = (翼展距离, 侧, 柔度, 随机)，aP = (部位, 遮蔽) */
function wingGeometry(side, detail) {
  const pos = [], uv = [], aW = [], aP = [], idx = [], rnd = mulberry32(side > 0 ? 5 : 6);
  const push = (x, y, z, u, v, flex, id, part, ao) => { pos.push(x * side, y, z); uv.push(u, v); aW.push(Math.max(0, x - ROOT), side, flex, id); aP.push(part, ao); return pos.length / 3 - 1; };
  const tri = (a, b, c) => (side > 0 ? idx.push(a, b, c) : idx.push(a, c, b));
  const NU = detail ? 46 : 16, NV = detail ? 20 : 8;
  for (const top of [1, -1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= NU; i++) {
      const u = i / NU, x = ROOT - 0.25 + u * (SPAN + 0.25);
      for (let j = 0; j <= NV; j++) {
        const v = Math.pow(j / NV, 1.5), c = chord(u), z = zL(u) + v * c;
        const bone = 0.085 * (1 - u * 0.82) * Math.exp(-Math.pow((v - 0.07) / 0.09, 2));
        const foil = (v < 0.001 ? 0 : 1) * (0.12 * Math.min(1, v * 14) * (1 - u * 0.9) * Math.sin(Math.PI * Math.pow(v, 0.55)) + bone);
        const camber = 0.22 * Math.sin(v * 3.1) * (1 - u * 0.5);
        const rib = detail ? 0.022 * Math.pow(Math.abs(Math.sin((u * 6.5 + v * 1.1) * Math.PI)), 12) : 0;
        push(x, 0.14 + camber + top * (foil * (v > 0.985 ? 0 : 1) + 0.008 + rib), z, u, v, v * v * 0.12 * u, 0, 1, 0.75 + 0.25 * Math.min(1, u * 3));
      }
    }
    const w = NV + 1;
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
      const a = base + i * w + j;
      if (top > 0) { tri(a, a + 1, a + w); tri(a + 1, a + w + 1, a + w); } else { tri(a, a + w, a + 1); tri(a + 1, a + w, a + w + 1); }
    }
  }
  const feather = (bx, by, bz, dx, dz, len, wid, lift, tone, ao) => {
    const L = detail ? 9 : 4, id = rnd(), b0 = pos.length / 3, l = Math.hypot(dx, dz);
    dx /= l; dz /= l;
    for (let k = 0; k <= L; k++) {
      const t = k / L, w = wid * Math.pow(Math.sin(Math.PI * Math.min(0.985, 0.12 + t * 0.87)), 0.62) * (1 - t * 0.25);
      const curve = t * t * 0.18 * len, y = by + lift * t - t * t * len * 0.05;
      const cx = bx + dx * len * t + dz * -curve * 0.5, cz = bz + dz * len * t;
      for (const s of [-1, 0, 1]) push(cx + dz * w * s, y - Math.abs(s) * w * 0.22, cz - dx * w * s, tone, t, t * t * len * 0.3, id, 2 + (s * 0.5 + 0.5) * 0.9, ao);
    }
    for (let k = 0; k < L; k++) for (let s = 0; s < 2; s++) { const a = b0 + k * 3 + s; tri(a, a + 3, a + 1); tri(a + 1, a + 3, a + 4); }
  };
  const rows = detail ? [[0.97, 34, 1, 0.0], [0.72, 27, 0.72, 0.07], [0.48, 22, 0.56, 0.1], [0.26, 17, 0.42, 0.1]] : [[0.95, 13, 1, 0]];
  for (const [v, cnt, k, dy] of rows)
    for (let i = 0; i < cnt; i++) {
      const u = 0.03 + ((i + 0.5) / cnt) * 0.95, x = ROOT + u * (SPAN - 0.05), z = zL(u) + chord(u) * (v - 0.06);
      const len = (1.1 + 1.75 * Math.sin(0.35 + u * 2.35)) * k * (0.93 + rnd() * 0.14);
      feather(x, 0.17 + dy + 0.2 * Math.sin(v * 3.1) * (1 - u * 0.5) + rnd() * 0.015, z, 0.06 + Math.pow(u, 1.6) * 1.25, 1, len, (detail ? 0.2 : 0.42) * (0.85 + 0.4 * k), 0.05 * k, u, 0.55 + 0.45 * (1 - v * 0.3));
    }
  for (let i = 0; i < 7; i++) { // 翼尖初级飞羽
    const t = i / 6;
    feather(ROOT + SPAN * (0.9 + t * 0.09), 0.17, zL(0.93 + t * 0.06) + 0.12 * i, 1.7 - t * 0.9, 0.55 + t * 0.8, 2.7 - Math.abs(t - 0.35) * 1.1, 0.17, 0.12, 1, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aW', new THREE.Float32BufferAttribute(aW, 4));
  g.setAttribute('aP', new THREE.Float32BufferAttribute(aP, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** 尾羽与两条长飘带 */
function tailGeometry(detail) {
  const pos = [], uv = [], aW = [], aP = [], idx = [];
  const strip = (x0, y0, z0, ang, len, wid, part, id) => {
    const L = detail ? 26 : 8, b = pos.length / 3;
    for (let k = 0; k <= L; k++) {
      const t = k / L, w = wid * (part === 3 ? (0.35 + Math.pow(Math.sin(Math.PI * Math.min(1, 0.05 + t * 0.95)), 0.7) * (0.35 + t * 1.3)) : Math.pow(Math.sin(Math.PI * Math.min(0.98, 0.1 + t * 0.88)), 0.6));
      for (const s of [-1, 0, 1]) {
        pos.push(x0 + Math.sin(ang) * len * t + s * w * Math.cos(ang), y0 - Math.abs(s) * w * 0.15, z0 + Math.cos(ang) * len * t - s * w * Math.sin(ang));
        uv.push(1, t); aW.push(0, id % 2 ? 1 : -1, t * t * len * (part === 3 ? 0.34 : 0.16), id * 0.37); aP.push(2 + (s * 0.5 + 0.5) * 0.9, 1);
      }
    }
    for (let k = 0; k < L; k++) for (let s = 0; s < 2; s++) { const a = b + k * 3 + s; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); }
  };
  for (let i = 0; i < 9; i++) { const a = (i / 8 - 0.5) * 1.5; strip(a * 0.12, 0.02 + i * 0.002, 7.2 + Math.abs(a) * -0.6, a, 2.9 - Math.abs(a) * 0.9, 0.24, 2, i); }
  for (const s of [-1, 1]) for (let i = 0; i < (detail ? 9 : 4); i++) { // 颊羽冠：从腮后向外后方展开
    const t = i / (detail ? 8 : 3), L = detail ? 9 : 4, b = pos.length / 3, len = 1.05 + 0.75 * Math.sin(0.5 + t * 2.1), el = -0.62 + t * 1.55, ox = 0.4 - Math.abs(t - 0.45) * 0.16, oy = -0.08 + t * 0.62, oz = -3.78 + Math.abs(t - 0.4) * 0.12;
    const d = [Math.cos(el) * 0.62, Math.sin(el) * 0.62, 0.8], w = 0.15;
    for (let k = 0; k <= L; k++) { const q = k / L, ww = w * Math.pow(Math.sin(Math.PI * Math.min(0.985, 0.14 + q * 0.85)), 0.6); for (const c of [-1, 0, 1]) { pos.push(s * (ox + d[0] * len * q * (1 - q * 0.25) - Math.sin(el) * ww * c), oy + d[1] * len * q * (1 - q * 0.2) + Math.cos(el) * ww * c, oz + d[2] * len * q - Math.abs(c) * ww * 0.2); uv.push(0.55 + t * 0.4, q); aW.push(0, s, q * q * 0.16, t + i * 0.13); aP.push(2 + (c * 0.5 + 0.5) * 0.9, 0.6 + 0.4 * q); } }
    for (let k = 0; k < L; k++) for (let c = 0; c < 2; c++) { const a = b + k * 3 + c; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); }
  }
  strip(0.12, 0.04, 7.6, 0.13, 7.2, 0.2, 3, 21); strip(-0.12, 0.04, 7.6, -0.13, 7.2, 0.2, 3, 22);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aW', new THREE.Float32BufferAttribute(aW, 4));
  g.setAttribute('aP', new THREE.Float32BufferAttribute(aP, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function bodyGeometry(d) {
  const g = new THREE.BufferGeometry(), c = d.position.length / 3;
  const uv = new Float32Array(c * 2), w = new Float32Array(c * 4), p = new Float32Array(c * 2);
  for (let i = 0; i < c; i++) {
    const x = d.position[i * 3], y = d.position[i * 3 + 1], z = d.position[i * 3 + 2];
    uv[i * 2] = Math.atan2(x, y) / 6.283 + 0.5; uv[i * 2 + 1] = z * 0.12;
    w[i * 4 + 1] = Math.sign(x);
    p[i * 2 + 1] = d.ao[i];
  }
  g.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(d.normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aW', new THREE.BufferAttribute(w, 4));
  g.setAttribute('aP', new THREE.BufferAttribute(p, 2));
  g.setIndex(new THREE.BufferAttribute(d.index, 1));
  return g;
}

const DEFORM = /* glsl */ `
attribute vec4 aW; attribute vec2 aP;
uniform float uTime,uPh,uAmp,uFold,uBank,uPitchBend,uYawBend;
varying vec2 vU; varying vec3 vOP; varying vec4 vW; varying vec2 vP;
mat3 dRot;
vec3 deform(vec3 p){
  float ph=uPh, amp=uAmp, fold=uFold, t=uTime; dRot=mat3(1.);
  #ifdef USE_INSTANCING
    float rid=fract(instanceMatrix[3].x*.013+instanceMatrix[3].z*.007); ph=t*(3.2+rid*1.4)+rid*40.; amp=.22+.5*smoothstep(.3,.8,sin(t*.35+rid*30.)*.5+.5); fold=0.; t+=rid*20.;
  #endif
  // 尾部波动
  float zt=max(p.z-1.5,0.); float wave=sin(t*2.4-zt*.42);
  p.y+=wave*zt*zt*.011+uPitchBend*zt*zt*.018; p.x+=sin(t*1.7-zt*.33)*zt*zt*.007+uYawBend*zt*zt*.02;
  float zh=max(-p.z-2.2,0.); p.y+=-uPitchBend*zh*zh*.05+sin(ph)*amp*.03*zh; p.x+=-uYawBend*zh*zh*.05;
  float s=aW.x;
  if(s>0.){
    float side=aW.y, u=s/7.7; float ds=s/7.; vec2 q=vec2(0.); float th=0.;
    for(int i=0;i<7;i++){ float k=(float(i)+.5)*ds/7.7;
      th=.17-.34*k*k+amp*(.62*sin(ph)*(1.-k*.3)+.95*k*sin(ph-1.35*k-.35))+uBank*side*.22*(.3+k)-fold*.35*k;
      q+=vec2(cos(th),sin(th))*ds; }
    float off=p.y-.14; float zc=p.z-.6;
    float tw=amp*.34*cos(ph-1.2*u)*u; off-=zc*tw;
    float sw=fold*(.18+.62*u);
    p=vec3(side*(.7+q.x*cos(sw)-sin(th)*off), .14+q.y+cos(th)*off, p.z+q.x*sin(sw)*1.05+fold*u*.7);
    float c_=cos(th*side), s_=sin(th*side); dRot=mat3(c_,s_,0.,-s_,c_,0.,0.,0.,1.);
  }
  float fl=aW.z; if(fl>0.){ p.y+=fl*(.16*sin(t*7.+aW.w*40.+p.z*.8)+.10*sin(t*12.+aW.w*90.))-fl*amp*.55*cos(ph-1.3); p.x+=fl*.12*sin(t*5.+aW.w*30.+p.z*.6); }
  return p;
}`;

export function mountMaterial(tex, key = '') {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.45, metalness: 0, side: THREE.DoubleSide, sheen: 0.5, sheenRoughness: 0.5, sheenColor: new THREE.Color('#ffd9c0') });
  const u = {
    uPh: { value: 0 }, uAmp: { value: 0.4 }, uFold: { value: 0 }, uBank: { value: 0 }, uPitchBend: { value: 0 }, uYawBend: { value: 0 }, uGlow: { value: 0.5 }, uHit: { value: 0 },
    tScale: { value: tex.scale }, tW: { value: tex.weather },
  };
  m.userData.u = u;
  patch(m, 'mount' + key, {
    uniforms: { ...u, ...pickG('uTime') },
    vPars: DEFORM,
    vNormal: `vec3 dP=deform(position); objectNormal=dRot*objectNormal;`,
    vBegin: `transformed=dP; vU=uv; vOP=position; vW=aW; vP=aP;`,
    fPars: `varying vec2 vU; varying vec3 vOP; varying vec4 vW; varying vec2 vP; uniform sampler2D tScale,tW; uniform float uGlow,uTime,uHit; float gTr; vec3 gEm; float gH;`,
    fColor: `
      { vec3 ivory=vec3(.86,.77,.66), coral=vec3(.80,.17,.07), crim=vec3(.36,.022,.045), ink=vec3(.045,.05,.12), gold=vec3(1.,.55,.16);
        vec3 c; gTr=0.; gEm=vec3(0.); gH=.5; float part=vP.x; float pulse=.55+.45*sin(uTime*2.2-vOP.z*1.1-abs(vOP.x)*.8);
        if(part<.5){ // 躯干
          float up=vOP.y-.05-.02*vOP.z; float nz=texture2D(tW,vOP.xz*.13+vOP.y*.1).g; float n2=texture2D(tW,vOP.zy*.33).r;
          float back=smoothstep(-.05,.34,up+(nz-.5)*.55);
          vec4 sc=texture2D(tScale,vec2(vU.x*1.5,vOP.z*.17)); gH=sc.z;
          c=mix(ivory*(.8+.25*n2),mix(coral,crim,smoothstep(.45,.62,n2+sin(vOP.z*3.6+abs(vOP.x)*2.4)*.16)),back);
          c=mix(c,ink,smoothstep(.62,.8,back*nz+smoothstep(.45,.9,vOP.y)*.35)*.85);
          float head=smoothstep(-3.3,-4.,vOP.z); float hornM=max(smoothstep(.72,.95,vOP.y)*smoothstep(-1.2,-1.8,vOP.z), smoothstep(.62,.8,abs(vOP.x))*head*step(.12,vOP.y));
          c=mix(c,mix(ink*1.5,vec3(.95,.72,.4),smoothstep(-3.6,-1.7,vOP.z)),hornM);
          c*=mix(.62,1.08,sc.z);
          float ln=abs(abs(vOP.x)-.42-.1*sin(vOP.z*1.7))-.02; float lm=smoothstep(.035,.0,ln)*smoothstep(-.2,.15,vOP.y)*smoothstep(-3.6,-2.4,vOP.z)*smoothstep(6.,2.,vOP.z);
          float dots=smoothstep(.12,.06,length(vec2(fract(vOP.z*2.2)-.5,(vOP.y+.18)*2.2)))*step(.3,abs(vOP.x))*smoothstep(4.,1.,abs(vOP.z));
          gEm=gold*(lm*1.5+dots*2.)*(.25+uGlow*1.6)*pulse;
          vec3 e=vec3(abs(vOP.x)-.43,vOP.y-.37,vOP.z+4.68); float ed=length(e*vec3(.7,1.25,.8)); float eye=smoothstep(.125,.112,ed); c=mix(c,ink*.4,smoothstep(.22,.12,ed));
          c=mix(c,vec3(.01),eye); gEm+=mix(vec3(1.,.62,.1),vec3(.9,.12,.02),smoothstep(.03,.12,ed))*eye*smoothstep(.012,.026,abs(e.z)+abs(e.y)*.12)*(1.1+uGlow*1.2);
        } else if(part<1.5){ // 翼膜
          float u=vU.x,v=vU.y; float w1=texture2D(tW,vec2(u*1.7,v*.5)).g, w2=texture2D(tW,vec2(u*.6,v*1.6)+.3).r;
          float rib=pow(abs(sin((u*6.5+v*1.1)*3.14159)),14.); float ven=smoothstep(.46,.5,w1)*smoothstep(.54,.5,w1);
          c=mix(ivory,coral,smoothstep(.12,.55,u+(w2-.5)*.4+v*.15)); c=mix(c,crim,smoothstep(.45,1.,u+(w1-.5)*.35));
          c=mix(c,ink,smoothstep(.16,.03,v)*.8); c=mix(c,ink*1.6,rib*.55); gH=texture2D(tScale,vec2(u*4.,v*1.6)).z; c*=mix(.8,1.1,gH);
          gTr=(1.-rib*.7)*smoothstep(.08,.25,v)*(.55+u*.6);
          gEm=gold*(ven*.5*smoothstep(.1,.5,v)+rib*.12)*uGlow*pulse*1.6;
        } else { // 羽片
          float t=vU.y,tone=vU.x; float ax=abs((part-2.)/.9*2.-1.); float barb=.5+.5*sin(t*150.+ax*26.);
          c=mix(ivory*1.02,coral,smoothstep(.15,.72,t*.75+tone*.42)); c=mix(c,crim,smoothstep(.62,1.05,t*.72+tone*.42));
          float eyeR=length(vec2(ax*.62,(t-.86)*4.2)); c=mix(c,ink,smoothstep(.52,.44,eyeR)); c=mix(c,vec3(.02,.33,.40),smoothstep(.34,.27,eyeR));
          c=mix(c,ink*1.4,smoothstep(.10,.02,ax)*.7); c*=.80+.2*barb; gH=barb;
          gEm=(gold*smoothstep(.17,.08,eyeR)*2.4+gold*smoothstep(.06,.0,abs(eyeR-.42))*.9+gold*smoothstep(.08,.0,ax)*.35*t)*(.12+uGlow*1.5)*pulse;
          gTr=.62*(.35+t*.65);
        }
        diffuseColor.rgb=c*mix(.38,1.,vP.y); }`,
    fRough: `roughnessFactor=mix(.5,.3,gH);`,
    fNormal: `if(vP.x<.5){ vec2 b=texture2D(tScale,vec2(vU.x*1.5,vOP.z*.17)).xy*2.-1.; vec3 tx=normalize(cross(vec3(0.,1.,.01),normal)); normal=normalize(normal+tx*b.x*.55+cross(normal,tx)*b.y*.55); }`,
    fEmissive: `totalEmissiveRadiance+=gEm+vec3(1.,.25,.15)*uHit*.8;`,
    fAO: `reflectedLight.indirectDiffuse*=mix(.4,1.,vP.y); reflectedLight.indirectSpecular*=mix(.3,1.,vP.y);`,
    transl: `reflectedLight.directDiffuse+=directLight.color*pow(material.diffuseColor+.02,vec3(.72))*vec3(1.1,.62,.5)*saturate(dot(-gn,directLight.direction)*.8+.2)*gTr*.42;`,
  });
  // 阴影也要跟着变形
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, pickG('uTime'));
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${DEFORM}`).replace('#include <begin_vertex>', `vec3 transformed=deform(position);`);
  };
  depth.customProgramCacheKey = () => 'mountDepth';
  m.userData.depth = depth;
  return m;
}

export class CreatureLib {
  constructor(tex) { this.tex = tex; }
  load() {
    return new Promise((res, rej) => {
      const w = new Worker(new URL('./creatureWorker.js', import.meta.url), { type: 'module' });
      w.onerror = rej;
      w.onmessage = (e) => {
        const d = e.data;
        this.mountGeo = mergeGeometries([bodyGeometry(d.hi), wingGeometry(1, true), wingGeometry(-1, true), tailGeometry(true)]);
        this.flockGeo = mergeGeometries([bodyGeometry(d.lo), wingGeometry(1, false), wingGeometry(-1, false), tailGeometry(false)]);
        const r = new THREE.BufferGeometry();
        r.setAttribute('position', new THREE.BufferAttribute(d.rider.position, 3));
        r.setAttribute('normal', new THREE.BufferAttribute(d.rider.normal, 3));
        const col = new Float32Array(d.rider.position.length), em = new Float32Array(d.rider.part.length);
        const pal = ['#2b2a33', '#4a2a22', '#1c1a20', '#d19a3e', '#e9e0d2', '#ffb040', '#d8c6a8', '#7a1a1c'].map((c) => new THREE.Color(c));
        d.rider.part.forEach((p, i) => { const c = pal[p], a = 0.35 + 0.65 * d.rider.ao[i]; col.set([c.r * a, c.g * a, c.b * a], i * 3); em[i] = p === 5 ? 1 : p === 3 ? 0.02 : 0; });
        r.setAttribute('color', new THREE.BufferAttribute(col, 3));
        r.setAttribute('aEm', new THREE.BufferAttribute(em, 1));
        r.setIndex(new THREE.BufferAttribute(d.rider.index, 1));
        this.riderGeo = r;
        w.terminate();
        res(this);
      };
      w.postMessage(0);
    });
  }
}

/** 主角坐骑：网格 + 骑手 + 披风 */
export class Mount extends THREE.Group {
  constructor(lib) {
    super();
    this.mat = mountMaterial(lib.tex);
    this.u = this.mat.userData.u;
    this.mesh = new THREE.Mesh(lib.mountGeo, this.mat);
    this.mesh.customDepthMaterial = this.mat.userData.depth;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.add(this.mesh);
    this.ph = 0;

    const rm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 });
    patch(rm, 'rider', { vPars: 'attribute float aEm; varying float vEm;', vBegin: 'vEm=aEm;', fPars: 'varying float vEm;', fEmissive: 'totalEmissiveRadiance+=vec3(1.,.55,.15)*vEm*1.6;' });
    this.rider = new THREE.Mesh(lib.riderGeo, rm);
    this.rider.position.set(0, 0.86, -1.15);
    this.rider.scale.setScalar(1.22);
    this.rider.castShadow = true;
    this.add(this.rider);
    // 鞍与缰
    const leather = new THREE.MeshStandardMaterial({ color: '#3a2018', roughness: 0.6 }), brass = new THREE.MeshStandardMaterial({ color: '#d9a243', roughness: 0.3, metalness: 0.9 });
    const saddle = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12, 0, 6.29, 0, 1.5), leather);
    saddle.scale.set(0.56, 0.24, 0.95); saddle.position.set(0, 0.7, -1.05);
    const girth = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.05, 6, 40), brass);
    girth.scale.set(1.04, 0.83, 1); girth.position.set(0, 0.0, -1.35);
    this.add(saddle, girth);
    for (const s of [-1, 1]) {
      const c = new THREE.CatmullRomCurve3([new THREE.Vector3(0.24 * s, 1.24, -2.18), new THREE.Vector3(0.42 * s, 0.86, -3.1), new THREE.Vector3(0.42 * s, 0.2, -4.35)]);
      this.add(new THREE.Mesh(new THREE.TubeGeometry(c, 16, 0.02, 5), leather));
    }
    this.cape = new Cape();
  }

  /** s: { flap 0..1, fold, bank, pitchRate, yawRate, glow } */
  animate(dt, s) {
    const u = this.u;
    this.ph += dt * (2.4 + s.flap * 6.4);
    u.uPh.value = this.ph;
    const k = 1 - Math.exp(-dt * 5);
    u.uAmp.value += (0.1 + s.flap * 0.62 - u.uAmp.value) * k;
    u.uFold.value += (s.fold - u.uFold.value) * k;
    u.uBank.value += (s.bank - u.uBank.value) * k;
    u.uPitchBend.value += (s.pitchRate - u.uPitchBend.value) * k;
    u.uYawBend.value += (s.yawRate - u.uYawBend.value) * k;
    u.uGlow.value += (s.glow - u.uGlow.value) * k;
    this.updateMatrixWorld();
    this.cape.update(dt, this);
  }

  /** 翼尖世界坐标（与着色器同一套积分） */
  wingTip(side, out) {
    const u = this.u, s = SPAN + 1.6, ds = s / 7;
    let x = 0, y = 0;
    for (let i = 0; i < 7; i++) {
      const k = ((i + 0.5) * ds) / 7.7;
      const th = 0.17 - 0.34 * k * k + u.uAmp.value * (0.62 * Math.sin(this.ph) * (1 - k * 0.3) + 0.95 * k * Math.sin(this.ph - 1.35 * k - 0.35)) + u.uBank.value * side * 0.22 * (0.3 + k) - u.uFold.value * 0.35 * k;
      x += Math.cos(th) * ds; y += Math.sin(th) * ds;
    }
    const sw = u.uFold.value * 0.92;
    return out.set(side * (0.7 + x * Math.cos(sw)), 0.14 + y, 3.4 + x * Math.sin(sw) * 1.05).applyMatrix4(this.matrixWorld);
  }
}

/** 披风：Verlet 布料，在世界坐标里模拟 */
class Cape {
  constructor() {
    this.W = 9; this.H = 17; this.len = 3.9;
    const n = this.W * this.H;
    this.p = new Float32Array(n * 3); this.q = new Float32Array(n * 3);
    this.ready = false;
    const g = new THREE.BufferGeometry(), uv = [], idx = [];
    for (let j = 0; j < this.H; j++) for (let i = 0; i < this.W; i++) uv.push(i / (this.W - 1), j / (this.H - 1));
    for (let j = 0; j < this.H - 1; j++) for (let i = 0; i < this.W - 1; i++) { const a = j * this.W + i; idx.push(a, a + 1, a + this.W, a + 1, a + this.W + 1, a + this.W); }
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const m = new THREE.MeshStandardMaterial({ color: '#c21d1f', roughness: 0.75, side: THREE.DoubleSide });
    patch(m, 'cape', {
      vPars: 'varying vec2 vU;', vBegin: 'vU=uv;', fPars: 'varying vec2 vU; float gT;',
      fColor: `{ float b=smoothstep(.06,.045,min(vU.x,1.-vU.x))+smoothstep(.955,.965,vU.y)*step(vU.y,.985); float d=abs(vU.x-.5)+abs(fract(vU.y*5.)-.5)*.25; float mo=smoothstep(.02,.0,abs(d-.12))*step(.2,vU.y);
        diffuseColor.rgb=mix(diffuseColor.rgb*(1.-.45*vU.y),vec3(.95,.62,.2),clamp(b+mo*.7,0.,1.)); }`,
      transl: `reflectedLight.directDiffuse+=directLight.color*material.diffuseColor*saturate(dot(-gn,directLight.direction))*.4;`,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.v = new THREE.Vector3(); this.last = new THREE.Vector3(); this.acc = 0;
  }
  update(dt, mount) {
    const { W, H, p, q, v } = this, L = this.len / (H - 1), D = 0.78 / (W - 1);
    const anchor = (i) => { const a = (i / (W - 1) - 0.5) * 2; return v.set(a * 0.3, 1.66 - Math.abs(a) * 0.03, -1.24 + (1 - a * a) * 0.1).applyMatrix4(mount.matrixWorld); };
    anchor(4);
    if (!this.ready || v.distanceTo(this.last) > 40) {
      const b = new THREE.Vector3(0, 0, 1).transformDirection(mount.matrixWorld);
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { anchor(i).addScaledVector(b, j * L); const k = (j * W + i) * 3; p[k] = q[k] = v.x; p[k + 1] = q[k + 1] = v.y; p[k + 2] = q[k + 2] = v.z; }
      this.ready = true;
    }
    anchor(4); this.last.copy(v);
    const t = G.uTime.value, st = Math.min(dt, 1 / 30), n = W * H;
    // 随体平移一部分，避免高速飞行时布料被拉成直线
    for (let k = W; k < n; k++) {
      const a = k * 3, j = (k / W) | 0, f = Math.min(1, j / H);
      const wx = Math.sin(t * 9 - j * 0.55 + (k % W) * 0.5), wy = Math.sin(t * 7.3 - j * 0.62 + (k % W) * 0.35);
      for (let c = 0; c < 3; c++) {
        const vel = (p[a + c] - q[a + c]) * 0.9;
        q[a + c] = p[a + c];
        p[a + c] += vel + (c === 1 ? -4 + wy * 26 * f : c === 0 ? wx * 20 * f : wx * 8 * f) * st * st;
      }
    }
    const link = (a, b, r, hard) => {
      a *= 3; b *= 3;
      const x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2], d = Math.sqrt(x * x + y * y + z * z) || 1e-5, f = ((d - r) / d) * (hard ? 1 : 0.5);
      if (!hard) { p[a] += x * f; p[a + 1] += y * f; p[a + 2] += z * f; }
      p[b] -= x * f; p[b + 1] -= y * f; p[b + 2] -= z * f;
    };
    for (let i = 0; i < W; i++) { anchor(i); p[i * 3] = v.x; p[i * 3 + 1] = v.y; p[i * 3 + 2] = v.z; }
    for (let it = 0; it < 3; it++) {
      for (let j = 1; j < H; j++) for (let i = 0; i < W; i++) link((j - 1) * W + i, j * W + i, L, true);
      for (let j = 1; j < H; j++) for (let i = 1; i < W; i++) link(j * W + i - 1, j * W + i, D * (1 + j * 0.055), false);
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

export const flapFromThrust = (thrust, climb) => clamp01(0.18 + thrust * 0.6 + Math.max(0, climb) * 0.5);
