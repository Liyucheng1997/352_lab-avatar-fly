import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { shardGeometry, coreGeometry, obsidianMaterial } from './crystal.js';
import { nodeGeometry } from './shrine.js';
import { clamp, damp, mulberry32 } from '../core/math.js';
import { T } from '../game/fx.js';

const S = shardGeometry;
// —— 四种蚀族，朝向 -Z ——
function shardling() { // 碎翼：六片刃翼的小型掠食者
  const g = [coreGeometry(0.62, 1), S([0, 0, 0.4], [0, 0, -4.4], 0.5, 5, 1), S([0, 0.2, 0.3], [0, 1.2, 3.2], 0.34, 4, 2)];
  for (const s of [-1, 1]) {
    g.push(S([0.3 * s, 0.1, -0.2], [4.6 * s, 0.9, 2.0], 0.62, 4, 3, { flat: 0.28, flatDir: [0, 0, 1] }));
    g.push(S([0.3 * s, 0, 0.4], [2.9 * s, -0.9, 3.4], 0.42, 4, 4, { flat: 0.3, flatDir: [0, 0, 1] }));
    g.push(S([0.2 * s, -0.2, -0.6], [1.5 * s, -0.5, -3.0], 0.24, 4, 5));
  }
  return mergeGeometries(g);
}
function lancer() { // 贯日枪：细长枪骑，周身悬浮护刃
  const g = [coreGeometry(1.5, 2), S([0, 0, 1], [0, 0, -13], 1.25, 6, 8), S([0, 0, 0], [0, 0, 8], 0.9, 5, 9)];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 6.283, c = Math.cos(a), s = Math.sin(a);
    g.push(S([c * 1.2, s * 1.2, -1], [c * 5.6, s * 5.6, 5.5], 0.95, 4, 10 + i, { flat: 0.3, flatDir: [-s, c, 0] }), S([c * 1.7, s * 1.7, -2], [c * 2.3, s * 2.3, -9], 0.36, 4, 20 + i));
  }
  return mergeGeometries(g);
}
function hive() { // 蚀巢：双环巨核
  const g = [coreGeometry(8, 3)], r = mulberry32(5);
  for (let i = 0; i < 30; i++) { const a = (i / 30) * 6.283, c = Math.cos(a), s = Math.sin(a), R = 23 + r() * 2; g.push(S([c * R, (r() - 0.5) * 3, s * R], [Math.cos(a + 0.34) * (R + 6), (r() - 0.5) * 7, Math.sin(a + 0.34) * (R + 6)], 2.6, 5, i, { flat: 0.6 })); }
  for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283, c = Math.cos(a), s = Math.sin(a); g.push(S([c * 6, s * 6, 0], [c * (17 + r() * 5), s * (17 + r() * 5), (r() - 0.5) * 8], 1.9, 5, 40 + i, { flat: 0.5 })); }
  g.push(S([0, 6, 0], [0, 36, 0], 3.6, 6, 60), S([0, -6, 0], [0, -46, 0], 4.2, 6, 61));
  return mergeGeometries(g);
}
function bloom() { // 蚀花：扎根岩面的炮座
  const g = [coreGeometry(1.7, 2).translate(0, 7.5, 0), S([0, -2, 0], [0, 8, 0], 1.3, 6, 70)];
  for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283, c = Math.cos(a), s = Math.sin(a), k = i % 2; g.push(S([c, -1, s], [c * (5 + k * 3), 6 + k * -3, s * (5 + k * 3)], 1.0, 5, 71 + i, { flat: 0.45 })); }
  return mergeGeometries(g);
}

export const TYPES = {
  shardling: { hp: 26, r: 3.6, score: 100, geo: shardling, max: 80, name: '碎翼', size: 3.4, motes: 2, flap: true },
  lancer: { hp: 150, r: 7, score: 350, geo: lancer, max: 14, name: '贯日枪', size: 7, motes: 5 },
  bloom: { hp: 110, r: 6.5, score: 250, geo: bloom, max: 24, name: '蚀花', size: 6, motes: 4 },
  node: { hp: 620, r: 9, score: 600, geo: nodeGeometry, max: 16, name: '蚀晶', size: 10, motes: 8 },
  hive: { hp: 1500, r: 25, score: 2500, geo: hive, max: 4, name: '蚀巢', size: 24, motes: 22 },
};
const Z = new THREE.Vector3(0, 0, -1), UP = new THREE.Vector3(0, 1, 0);

