import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch } from '../world/materials.js';
import { pickG } from '../core/globals.js';
import { mulberry32 } from '../core/math.js';
import { shardGeometry, obsidianMaterial, coreGeometry } from './crystal.js';

/** 带倒角与刻槽的石环弧段。截面沿圆弧放样 */
function arc(R, w, d, a0, a1, segs, jitter = 0) {
  const prof = [[-1, -0.8], [-0.8, -1], [0.8, -1], [1, -0.8], [1, -0.32], [0.86, -0.24], [0.86, 0.24], [1, 0.32], [1, 0.8], [0.8, 1], [-0.8, 1], [-1, 0.8], [-1, 0.32], [-0.86, 0.24], [-0.86, -0.24], [-1, -0.32]];
  const g = new THREE.BufferGeometry(), p = [], e = [], n = prof.length, P = (i, k) => { const a = a0 + ((a1 - a0) * i) / segs, [u, v] = prof[k % n], r = R + u * w * (1 + jitter * Math.sin(i * 2.1 + k)); return [Math.cos(a) * r, Math.sin(a) * r, v * d]; };
  const em = (k) => (k % n === 5 || k % n === 13 ? 1 : 0);
  for (let i = 0; i < segs; i++) for (let k = 0; k < n; k++) {
    const a = P(i, k), b = P(i, k + 1), c = P(i + 1, k), q = P(i + 1, k + 1), v = em(k);
    p.push(...a, ...c, ...b, ...b, ...c, ...q); e.push(v, v, v, v, v, v);
  }
  for (const i of [0, segs]) for (let k = 1; k < n - 1; k++) { const o = [P(i, 0), P(i, k), P(i, k + 1)]; if (i) o.reverse(); p.push(...o.flat()); e.push(0, 0, 0); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('aE', new THREE.Float32BufferAttribute(e, 1));
  g.computeVertexNormals();
  return g;
}
const block = (w, h, d, x, y, z, ry = 0, e = 0) => {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.deleteAttribute('uv');
  g.rotateY(ry); g.translate(x, y, z);
  g.setAttribute('aE', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(e), 1));
  return g;
};

