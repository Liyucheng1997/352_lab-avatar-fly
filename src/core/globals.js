import * as THREE from 'three';

const v4 = (x = 0, y = 0, z = 0, w = 0) => ({ value: new THREE.Vector4(x, y, z, w) });
const v3 = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) });
const f = (v = 0) => ({ value: v });

/** 全局共享 uniform：所有材质引用同一份对象，改一处处处生效 */
export const G = {
  uTime: f(0),
  uSunDir: v3(0.5, 0.3, -0.8),
  uSunCol: v3(1, 1, 1), // 已乘强度
  uZenith: v3(), uHorizon: v3(), uGround: v3(), uGlow: v3(), uFogCol: v3(),
  uCloudLit: v3(), uCloudDark: v3(),
  uFogDen: f(0.0002),
  uStars: f(0),
  uEclipse: f(0), // 0 无日蚀，1 日全食
  uCorona: f(0),
  uSunDisk: f(1),
  uAurora: f(0),
  uBlight: v4(0, 0, 0, 0), // 枯蚀波：中心 xyz，半径 w
  uPur: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0)) }, // 净化波
  uWaveGlow: f(0), // 净化波前的亮度，波停下后归零
  uShock: v4(0, 0, 0, 0), // 冲开云海的冲击波：中心 xz，半径 z，强度 w
  uPlayer: v3(),
};

export const pickG = (...k) => Object.fromEntries(k.map((n) => [n, G[n]]));

/** 生命/枯蚀：x = 生机 0..1，y = 波前辉光 */
export const LIFE_GLSL = /* glsl */ `
uniform vec4 uBlight;
uniform vec4 uPur[4];
uniform float uWaveGlow;
vec2 lifeAt(vec3 p){
  float wob = sin(p.x*.031+p.z*.017)*14. + sin(p.z*.043-p.y*.05)*10. + sin(p.x*.11+p.y*.09)*4.;
  float db = distance(p, uBlight.xyz) + wob - uBlight.w;
  float dead = smoothstep(20., -30., db) * step(1., uBlight.w);
  float glow = exp(-abs(db)/16.) * step(1., uBlight.w) * -1.;
  for(int i=0;i<4;i++){
    if(uPur[i].w < 1.) continue;
    float d = distance(p, uPur[i].xyz) + wob - uPur[i].w;
    float in_ = smoothstep(20., -30., d);
    float g = exp(-abs(d+6.)/14.) * dead * uWaveGlow;
    glow = max(glow*(1.-in_), 0.) + g + min(glow,0.)*(1.-in_);
    dead *= 1. - in_;
  }
  return vec2(1. - dead, glow);
}`;
export const LIFE_UNIFORMS = pickG('uBlight', 'uPur', 'uWaveGlow');

const c = (hex, k = 1) => {
  const col = new THREE.Color(hex);
  return [col.r * k, col.g * k, col.b * k];
};

// 天光预设：黄金时刻 / 日蚀 / 星夜 / 黎明新生
export const MOODS = {
  golden: {
    sunCol: c('#ffc98a', 5.6), zenith: c('#2a62b4', 0.62), horizon: c('#ffc79a', 0.95), ground: c('#8d7fa8', 0.6),
    glow: c('#ff9a4a', 1.5), fogCol: c('#e8b49c', 0.72), cloudLit: c('#ffdcb8', 1.0), cloudDark: c('#7d86c0', 0.62),
    fogDen: 0.00017, stars: 0.05, corona: 0, sunDisk: 1, aurora: 0, exposure: 0.92, ambient: 1.0,
  },
  eclipse: {
    sunCol: c('#a3adff', 1.9), zenith: c('#10143a', 0.62), horizon: c('#7a2c42', 0.5), ground: c('#1a1430', 0.5),
    glow: c('#ff3a48', 0.32), fogCol: c('#4a3048', 0.45), cloudLit: c('#b9a4d8', 0.85), cloudDark: c('#4a4270', 0.62),
    fogDen: 0.00025, stars: 0.8, corona: 1, sunDisk: 0, aurora: 0.25, exposure: 1.42, ambient: 1.7,
  },
  night: {
    sunCol: c('#9fc0ff', 1.7), zenith: c('#07102e', 0.75), horizon: c('#2a5a86', 0.5), ground: c('#0e1c36', 0.6),
    glow: c('#6aa0ff', 0.3), fogCol: c('#1e3c60', 0.5), cloudLit: c('#9db8ff', 0.62), cloudDark: c('#182a55', 0.6),
    fogDen: 0.00016, stars: 1, corona: 0, sunDisk: 0.02, aurora: 1, exposure: 1.3, ambient: 1.0,
  },
  dawn: {
    sunCol: c('#ffe2b8', 6.4), zenith: c('#2f7ad0', 0.8), horizon: c('#ffd9b0', 1.05), ground: c('#8fa6c8', 0.6),
    glow: c('#ffb868', 1.5), fogCol: c('#f0cdb0', 0.72), cloudLit: c('#ffeeda', 1.05), cloudDark: c('#93a6dc', 0.66),
    fogDen: 0.00007, stars: 0, corona: 0, sunDisk: 1, aurora: 0, exposure: 0.92, ambient: 1.1,
  },
};

/** 当前天光状态，向目标预设平滑过渡 */
export class Mood {
  constructor() {
    this.cur = structuredClone(MOODS.golden);
    this.from = structuredClone(this.cur);
    this.to = MOODS.golden;
    this.t = 1;
    this.dur = 1;
    this.changed = true;
  }
  set(name, dur = 0) {
    this.from = structuredClone(this.cur);
    this.to = MOODS[name];
    this.dur = Math.max(dur, 1e-4);
    this.t = 0;
  }
  update(dt) {
    this.changed = this.t < 1;
    if (this.t < 1) {
      this.t = Math.min(1, this.t + dt / this.dur);
      const k = this.t * this.t * (3 - 2 * this.t);
      for (const key in this.to) {
        const a = this.from[key], b = this.to[key];
        this.cur[key] = Array.isArray(b) ? b.map((v, i) => a[i] + (v - a[i]) * k) : a + (b - a) * k;
      }
    }
    const m = this.cur;
    G.uSunCol.value.fromArray(m.sunCol);
    G.uZenith.value.fromArray(m.zenith);
    G.uHorizon.value.fromArray(m.horizon);
    G.uGround.value.fromArray(m.ground);
    G.uGlow.value.fromArray(m.glow);
    G.uFogCol.value.fromArray(m.fogCol);
    G.uCloudLit.value.fromArray(m.cloudLit);
    G.uCloudDark.value.fromArray(m.cloudDark);
    G.uFogDen.value = m.fogDen;
    G.uStars.value = m.stars;
    G.uCorona.value = m.corona;
    G.uSunDisk.value = m.sunDisk;
    G.uAurora.value = m.aurora;
  }
}
