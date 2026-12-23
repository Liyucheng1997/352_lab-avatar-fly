import * as THREE from 'three';
import { mulberry32 } from '../core/math.js';

/** 手绘叶簇贴图（灰度 + Alpha，颜色由材质决定） */
export function leafAtlas(kind, seed) {
  const S = 512, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d'), rnd = mulberry32(seed);
  const leaf = (x, y, len, w, a, l) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    const gr = g.createLinearGradient(0, 0, len, 0);
    gr.addColorStop(0, `rgb(${l * 0.6},${l * 0.6},${l * 0.6})`);
    gr.addColorStop(1, `rgb(${l},${l},${l})`);
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(len * 0.25, -w, len * 0.7, -w * 0.8, len, 0);
    g.bezierCurveTo(len * 0.7, w * 0.8, len * 0.25, w, 0, 0);
    g.fill();
    g.strokeStyle = `rgba(${l * 1.15},${l * 1.15},${l * 1.15},.55)`;
    g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(len * 0.95, 0); g.stroke();
    g.restore();
  };
  if (kind === 'broad') {
    for (let k = 0; k < 150; k++) {
      const a = rnd() * 6.283, r = Math.pow(rnd(), 0.6) * S * 0.36;
      const l = 110 + (k / 150) * 130;
      leaf(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, 46 + rnd() * 34, 11 + rnd() * 8, a + (rnd() - 0.5) * 1.8, l);
    }
  } else if (kind === 'needle') {
    for (let b = 0; b < 9; b++) {
      const a = (b / 9) * 6.283 + rnd() * 0.4, L = S * (0.32 + rnd() * 0.14);
      for (let t = 0.05; t < 1; t += 0.035) {
        const x = S / 2 + Math.cos(a) * L * t, y = S / 2 + Math.sin(a) * L * t, l = 90 + t * 140;
        for (const s of [-1, 1]) leaf(x, y, 46 * (1.15 - t), 8, a + s * (0.7 + rnd() * 0.2), l);
      }
    }
  } else if (kind === 'strand') {
    for (let k = 0; k < 9; k++) {
      const x0 = S * (0.07 + (k / 8) * 0.86), L = S * (0.5 + rnd() * 0.48);
      for (let y = 4 + rnd() * rnd() * S * 0.42; y < L; y += 9) {
        const x = x0 + Math.sin(y * 0.02 + k) * 10, l = 120 + (y / S) * 130;
        leaf(x, y, 26 * (1.1 - (y / L) * 0.7), 8, Math.PI / 2 + (rnd() - 0.5) * 2.2, l);
        leaf(x, y, 26 * (1.1 - (y / L) * 0.7), 8, Math.PI / 2 + (rnd() - 0.5) * 2.2, l * 0.85);
      }
    }
  } else if (kind === 'grass') {
    for (let k = 0; k < 64; k++) {
      const x = S * (0.08 + rnd() * 0.84), H = S * (0.35 + rnd() * 0.6), bend = (rnd() - 0.5) * 150, w = 5 + rnd() * 6;
      const l = 120 + rnd() * 110, gr = g.createLinearGradient(0, S, 0, S - H);
      gr.addColorStop(0, `rgb(${l * 0.35},${l * 0.35},${l * 0.35})`);
      gr.addColorStop(1, `rgb(${l},${l},${l})`);
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(x - w, S);
      g.quadraticCurveTo(x - w * 0.4, S - H * 0.6, x + bend, S - H);
      g.quadraticCurveTo(x + w * 0.9, S - H * 0.5, x + w, S);
      g.fill();
      if (rnd() < 0.18) { g.fillStyle = '#fff'; g.beginPath(); g.arc(x + bend, S - H, 8, 0, 7); g.fill(); }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  t.generateMipmaps = true;
  return t;
}

class Geo {
  constructor() { this.p = []; this.n = []; this.u = []; this.a = []; this.i = []; }
  get count() { return this.p.length / 3; }
  tube(pts, rad, sides) {
    const base = this.count, up = new THREE.Vector3(0.13, 1, 0.21), t = new THREE.Vector3(), x = new THREE.Vector3(), z = new THREE.Vector3();
    let v = 0;
    pts.forEach((p, k) => {
      t.subVectors(pts[Math.min(k + 1, pts.length - 1)], pts[Math.max(k - 1, 0)]).normalize();
      x.crossVectors(Math.abs(t.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : up, t).normalize();
      z.crossVectors(t, x);
      if (k) v += p.distanceTo(pts[k - 1]);
      for (let s = 0; s <= sides; s++) {
        const a = (s / sides) * Math.PI * 2, c = Math.cos(a), q = Math.sin(a);
        const n = new THREE.Vector3().addScaledVector(x, c).addScaledVector(z, q);
        this.p.push(p.x + n.x * rad[k], p.y + n.y * rad[k], p.z + n.z * rad[k]);
        this.n.push(n.x, n.y, n.z);
        this.u.push(s / sides, v);
        this.a.push(0, 0, 0);
      }
    });
    const w = sides + 1;
    for (let k = 0; k < pts.length - 1; k++)
      for (let s = 0; s < sides; s++) {
        const a = base + k * w + s;
        this.i.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      }
  }
  /** 叶片卡：c 中心，X/Y 半轴，法线由 nc（树冠中心）向外 */
  card(c, X, Y, nc, sway, light) {
    const b = this.count;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = c.clone().addScaledVector(X, sx).addScaledVector(Y, sy);
      const n = p.clone().sub(nc).normalize();
      this.p.push(p.x, p.y, p.z);
      this.n.push(n.x, n.y, n.z);
      this.u.push(sx * 0.5 + 0.5, sy * 0.5 + 0.5);
      this.a.push(sway, light, 0);
    }
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('aInfo', new THREE.Float32BufferAttribute(this.a, 3));
    g.setIndex(this.i);
    return g;
  }
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** 层云冠树：弯曲主干，分枝末端托着一层层扁平叶云 */
export function canopyTree(seed, lod) {
  const r = mulberry32(seed), wood = new Geo(), leaf = new Geo();
  const H = 9 + r() * 3, lean = V((r() - 0.5) * 3, 0, (r() - 0.5) * 3);
  const trunk = [], rad = [];
  for (let i = 0; i <= 7; i++) {
    const t = i / 7;
    trunk.push(V(lean.x * t * t + Math.sin(t * 5 + seed) * 0.35, H * t - 0.8, lean.z * t * t + Math.cos(t * 4 + seed) * 0.35));
    rad.push(0.62 * Math.pow(1 - t, 0.8) + 0.1 + (i === 0 ? 0.35 : 0));
  }
  wood.tube(trunk, rad, lod ? 4 : 8);
  if (!lod) for (let k = 0; k < 5; k++) { // 板根
    const a = (k / 5) * 6.28 + r(); wood.tube([V(0, 1.2, 0), V(Math.cos(a) * 0.7, 0.3, Math.sin(a) * 0.7), V(Math.cos(a) * 1.9, -0.7, Math.sin(a) * 1.9)], [0.26, 0.2, 0.06], 5);
  }
  const clouds = [];
  const nb = 7;
  for (let k = 0; k < nb; k++) {
    const t = 0.5 + (k / nb) * 0.5, a = k * 2.4 + r(), L = (1 - t) * 6 + 2.2 + r() * 1.4;
    const s = trunk[Math.min(7, Math.round(t * 7))];
    const e = V(s.x + Math.cos(a) * L, s.y + L * (0.28 + r() * 0.2), s.z + Math.sin(a) * L);
    const mid = s.clone().lerp(e, 0.5); mid.y -= 0.3;
    wood.tube([s, mid, e], [0.24 * (1.3 - t * 0.6), 0.15, 0.05], lod ? 3 : 5);
    clouds.push([e, 2.1 + r() * 1.1 + (1 - t) * 1.2]);
  }
  clouds.push([trunk[7].clone().add(V(0, 0.6, 0)), 2.8]);
  const cc = V(lean.x * 0.8, H * 0.55, lean.z * 0.8);
  for (const [c, R] of clouds) {
    const n = lod ? 5 : 34;
    for (let i = 0; i < n; i++) {
      const a = i * 2.399, q = Math.sqrt((i + 0.5) / n) * R, y = (r() - 0.25) * R * 0.42 * (1 - q / R / 1.6);
      const p = V(c.x + Math.cos(a) * q, c.y + y, c.z + Math.sin(a) * q);
      const s = (lod ? 1.9 : 0.86) * (0.75 + r() * 0.5) * (R / 2.8 + 0.25);
      const X = V(r() - 0.5, (r() - 0.5) * 0.7, r() - 0.5).normalize(), Y = V(r() - 0.5, (r() - 0.5) * 0.9, r() - 0.5).cross(X).normalize();
      const nc = c.clone().lerp(cc, 0.35); nc.y -= R * 0.5;
      leaf.card(p, X.multiplyScalar(s), Y.multiplyScalar(s), nc, 0.6 + q / R, Math.min(1, Math.max(0.12, 0.45 + (y / R) * 1.3 + (q / R) * 0.35 + (c.y / H - 0.6) * 0.4)));
    }
  }
  return { wood: wood.build(), leaf: leaf.build() };
}

/** 垂金树：枝条如瀑布般垂落 */
export function weepingTree(seed, lod) {
  const r = mulberry32(seed), wood = new Geo(), leaf = new Geo();
  const H = 13 + r() * 4, trunk = [], rad = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    trunk.push(V(Math.sin(t * 3.4 + seed) * 1.2 * t, H * t - 0.8, Math.cos(t * 2.9 + seed) * 1.2 * t));
    rad.push(0.7 * Math.pow(1 - t, 0.7) + 0.08);
  }
  wood.tube(trunk, rad, lod ? 4 : 8);
  const n = lod ? 11 : 20;
  for (let k = 0; k < n; k++) {
    const t = 0.45 + (k / n) * 0.55, a = k * 2.399, L = 3 + (1 - t) * 6 + r() * 2;
    const s = trunk[Math.min(8, Math.round(t * 8))], c = Math.cos(a), q = Math.sin(a), pts = [];
    for (let j = 0; j <= 4; j++) { const u = j / 4; pts.push(V(s.x + c * L * u, s.y + 2.6 * Math.sin(u * 2.4), s.z + q * L * u)); }
    wood.tube(pts, [0.2, 0.15, 0.1, 0.06, 0.03], lod ? 3 : 4);
    const m = lod ? 4 : 11;
    for (let j = 0; j < m; j++) {
      const u = 0.3 + ((j + r() * 0.5) / m) * 0.75, p = V(s.x + c * L * u, s.y + 2.6 * Math.sin(u * 2.4), s.z + q * L * u);
      const len = (2.4 + r() * 3.4) * (0.7 + u * 0.5), ang = r() * 3.14;
      const X = V(Math.cos(ang), 0, Math.sin(ang)).multiplyScalar(lod ? 1.7 : 1.05), Y = V(c * 0.12, 1, q * 0.12).multiplyScalar(len / 2);
      p.y -= len / 2 - 0.2;
      leaf.card(p, X, Y, V(s.x, p.y - 2, s.z), 1.1, 0.55 + u * 0.4);
    }
  }
  return { wood: wood.build(), leaf: leaf.build() };
}

/** 塔松：瘦高、层层下压 */
export function spireTree(seed, lod) {
  const r = mulberry32(seed), wood = new Geo(), leaf = new Geo();
  const H = 13 + r() * 6;
  wood.tube([V(0, -1, 0), V(0.1, H * 0.5, 0), V(0, H, 0)], [0.4, 0.22, 0.04], lod ? 3 : 6);
  const tiers = lod ? 7 : 16;
  for (let t = 0; t < tiers; t++) {
    const u = t / tiers, y = H * (0.14 + u * 0.86), R = 3.5 * Math.pow(1 - u, 0.8) + 0.5, m = lod ? 4 : 7;
    for (let k = 0; k < m; k++) {
      const a = (k / m) * 6.283 + t * 0.9 + r() * 0.3, c = Math.cos(a), q = Math.sin(a);
      const X = V(c, -0.42, q).multiplyScalar(R * (lod ? 0.75 : 0.62)), Y = V(-q, 0.12, c).multiplyScalar(R * (lod ? 0.8 : 0.5));
      leaf.card(V(c * R * 0.5, y, q * R * 0.5), X, Y, V(0, y - R * 0.9, 0), 0.4, 0.4 + u * 0.4 + r() * 0.2);
    }
  }
  return { wood: wood.build(), leaf: leaf.build() };
}

export function shrub(seed) {
  const r = mulberry32(seed), leaf = new Geo();
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4, q = Math.sqrt(i / 13) * 1.1, p = V(Math.cos(a) * q, 0.45 + r() * 0.6 * (1.2 - q), Math.sin(a) * q);
    const X = V(r() - 0.5, r() * 0.5, r() - 0.5).normalize().multiplyScalar(0.75), Y = V(r() - 0.5, r() + 0.2, r() - 0.5).cross(X).normalize().multiplyScalar(0.75);
    leaf.card(p, X, Y, V(0, -0.6, 0), 0.35, 0.35 + p.y * 0.55);
  }
  return leaf.build();
}
export function grassTuft() {
  const leaf = new Geo();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * 3.14;
    leaf.card(V(0, 0.62, 0), V(Math.cos(a) * 0.95, 0, Math.sin(a) * 0.95), V(0, 0.75, 0), V(0, -3, 0), 0.3, 0.9);
  }
  const g = leaf.build(), y = g.attributes.position, inf = g.attributes.aInfo;
  for (let i = 0; i < y.count; i++) inf.setXYZ(i, y.getY(i) > 0.6 ? 0.45 : 0, y.getY(i) > 0.6 ? 1 : 0.45, 0);
  return g;
}
export function vineCard() {
  const g = new Geo();
  for (let i = 0; i < 2; i++) { const a = i * 1.57; g.card(V(0, -0.5, 0), V(Math.cos(a) * 0.17, 0, Math.sin(a) * 0.17), V(0, 0.52, 0), V(0, -4, 0), 1, 0.7); }
  const b = g.build(), y = b.attributes.position, inf = b.attributes.aInfo;
  for (let i = 0; i < y.count; i++) inf.setXYZ(i, y.getY(i) < -0.4 ? 1.6 : 0, 0.7, 0);
  return b;
}