export class Enemies {
  constructor(scene, game) {
    this.game = game;
    this.list = [];
    this.pools = {};
    for (const k in TYPES) {
      const D = TYPES[k], g = D.geo();
      const mat = obsidianMaterial(D.flap ? { key: 'flap', vPars: '', vBegin: `{ float ax=abs(position.x); float w=sin(uTime*13.+aFx.w*40.)*.36; transformed.y+=max(ax-.3,0.)*w; }` } : { key: k === 'hive' ? 'hive' : '', vBegin: k === 'hive' ? `{ float R=length(position.xz); if(R>20.){ float a=uTime*.5; transformed.xz=mat2(cos(a),sin(a),-sin(a),cos(a))*transformed.xz; } }` : '' });
      const m = new THREE.InstancedMesh(g, mat, D.max);
      const fx = new THREE.InstancedBufferAttribute(new Float32Array(D.max * 4), 4).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aFx', fx);
      m.count = 0; m.frustumCulled = false; m.castShadow = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(m);
      this.pools[k] = { m, fx };
    }
    this.v = new THREE.Vector3(); this.w = new THREE.Vector3(); this.n = new THREE.Vector3(); this.q = new THREE.Quaternion(); this.M = new THREE.Matrix4(); this.sc = new THREE.Vector3(); this.q2 = new THREE.Quaternion();
  }
  count(k) { return this.list.reduce((a, e) => a + (e.kind === k ? 1 : 0), 0); }
  spawn(kind, pos, o = {}) {
    const D = TYPES[kind];
    if (this.count(kind) >= D.max) return null;
    const e = {
      kind, D, pos: pos.clone(), vel: new THREE.Vector3(), quat: new THREE.Quaternion(), hp: D.hp * (this.game.hpScale || 1), maxHp: D.hp * (this.game.hpScale || 1), r: D.r, seed: Math.random(), flash: 0, charge: 0, t: Math.random() * 3, state: 'in', st: 0,
      off: new THREE.Vector3().randomDirection(), alive: true, lockable: true, born: 0, spin: 0, up: o.up ? o.up.clone() : null, group: o.group, maxLocks: kind === 'shardling' ? 1 : kind === 'hive' ? 6 : kind === 'node' ? 4 : 2,
    };
    e.hit = (dmg, at) => this.damage(e, dmg, at);
    this.list.push(e);
    const c = [3.4, 0.35, 0.8];
    this.game.fx.p.emit(T.RING, pos.x, pos.y, pos.z, 0, 0, 0, 0.7, ...c, D.size * 4, D.size * 0.5);
    this.game.fx.p.emit(T.FLARE, pos.x, pos.y, pos.z, 0, 0, 0, 0.5, ...c, D.size, D.size * 4);
    return e;
  }
  damage(e, dmg, at) {
    if (!e.alive) return;
    e.hp -= dmg; e.flash = 1;
    if (e.kind === 'shardling') e.vel.multiplyScalar(0.92);
    if (e.hp <= 0) {
      e.alive = false;
      const g = this.game;
      g.fx.explode(e.pos, e.D.size, e.vel, [4.2, 0.9, 0.7]);
      if (e.D.size > 8) { g.fx.pipe.wave(e.pos, e.D.size * 7, 0.9, 0.8); g.cam.shake(e.D.size > 20 ? 1.3 : 0.6); g.slowmo(e.D.size > 20 ? 0.6 : 0.16, 0.25); g.fx.flash([1.3, 0.7, 0.5], e.D.size > 20 ? 0.7 : 0.14); }
      g.audio.explode(e.D.size, g.player.pos.distanceTo(e.pos));
      g.onKill(e);
    }
  }
  clear() { this.list.length = 0; }

