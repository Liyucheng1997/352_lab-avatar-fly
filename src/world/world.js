import * as THREE from 'three';
import { mulberry32, clamp } from '../core/math.js';
import { G, pickG, LIFE_GLSL, LIFE_UNIFORMS } from '../core/globals.js';
import { terrainMaterial, leafMaterial, barkMaterial } from './materials.js';
import { leafAtlas, canopyTree, weepingTree, spireTree, shrub, grassTuft, vineCard } from './flora.js';
import { FX_DEPTH, FX_DEPTH_U } from '../core/fxlib.js';

// 岛屿原型：每种只雕一次，再旋转、缩放、换植被配色地摆放
const ARCH = [
  { id: 'crown', seed: 11, R: 100, H: 190, lobes: 7, peak: 78, top: 122, cell: 2.0, trees: 760, gap: 4.4, falls: 4, spires: 3 },
  { id: 'altar', seed: 23, R: 100, H: 160, lobes: 6, flat: true, top: 60, cell: 2.1, trees: 420, gap: 5.4, falls: 3 },
  { id: 'gate', seed: 37, R: 100, H: 150, lobes: 5, top: 116, cell: 2.2, trees: 200, falls: 2, arch: [{ x: 0, y: 6, z: 0, R: 62, r: 13, yaw: 0.2 }] },
  { id: 'spine', seed: 41, R: 100, H: 210, lobes: 5, peak: 60, top: 118, cell: 2.3, trees: 220, falls: 2, spires: 4 },
  { id: 'mesa', seed: 59, R: 100, H: 120, lobes: 8, top: 52, cell: 2.3, trees: 260, falls: 2 },
  { id: 'needle', seed: 67, R: 70, H: 250, lobes: 4, peak: 36, top: 84, cell: 2.3, trees: 130, falls: 1, spires: 2 },
  { id: 'hollow', seed: 83, R: 100, H: 170, lobes: 6, top: 70, cell: 2.3, trees: 200, falls: 1, tunnel: { a: [-150, -46, 8], b: [150, -40, -6], r: 30 } },
  { id: 'twin', seed: 97, R: 100, H: 180, lobes: 5, peak: 30, top: 116, cell: 2.3, trees: 190, falls: 2, arch: [{ x: 26, y: -2, z: 6, R: 42, r: 10, yaw: 1.2 }, { x: -46, y: 0, z: -10, R: 30, r: 8, yaw: -0.5 }] },
];
export const SHRINES = [
  { name: '潮鸣', pos: [-1180, 60, 520], color: '#48e6ff' },
  { name: '焰鸣', pos: [1240, 130, 260], color: '#ffb545' },
  { name: '风鸣', pos: [120, 210, -1420], color: '#9dff8a' },
];

const PAL = {
  coral: { a: '#8e1d22', b: '#ff6a3c' }, gold: { a: '#b2560f', b: '#ffc93e' }, rose: { a: '#a83a63', b: '#ffb3b0' }, jade: { a: '#1d5a43', b: '#8fc24a' },
};

export class World {
  constructor(tex) {
    this.group = new THREE.Group();
    this.fx = new THREE.Group();
    this.tex = tex;
    this.placements = [];
    this.arch = {};
    this.veg = 1;
    this._l = new THREE.Vector3();
  }

  async load(onProgress) {
    const n = Math.min(ARCH.length, Math.max(2, (navigator.hardwareConcurrency || 4) - 1));
    const queue = ARCH.map((p, i) => ({ id: i, params: p })).sort((a, b) => a.params.cell - b.params.cell);
    let done = 0;
    await Promise.all(Array.from({ length: n }, () => new Promise((res, rej) => {
      const w = new Worker(new URL('./islandWorker.js', import.meta.url), { type: 'module' });
      const next = () => {
        const job = queue.shift();
        if (job) w.postMessage(job);
        else { w.terminate(); res(); }
      };
      w.onmessage = (e) => {
        this.arch[ARCH[e.data.id].id] = this.prepArch(ARCH[e.data.id], e.data);
        onProgress(++done / ARCH.length);
        next();
      };
      w.onerror = rej;
      next();
    })));
    this.buildMaterials();
    this.layout();
  }