/** 鸣石祭坛：立环、悬浮内环、鸣石之心、石阶与方尖碑 */
export class Shrine extends THREE.Group {
  constructor(def, tex, groundY) {
    super();
    this.def = def; this.color = new THREE.Color(def.color); this.power = 0; this.targetPower = 1;
    this.heart = new THREE.Vector3(def.pos[0], groundY + 33, def.pos[2]);
    this.position.copy(this.heart);
    const r = mulberry32(def.pos[0] | 0);
    this.uP = { value: 0 };
    const stone = new THREE.MeshStandardMaterial({ color: '#cdbfae', roughness: 0.8 });
    patch(stone, 'stone', {
      uniforms: { ...pickG('uTime'), tRock: { value: tex.rock }, uC: { value: this.color }, uP: this.uP },
      vPars: 'attribute float aE; varying float vE; varying vec3 vO,vNo;', vBegin: 'vE=aE; vO=position; vNo=normal;',
      fPars: 'varying float vE; varying vec3 vO,vNo; uniform sampler2D tRock; uniform vec3 uC; uniform float uP,uTime; vec4 sR;',
      fColor: `{ vec3 w=pow(abs(vNo),vec3(4.)); w/=w.x+w.y+w.z; sR=texture2D(tRock,vO.zy*.06)*w.x+texture2D(tRock,vO.xz*.06)*w.y+texture2D(tRock,vO.xy*.06)*w.z; diffuseColor.rgb*=.45+.75*sR.z; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.18,.24,.12),smoothstep(.5,.75,sR.w)*smoothstep(-.1,.6,vNo.y)*.7); }`,
      fEmissive: `{ float a=atan(vO.y,vO.x); float gl=step(.5,vE)*step(.32,fract(a*13.))*(.55+.45*sin(a*4.-uTime*1.6)); totalEmissiveRadiance+=uC*gl*(.08+.95*uP); }`,
    });
    const mk = (list, mat) => { const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = m.receiveShadow = true; this.add(m); return m; };
    // 残破立环：由十几段大小不一的弧石拼成
    const segs = []; let a = -1.15;
    while (a < 4.1) { const l = 0.24 + r() * 0.26; if (!(a > 0.95 && a < 1.3)) segs.push(arc(25, 3.4 + r() * 0.5, 2.7 + r() * 0.5, a, a + l - 0.022, 7, 0.02)); a += l; }
    const drift = arc(25.8, 3.3, 2.7, 1.02, 1.24, 5, 0.03); drift.translate(1.4, 2.4, 0.6); segs.push(drift);
    this.outer = mk(segs, stone); this.outer.rotation.y = 0.4;
    const base = [];
    for (let i = 0; i < 4; i++) { const R = 21 - i * 3.2; for (let k = 0; k < 10; k++) { const t = (k / 10) * 6.283 + i * 0.2; base.push(block(R * 0.66, 2.1, 6, Math.cos(t) * R, -35.5 + i * 1.7, Math.sin(t) * R, -t + Math.PI / 2)); } }
    base.push(block(14, 4, 14, 0, -31.5, 0, 0.4));
    for (let k = 0; k < 6; k++) { const t = (k / 6) * 6.283 + 0.3, h = 15 + r() * 14; base.push(block(3.2, h, 3.2, Math.cos(t) * 30, -36 + h / 2, Math.sin(t) * 30, -t + (r() - 0.5) * 0.3)); base.push(block(3.5, 0.5, 3.5, Math.cos(t) * 30, -36 + h * 0.8, Math.sin(t) * 30, -t, 0)); }
    mk(base, stone);
    const gold = new THREE.MeshStandardMaterial({ color: '#e0a94c', metalness: 1, roughness: 0.28 });
    this.r1 = mk([0, 1, 2].map((i) => arc(16.5, 0.5, 0.8, i * 2.094, i * 2.094 + 1.75, 26)), gold);
    this.r2 = mk([0, 1, 2, 3].map((i) => arc(13, 0.35, 1.1, i * 1.57, i * 1.57 + 1.2, 18)), gold);
    // 鸣石之心
    this.fxV = new THREE.Vector4(0, 0, 0, 0.3);
    this.heartMat = obsidianMaterial({ inst: false, key: 'heart' + def.name, color: '#dfe9f2', glow: this.color.toArray(), fx: this.fxV });
    const parts = [shardGeometry([0, -8, 0], [0, 9.5, 0], 3.4, 7, 3, { em: 0.8, belly: 0.5 })];
    for (let i = 0; i < 7; i++) { const t = (i / 7) * 6.283; parts.push(shardGeometry([Math.cos(t) * 3.4, -2 + r() * 2, Math.sin(t) * 3.4], [Math.cos(t) * 5.4, 2 + r() * 4, Math.sin(t) * 5.4], 0.85, 5, i + 5, { em: 0.7 })); }
    this.core = mk(parts, this.heartMat);
    this.light = new THREE.PointLight(this.color, 0, 260, 1.4);
    this.add(this.light);
  }
  update(dt, t) {
    this.power += (this.targetPower - this.power) * Math.min(1, dt * 1.2);
    const p = this.power;
    this.uP.value = p;
    this.fxV.y = p * 0.12;
    this.core.rotation.y = t * (0.15 + p * 0.7);
    this.core.position.y = Math.sin(t * 0.9) * 1.1;
    this.heartMat.color.setRGB(0.07 + p * 0.6, 0.06 + p * 0.7, 0.09 + p * 0.75);
    this.r1.rotation.set(t * 0.31 * (0.2 + p), t * 0.47 * (0.2 + p), 0);
    this.r2.rotation.set(1.2 + t * -0.53 * (0.2 + p), 0, t * 0.38 * (0.2 + p));
    this.light.intensity = p * 420;
  }
}

/** 蚀晶巢：缠在祭坛周围、需要击碎的护盾节点 */
export function nodeGeometry() {
  const g = [coreGeometry(2.6, 2)], r = mulberry32(91);
  for (let i = 0; i < 26; i++) {
    const d = new THREE.Vector3(r() - 0.5, r() * 1.2 - 0.55, r() - 0.5).normalize(), L = 5 + r() * 7;
    g.push(shardGeometry(d.clone().multiplyScalar(1.6).toArray(), d.clone().multiplyScalar(L).toArray(), 0.8 + r() * 0.8, 5, i + 1));
  }
  return mergeGeometries(g);
}