  update(dt) {
    const { game, v, w, n, q } = this, P = game.player, t = game.time, fx = game.fx;
    const agg = game.aggression;
    for (const e of this.list) {
      e.born += dt; e.t -= dt; e.st += dt;
      e.flash *= Math.exp(-dt * 11);
      v.subVectors(P.pos, e.pos);
      const dist = v.length();
      if (e.kind === 'shardling') {
        // 绕玩家俯冲：接近 → 开火 → 掠过 → 重新集结
        if (e.state === 'in') {
          w.copy(P.pos).addScaledVector(P.vel, 0.7).addScaledVector(e.off, 34 + 30 * e.seed);
          if (dist < 95 || e.st > 9) { e.state = 'out'; e.st = 0; e.off.randomDirection(); e.off.y = Math.abs(e.off.y) * 0.6; }
        } else {
          w.copy(P.pos).addScaledVector(P.dir, 240).addScaledVector(e.off, 210);
          if (e.st > 2.4 + e.seed * 1.6) { e.state = 'in'; e.st = 0; e.off.randomDirection(); }
        }
        w.sub(e.pos).normalize().multiplyScalar(clamp(66 + dist * 0.13, 70, 165) + e.seed * 14);
        for (const o of this.list) if (o !== e && o.kind === 'shardling') { const dx = e.pos.x - o.pos.x, dy = e.pos.y - o.pos.y, dz = e.pos.z - o.pos.z, d2 = dx * dx + dy * dy + dz * dz; if (d2 < 200 && d2 > 0.01) w.add(n.set(dx, dy, dz).multiplyScalar(260 / d2)); }
        const d = game.world.sdf(e.pos);
        if (d < 24) { game.world.sdf(e.pos, n); w.addScaledVector(n, (24 - d) * 9); }
        e.vel.lerp(w, 1 - Math.exp(-dt * 1.9));
        e.pos.addScaledVector(e.vel, dt);
        if (e.t < 0 && e.state === 'in' && dist < 330 && dist > 40 && game.combat) { e.t = (2.2 + Math.random() * 2.6) / agg; e.charge = 1; game.weapons.enemyShot(e.pos, P, 112, 6, 0.04); }
        n.copy(e.vel).normalize();
      } else if (e.kind === 'lancer') {
        if (e.state === 'in') {
          const a = t * 0.24 + e.seed * 6.28;
          w.copy(P.pos).addScaledVector(P.vel, 1.2); w.x += Math.cos(a) * 210; w.z += Math.sin(a) * 210; w.y += 34 + Math.sin(t * 0.7 + e.seed * 9) * 28;
          w.sub(e.pos).multiplyScalar(0.9).clampLength(0, 160);
          e.vel.lerp(w, 1 - Math.exp(-dt * 1.7));
          n.copy(v).normalize();
          if (e.st > 3.4 / agg && dist < 420 && game.combat && !game.world.blocked(e.pos, P.pos)) { e.state = 'aim'; e.st = 0; game.audio.charge(); }
        } else if (e.state === 'aim') {
          e.vel.multiplyScalar(Math.exp(-dt * 4)); e.charge = e.st / 1.15;
          if (e.st < 0.92) e.aim = (e.aim || new THREE.Vector3()).copy(P.pos).addScaledVector(P.vel, dist / 330).sub(e.pos).normalize();
          n.copy(e.aim);
          w.copy(e.pos).addScaledVector(e.aim, 640);
          const k = e.charge; fx.beams.add(e.pos, w, 0.25 + k * 0.5, 0.25 + k * 0.5, 2.4 * k, 0.25 * k, 0.5 * k, 1);
          if (e.st > 1.15) { e.state = 'dash'; e.st = 0; e.vel.copy(e.aim).multiplyScalar(370); e.tr = fx.ribbons.create(3, 0.4, 0.8, 2.2); game.audio.dash(); }
        } else {
          n.copy(e.vel).normalize(); e.charge = 1;
          if (dist < 11 && !e.did) { e.did = true; P.hurt(20, e.vel); }
          if (e.st > 1.3 || game.world.sdf(e.pos) < 2) { e.state = 'in'; e.st = 0; e.did = false; e.vel.multiplyScalar(0.2); if (e.tr) { e.tr.dead = true; e.tr = null; } }
        }
        if (e.tr) fx.ribbons.push(e.tr, e.pos, dt);
        e.spin += dt * (e.state === 'in' ? 0.7 : 7);
        e.pos.addScaledVector(e.vel, dt);
      } else if (e.kind === 'bloom') {
        n.copy(e.up);
        const hot = dist < 460;
        e.charge = hot && e.t < 0.8 ? 1 - Math.max(e.t, 0) / 0.8 : damp(e.charge, 0, 4, dt);
        if (e.t < 0 && hot && game.combat) {
          e.t = (3.2 + Math.random() * 2) / agg;
          w.copy(e.pos).addScaledVector(e.up, 9);
          if (!game.world.blocked(w, P.pos)) for (let i = 0; i < 4; i++) game.weapons.enemyShot(w, P, 74 + i * 9, 7, 0.24, 1.1);
        }
      } else if (e.kind === 'node') {
        n.copy(UP); e.spin += dt * 0.35; e.charge = 0.15 + 0.15 * Math.sin(t * 2 + e.seed * 9);
        if (e.anchor) { e.pos.copy(e.anchor); e.pos.y += Math.sin(t * 0.8 + e.seed * 6) * 3; }
        if (e.t < 0 && dist < 420 && game.combat) { e.t = (4.4 + Math.random() * 2) / agg; for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283; w.set(Math.cos(a), Math.sin(t) * 0.4, Math.sin(a)); game.weapons.orb(e.pos, w, 46, 7, 0.55); } }
      } else if (e.kind === 'hive') {
        w.set(Math.sin(t * 0.13 + e.seed * 6) * 300, 40 + Math.sin(t * 0.21) * 50, Math.cos(t * 0.13 + e.seed * 6) * 300).add(e.home || P.pos).sub(e.pos).multiplyScalar(0.3).clampLength(0, 26);
        e.vel.lerp(w, 1 - Math.exp(-dt * 0.6)); e.pos.addScaledVector(e.vel, dt); n.copy(Z);
        e.spin += dt * 0.12;
        e.spawnT = (e.spawnT ?? 3) - dt; e.charge = damp(e.charge, 0.2, 3, dt);
        if (e.spawnT < 0) { e.spawnT = 6.5 / agg; if (this.count('shardling') < 22) for (let i = 0; i < 4; i++) this.spawn('shardling', w.copy(e.pos).add(n.randomDirection().multiplyScalar(26))); n.copy(Z); }
        if (e.t < 0 && dist < 620 && game.combat) { e.t = 2.7 / agg; e.charge = 1; const m = 22; for (let i = 0; i < m; i++) { const y = 1 - (i / (m - 1)) * 2, R = Math.sqrt(1 - y * y), a = i * 2.399 + t; w.set(Math.cos(a) * R, y, Math.sin(a) * R); game.weapons.orb(e.pos, w, 62, 8, 0.3); } }
      }
      if (e.kind === 'bloom') e.quat.setFromUnitVectors(UP, n);
      else if (e.kind === 'node' || e.kind === 'hive') e.quat.setFromAxisAngle(UP, e.spin);
      else { this.M.lookAt(w.set(0, 0, 0), n, UP); e.quat.slerp(q.setFromRotationMatrix(this.M), 1 - Math.exp(-dt * 9)); }
      if (e.D.flap && dist < 5.5) { e.hit(999); P.hurt(9, e.vel); }
    }
    this.list = this.list.filter((e) => { if (!e.alive && e.tr) e.tr.dead = true; return e.alive; });
    // 写实例
    for (const k in this.pools) this.pools[k].m.count = 0;
    for (const e of this.list) {
      const { m, fx: f } = this.pools[e.kind], i = m.count++;
      const s = Math.min(1, e.born * 1.8), g = s * s * (3 - 2 * s) * (1 + e.flash * 0.07);
      q.copy(e.quat);
      if (e.kind === 'lancer') q.multiply(this.q2.setFromAxisAngle(Z, e.spin));
      m.setMatrixAt(i, this.M.compose(e.pos, q, this.sc.setScalar(g)));
      f.setXYZW(i, e.flash, e.charge, 0, e.seed);
      if (e.D.flap) e.charge *= Math.exp(-dt * 4);
    }
    for (const k in this.pools) { this.pools[k].m.instanceMatrix.needsUpdate = true; this.pools[k].fx.needsUpdate = true; }
  }
}