  prepArch(P, d) {
    const geo = (m) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
      g.setAttribute('ao', new THREE.BufferAttribute(m.ao, 1));
      g.setIndex(new THREE.BufferAttribute(m.index, 1));
      g.computeBoundingSphere();
      g.computeBoundingBox();
      return g;
    };
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), nrm = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const ts = (P.gap || 7.5) / 7.5;
    const inst = (arr, filter, fn) => {
      const out = [];
      for (let i = 0; i < arr.length; i += 8) {
        if (!filter(arr[i + 6])) continue;
        p.set(arr[i], arr[i + 1], arr[i + 2]);
        nrm.set(arr[i + 3], arr[i + 4], arr[i + 5]);
        const o = fn(nrm, arr[i + 6], arr[i + 7]);
        q.setFromUnitVectors(up, o.up.normalize());
        q.multiply(q2.setFromAxisAngle(up, o.rot));
        M.compose(p, q, s.set(o.s, o.sy ?? o.s, o.s).multiplyScalar(ts));
        out.push(...M.elements);
      }
      return new THREE.InstancedBufferAttribute(new Float32Array(out), 16);
    };
    const S = d.scatter, tilt = (nv, k) => up.clone().lerp(nv, k);
    const veg = {
      canopyA: inst(S.trees, (r) => r < 0.42, (nv, r, b) => ({ up: tilt(nv, 0.25), rot: b * 6.28, s: 0.62 + b * 0.66 })),
      canopyB: inst(S.trees, (r) => r >= 0.42 && r < 0.78, (nv, r, b) => ({ up: tilt(nv, 0.25), rot: b * 6.28, s: 0.6 + b * 0.6 })),
      weep: inst(S.trees, (r) => r >= 0.78, (nv, r, b) => ({ up: tilt(nv, 0.15), rot: b * 6.28, s: 0.7 + b * 0.55 })),
      pine: inst(S.pines, () => true, (nv, r, b) => ({ up: tilt(nv, 0.05), rot: b * 6.28, s: 0.5 + r * 0.75 })),
      shrub: inst(S.shrubs, () => true, (nv, r, b) => ({ up: tilt(nv, 0.6), rot: b * 6.28, s: 0.7 + r * 1.3 })),
      grass: inst(S.grass, () => true, (nv, r, b) => ({ up: tilt(nv, 0.7), rot: b * 6.28, s: 0.7 + r * 0.8 })),
      vine: inst(S.vines, () => true, (nv, r, b) => ({ up: up.clone(), rot: b * 6.28, s: 6 + r * 7, sy: 8 + b * 24 })),
    };
    return { P, hi: geo(d.hi), lo: geo(d.lo), veg, falls: d.falls, grid: d.grid, centerY: d.centerY };
  }

  buildMaterials() {
    const broad = leafAtlas('broad', 3), needle = leafAtlas('needle', 5), strand = leafAtlas('strand', 7), grass = leafAtlas('grass', 9);
    this.mat = {
      terrain: terrainMaterial(this.tex),
      coral: leafMaterial(broad, { ...PAL.coral, trans: 1.1 }), gold: leafMaterial(broad, { ...PAL.gold, trans: 1.0 }), rose: leafMaterial(broad, { ...PAL.rose, trans: 1.0 }), jade: leafMaterial(broad, { ...PAL.jade, trans: 1.0 }),
      weepGold: leafMaterial(strand, { a: '#c06a1a', b: '#ffdf7a', wind: 0.9, trans: 1.1, lod: 0.24 }), weepRose: leafMaterial(strand, { a: '#b0486e', b: '#ffd0d8', wind: 0.9, trans: 1.1, lod: 0.24 }),
      pine: leafMaterial(needle, { a: '#0f3a3a', b: '#3e8a68', wind: 0.18, trans: 0.5 }),
      shrub: leafMaterial(broad, { a: '#2a5a2c', b: '#c9a63a', wind: 0.12, trans: 0.8 }),
      grass: leafMaterial(grass, { a: '#4c6a1e', b: '#e0b445', wind: 0.3, trans: 0.9 }),
      vine: leafMaterial(strand, { a: '#1f5a34', b: '#8fb84a', wind: 0.02, trans: 0.7, lod: 0.2 }),
      barkD: barkMaterial(this.tex, '#7a5546', 'D'), barkL: barkMaterial(this.tex, '#d8cbbd', 'L'),
    };
    this.geo = { canopy: [canopyTree(4, 0), canopyTree(4, 1)], canopy2: [canopyTree(19, 0), canopyTree(19, 1)], weep: [weepingTree(8, 0), weepingTree(8, 1)], pine: [spireTree(6, 0), spireTree(6, 1)], shrub: shrub(3), grass: grassTuft(), vine: vineCard() };
  }

  layout() {
    const r = mulberry32(20261);
    const put = (id, x, y, z, s, yaw, pal, far) => this.place(id, x, y, z, s, yaw, pal, far);
    put('crown', 0, 170, 0, 3.1, 0.6, 0);
    SHRINES.forEach((S, i) => put('altar', ...S.pos, 1.75, i * 2.1, i));
    // 序章航道：依次穿过石拱
    put('gate', -30, 90, 2120, 1.15, 0.0, 1);
    put('twin', 170, 120, 1690, 1.1, 0.4, 2);
    put('gate', -170, 150, 1240, 1.35, 2.75, 0);
    put('mesa', 330, 60, 2280, 1.0, 1, 0);
    put('needle', -330, 130, 1960, 1.1, 2, 1);
    put('hollow', -390, 40, 1500, 1.2, 0.8, 2);
    put('spine', 420, 150, 1330, 1.0, 4, 1);
    const ids = ['gate', 'spine', 'mesa', 'needle', 'hollow', 'twin', 'mesa', 'spine'];
    let tries = 0, made = 0;
    while (made < 30 && tries++ < 4000) {
      const a = r() * 6.283, d = 620 + Math.sqrt(r()) * 1900, x = Math.cos(a) * d, z = Math.sin(a) * d, s = 0.45 + r() * r() * 1.1;
      if (Math.abs(x) < 210 && z > 700 && z < 2800) continue; // 留出航道
      const id = ids[(r() * ids.length) | 0], R = 125 * s;
      if (this.placements.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + R + 70)) continue;
      put(id, x, -20 + r() * 430, z, s, r() * 6.28, (r() * 3) | 0);
      made++;
    }
    for (let i = 0; i < 26; i++) { // 远景巨岛
      const a = (i / 26) * 6.283 + r() * 0.2, d = 3300 + r() * 3600, s = 1.6 + r() * 3.4;
      put(ids[(r() * 8) | 0], Math.cos(a) * d, -40 + r() * 620, Math.sin(a) * d, s, r() * 6.28, (r() * 3) | 0, true);
    }
  }

  place(id, x, y, z, s, yaw, pal = 0, far = false) {
    const A = this.arch[id], g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    g.scale.setScalar(s);
    const M = this.mat, G0 = this.geo;
    const terr = [new THREE.Mesh(A.hi, M.terrain), new THREE.Mesh(A.lo, M.terrain)];
    terr.forEach((m) => { m.castShadow = m.receiveShadow = true; g.add(m); });
    const P = { id, A, x, y, z, s, yaw, c: Math.cos(yaw), sn: Math.sin(yaw), r: A.P.R * 1.25 * s, group: g, terr, lods: [[], []], near: [], grass: [], far };
    const add = (geo, mat, attr, list, shadow) => {
      if (!attr.count) return;
      const m = new THREE.InstancedMesh(geo, mat, 0);
      m.instanceMatrix = attr;
      m.count = m.userData.full = attr.count;
      m.boundingSphere = A.hi.boundingSphere.clone();
      m.boundingSphere.radius *= 1.15;
      m.castShadow = shadow;
      m.receiveShadow = true;
      g.add(m);
      list.push(m);
    };
    const ca = [M.coral, M.gold, M.rose][pal], cb = [M.gold, M.jade, M.coral][pal], w = [M.weepRose, M.weepGold, M.weepRose][pal];
    for (const l of [0, 1]) {
      const L = P.lods[l], v = A.veg, sh = true;
      add(G0.canopy[l].leaf, ca, v.canopyA, L, sh); add(G0.canopy2[l].leaf, cb, v.canopyB, L, sh);
      add(G0.weep[l].leaf, w, v.weep, L, sh); add(G0.pine[l].leaf, M.pine, v.pine, L, sh);
      {
        add(G0.canopy[l].wood, M.barkD, v.canopyA, L, sh); add(G0.canopy2[l].wood, M.barkL, v.canopyB, L, sh);
        add(G0.weep[l].wood, M.barkL, v.weep, L, sh); add(G0.pine[l].wood, M.barkD, v.pine, L, false);
      }
    }
    if (!far) {
      add(G0.shrub, M.shrub, A.veg.shrub, P.near, false);
      add(G0.vine, M.vine, A.veg.vine, P.near, false);
      add(G0.grass, M.grass, A.veg.grass, P.grass, false);
    }
    g.updateMatrixWorld(true);
    g.traverse((o) => (o.matrixAutoUpdate = false));
    this.group.add(g);
    this.placements.push(P);
    if (!far || s < 3) for (const f of A.falls) this.addFall(P, f);
    return P;
  }

  addFall(P, f) {
    if (!this.fallMat) this.fallMat = this.makeFallMaterial();
    const W = 7, L = 44, pos = [], uv = [], idx = [], sx = -f.dz, sz = f.dx;
    for (let j = 0; j <= L; j++) {
      const t = j / L, y = f.len * Math.pow(t, 1.35), out = 1.5 + 7 * Math.pow(t, 0.45), w = f.w * (0.5 + t * 0.75);
      for (let i = 0; i <= W; i++) {
        const u = (i / W - 0.5) * 2, o = out + (1 - u * u) * 1.6;
        pos.push(f.x + f.dx * o + sx * u * w * 0.5, f.y - y + (j === 0 ? 1.2 : 0), f.z + f.dz * o + sz * u * w * 0.5);
        uv.push(i / W, t);
      }
    }
    for (let j = 0; j < L; j++) for (let i = 0; i < W; i++) { const a = j * (W + 1) + i; idx.push(a, a + 1, a + W + 1, a + 1, a + W + 2, a + W + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, this.fallMat);
    m.applyMatrix4(P.group.matrixWorld);
    m.matrixAutoUpdate = false;
    m.updateMatrixWorld(true);
    this.fx.add(m);
  }

  makeFallMaterial() {
    return new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { ...FX_DEPTH_U, ...LIFE_UNIFORMS, ...pickG('uTime', 'uSunCol', 'uCloudLit', 'uCloudDark', 'uFogCol', 'uFogDen'), tW: { value: this.tex.weather } },
      vertexShader: `varying vec2 vUv; varying vec3 vW; varying float vZ; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vec4 m=viewMatrix*w; vZ=-m.z; gl_Position=projectionMatrix*m; }`,
      fragmentShader: `varying vec2 vUv; varying vec3 vW; varying float vZ; uniform float uTime,uFogDen; uniform vec3 uSunCol,uCloudLit,uCloudDark,uFogCol; uniform sampler2D tW; ${LIFE_GLSL} ${FX_DEPTH}
        void main(){ float t=vUv.y; float a=texture2D(tW,vec2(vUv.x*.35+vW.x*.003,t*.55-uTime*.16)).g; float b=texture2D(tW,vec2(vUv.x*1.3,t*1.7-uTime*.42)).r; float c=texture2D(tW,vec2(vUv.x*3.,t*3.-uTime*.7)).g;
          float s=smoothstep(.28,.78,a*.4+b*.4+c*.3); float edge=smoothstep(0.,.28,vUv.x+(b-.5)*.3)*smoothstep(1.,.72,vUv.x+(a-.5)*.3);
          float al=(.32+.75*s)*edge*smoothstep(1.,.45,t+(b-.5)*.35)*smoothstep(0.,.02,t); vec2 lf=lifeAt(vW);
          vec3 col=uCloudDark*.55+uCloudLit*uSunCol*(.10+.16*s); col=mix(uCloudDark*.3+vec3(.35,.02,.06)*s,col,lf.x);
          float fo=exp(-vZ*uFogDen*.8); al*=softDepth(vZ,3.)*mix(.35,1.,lf.x)*(.25+.75*fo);
          gl_FragColor=vec4(mix(uFogCol,col,fo),al*.9); }`,
    });
  }

  setVeg(v) {
    this.veg = v;
  }

  update(cam) {
    for (const P of this.placements) {
      const d = Math.hypot(cam.x - P.x, cam.y - P.y, cam.z - P.z) - P.r * 0.85;
      const lodT = d < 620 ? 0 : 1, lodV = d < 210 + 160 * this.veg ? 0 : 1;
      if (P.lt !== lodT) { P.lt = lodT; P.terr[0].visible = !lodT; P.terr[1].visible = !!lodT; }
      if (P.lv !== lodV) { P.lv = lodV; P.lods[0].forEach((m) => (m.visible = !lodV)); P.lods[1].forEach((m) => (m.visible = !!lodV)); }
      const nv = d < 480 * this.veg, gv = d < 230 * this.veg;
      if (P.nv !== nv) { P.nv = nv; P.near.forEach((m) => (m.visible = nv)); }
      if (P.gv !== gv) { P.gv = gv; P.grass.forEach((m) => { m.visible = gv; m.count = Math.floor(m.userData.full * Math.min(1, this.veg)); }); }
    }
  }

  _sample(P, x, y, z) {
    const dx = (x - P.x) / P.s, dz = (z - P.z) / P.s, g = P.A.grid;
    const lx = (dx * P.c - dz * P.sn - g.ox) / g.h, lz = (dx * P.sn + dz * P.c - g.oz) / g.h, ly = ((y - P.y) / P.s - g.oy) / g.h;
    if (lx < 0 || ly < 0 || lz < 0 || lx >= g.nx - 1 || ly >= g.ny - 1 || lz >= g.nz - 1) return 60;
    const X = lx | 0, Y = ly | 0, Z = lz | 0, fx = lx - X, fy = ly - Y, fz = lz - Z, f = g.f, sy = g.nx, sz = g.nx * g.ny, i = X + Y * sy + Z * sz;
    const a = f[i] + (f[i + 1] - f[i]) * fx, b = f[i + sy] + (f[i + sy + 1] - f[i + sy]) * fx;
    const c = f[i + sz] + (f[i + sz + 1] - f[i + sz]) * fx, d = f[i + sz + sy] + (f[i + sz + sy + 1] - f[i + sz + sy]) * fx;
    const e = a + (b - a) * fy;
    return (e + (c + (d - c) * fy - e) * fz) * P.s;
  }

  /** 到最近山体表面的近似距离（负数为内部），normal 可选 */
  sdf(p, normal) {
    let best = 60, bp = null;
    for (const P of this.placements) {
      const dx = p.x - P.x, dz = p.z - P.z;
      if (dx * dx + dz * dz > P.r * P.r * 1.2) continue;
      const d = this._sample(P, p.x, p.y, p.z);
      if (d < best) { best = d; bp = P; }
    }
    if (normal) {
      if (!bp) normal.set(0, 1, 0);
      else {
        const e = 3 * bp.s;
        normal.set(
          this._sample(bp, p.x + e, p.y, p.z) - this._sample(bp, p.x - e, p.y, p.z),
          this._sample(bp, p.x, p.y + e, p.z) - this._sample(bp, p.x, p.y - e, p.z),
          this._sample(bp, p.x, p.y, p.z + e) - this._sample(bp, p.x, p.y, p.z - e),
        );
        if (normal.lengthSq() < 1e-6) normal.set(0, 1, 0);
        normal.normalize();
      }
    }
    return best;
  }

  /** 视线是否被山体挡住 */
  blocked(a, b) {
    const L = a.distanceTo(b), v = this._l;
    for (let t = 6; t < L - 8; ) {
      const d = this.sdf(v.lerpVectors(a, b, t / L));
      if (d < 0) return true;
      t += clamp(d * 0.8, 6, 50);
    }
    return false;
  }

  /** 从上往下找地表高度 */
  ground(x, z, from = 900) {
    const v = this._l;
    for (let y = from; y > -300; ) {
      const d = this.sdf(v.set(x, y, z));
      if (d < 0.4) return y;
      y -= Math.max(1, Math.min(d * 0.7, 30));
    }
    return -300;
  }
}
