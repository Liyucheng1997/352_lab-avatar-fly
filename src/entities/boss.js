import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { shardGeometry as S, coreGeometry, obsidianMaterial } from './crystal.js';
import { clamp, damp, mulberry32, smoothstep } from '../core/math.js';
import { T } from '../game/fx.js';

const N = 86, GAP = 11.5;
const CORE_SEGS = [7, 15, 24, 33, 43, 54, 66];
const UP = new THREE.Vector3(0, 1, 0);

function segGeo() { // 一节：叠压的黑曜石甲片 + 背刃 + 熔心
  const g = [coreGeometry(5.6, 1, 0.95).scale(1, 1, 1.35)], r = mulberry32(3);
  for (let ring = 0; ring < 2; ring++) for (let i = 0; i < 11; i++) {
    const a = ((i + ring * 0.5) / 11) * 6.283, c = Math.cos(a), s = Math.sin(a), R = 7.2 + ring * 0.6;
    g.push(S([c * R, s * R, -6.5 + ring * 6], [c * (R + 3.6 + r()), s * (R + 3.6 + r()), 6 + ring * 6 + r() * 2], 3.0, 5, i + ring * 20, { flat: 0.36, flatDir: [-s, c, 0], em: 0.75 }));
  }
  for (const s of [-1, 1]) {
    g.push(S([s * 2, 8, -2], [s * 7, 27, 12], 2.1, 5, 60, { flat: 0.3, flatDir: [0, 0.3, 1] }));
    g.push(S([s * 9, -1, -1], [s * 25, -7, 13], 2.0, 5, 62, { flat: 0.32, flatDir: [0, 0, 1] }));
    g.push(S([s * 4, -8, 0], [s * 9, -19, 9], 1.3, 4, 63, { flat: 0.4 }));
  }
  g.push(S([0, 8, -3], [0, 23, 9], 1.7, 5, 64, { flat: 0.3, flatDir: [0, 0, 1] }));
  return mergeGeometries(g);
}
function petalGeo() { // 颚瓣：可张开的五瓣之一，根部在原点，朝 -Z
  const g = [S([0, 5, 2], [0, 7, -40], 8.4, 7, 5, { flat: 0.4, flatDir: [1, 0, 0], belly: 0.3, em: 0.55 }), S([0, 9, 4], [0, 23, -13], 3.4, 5, 6, { flat: 0.4 })];
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) g.push(S([s * (5.6 - i * 0.7), 4.4, -4 - i * 5], [s * (3 - i * 0.3), -2.6 + i * 0.3, -7 - i * 5.2], 0.95, 4, i + 8, { em: 0.9 }));
  return mergeGeometries(g);
}
function skullGeo() {
  const g = [];
  for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.283, c = Math.cos(a), s = Math.sin(a), up = Math.max(0, s); g.push(S([c * 11, s * 11, -5], [c * (17 + up * 20), s * (17 + up * 20) + up * 6, 26 + up * 24 + (i % 2) * 8], 3.6, 5, i + 30, { flat: 0.45, flatDir: [-s, c, 0] })); }
  return mergeGeometries(g);
}

/** 噬日者：近千米长的黑曜石巨蛇 */
export class Boss {
  constructor(scene, game) {
    this.game = game;
    this.active = false;
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    const g = segGeo();
    this.fxA = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
    g.setAttribute('aFx', this.fxA);
    this.body = new THREE.InstancedMesh(g, obsidianMaterial(), N);
    this.body.frustumCulled = false; this.body.castShadow = true;
    const cg = mergeGeometries([coreGeometry(6.4, 3), ...Array.from({ length: 9 }, (_, i) => { const a = (i / 9) * 6.283, c = Math.cos(a), s = Math.sin(a); return S([c * 6, s * 6, 3], [c * 12, s * 12, -5], 1.6, 5, i, { flat: 0.5 }); })]);
    this.cfx = new THREE.InstancedBufferAttribute(new Float32Array(CORE_SEGS.length * 4), 4);
    cg.setAttribute('aFx', this.cfx);
    this.coreMesh = new THREE.InstancedMesh(cg, obsidianMaterial({ glow: [1, 0.42, 0.08], key: 'core' }), CORE_SEGS.length);
    this.coreMesh.frustumCulled = false;
    this.group.add(this.body, this.coreMesh);
    this.hfx = new THREE.Vector4(0, 0, 0, 0.2);
    const hm = obsidianMaterial({ inst: false, key: 'bh', fx: this.hfx });
    this.head = new THREE.Group();
    this.head.add(new THREE.Mesh(skullGeo(), hm));
    this.petals = [];
    const pg = petalGeo();
    for (let i = 0; i < 5; i++) { const h = new THREE.Group(), p = new THREE.Mesh(pg, hm); h.rotation.z = (i / 5) * 6.283; p.castShadow = true; h.add(p); this.head.add(h); this.petals.push(p); }
    this.eyeFx = new THREE.Vector4(0, 0, 0, 0.6);
    this.eye = new THREE.Mesh(coreGeometry(8.5, 3), obsidianMaterial({ inst: false, key: 'eye', glow: [1, 0.5, 0.12], fx: this.eyeFx }));
    this.eye.position.z = -6;
    this.head.add(this.eye);
    this.light = new THREE.PointLight('#ff5a2a', 0, 420, 1.2);
    this.head.add(this.light);
    this.group.add(this.head);
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(0, 0, -1); this.trail = [];
    this.goal = new THREE.Vector3(); this.v = new THREE.Vector3(); this.w = new THREE.Vector3(); this.M = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.s = new THREE.Vector3();
    this.segs = Array.from({ length: N }, () => new THREE.Vector3());
  }

  spawn(pos, dir) {
    this.active = true; this.group.visible = true;
    this.pos.copy(pos); this.vel.copy(dir).normalize().multiplyScalar(150);
    this.trail = [];
    for (let i = 0; i < 700; i++) this.trail.push(this.pos.clone().addScaledVector(dir, -i * 2));
    this.phase = 1; this.open = 0; this.openT = 0; this.mode = 'orbit'; this.mt = 0; this.at = 4; this.ang = Math.atan2(pos.z, pos.x); this.dying = 0; this.rage = 0; this.beam = 0;
    this.cores = CORE_SEGS.map((seg, i) => {
      const c = { kind: 'core', seg, pos: new THREE.Vector3(), vel: this.vel, r: 11, hp: 900, maxHp: 900, alive: true, lockable: i < 4, open: i < 4, flash: 0, maxLocks: 4, D: { score: 1500, size: 12, motes: 8, name: '日核' }, seed: i / 7 };
      c.hit = (d, at) => this.hitCore(c, d);
      return c;
    });
    this.heart = { kind: 'heart', pos: new THREE.Vector3(), vel: this.vel, r: 20, hp: 5000, maxHp: 5000, alive: true, lockable: false, flash: 0, maxLocks: 8, D: { score: 10000, size: 30, motes: 30, name: '噬日之心' } };
    this.heart.hit = (d) => {
      const h = this.heart;
      if (!h.lockable || !h.alive) return;
      h.hp -= d; h.flash = 1;
      if (h.hp <= 0) { h.alive = false; h.lockable = false; this.game.onBossDown(); }
    };
  }
  targets() { return this.active && !this.dying ? [...this.cores.filter((c) => c.alive && c.open), this.heart] : []; }
  get hpFrac() {
    if (!this.active) return 0;
    return (this.cores.reduce((a, c) => a + Math.max(0, c.hp), 0) + Math.max(0, this.heart.hp)) / (900 * 7 + 5000);
  }
  hitCore(c, d) {
    if (!c.alive || !c.open) return;
    c.hp -= d; c.flash = 1;
    if (c.hp > 0) return;
    const g = this.game;
    c.alive = false; c.lockable = false;
    g.fx.explode(c.pos, 17, null, [5, 2, 0.6]); g.fx.nova(c.pos, 120, [3.6, 1.5, 0.5], 0.9);
    g.cam.shake(1.4); g.slowmo(0.5, 0.2); g.audio.explode(30, g.player.pos.distanceTo(c.pos)); g.audio.roar();
    g.onKill(c);
    const left = this.cores.filter((x) => x.alive);
    if (this.phase === 1 && !left.some((x) => x.open)) {
      this.phase = 2; left.forEach((x) => (x.open = x.lockable = true));
      g.onBossPhase(2);
    } else if (!left.length) { this.phase = 3; this.mode = 'orbit'; this.mt = 0; g.player.hp = Math.min(100, g.player.hp + 45); g.onBossPhase(3); }
    this.rage = 1;
  }
  /** 身体碰撞：返回玩家与最近节的距离 */
  near(p) {
    let b = 1e9, bi = 0;
    for (let i = 0; i < N; i++) { const d = this.segs[i].distanceToSquared(p); if (d < b) { b = d; bi = i; } }
    return [Math.sqrt(b), bi];
  }

  update(dt) {
    if (!this.active) return;
    const { game, v, w } = this, P = game.player, t = game.time;
    this.rage *= Math.exp(-dt * 0.6);
    this.mt += dt;
    // —— 走位 ——
    const cine = this.script;
    let speed = 92 + this.phase * 14, turn = 0.75;
    if (cine) { this.goal.copy(cine.goal); speed = cine.speed; turn = cine.turn ?? 1.2; }
    else if (this.mode === 'orbit') {
      const a = Math.atan2(this.pos.z, this.pos.x) + 0.42;
      const pr = clamp(Math.hypot(P.pos.x, P.pos.z), 480, 1000);
      const R = damp(this.R || 650, pr + Math.sin(t * 0.21) * 90, 0.5, dt);
      this.R = R;
      this.goal.set(Math.cos(a) * R, clamp(P.pos.y + 20 + Math.sin(t * 0.4) * 130, 40, 700), Math.sin(a) * R);
      if (this.phase === 3) { // 绕到玩家正前方，准备张口对冲
        this.goal.copy(P.pos).addScaledVector(P.dir, 330).addScaledVector(v.set(P.dir.z, 0, -P.dir.x), 170 * Math.sin(t * 0.5)); this.goal.y = clamp(P.pos.y + 50, 120, 760);
        speed = 185; turn = 1.5;
      }
      if (this.mt > (this.phase === 3 ? 4.2 : 12) || (this.phase === 3 && this.mt > 1.5 && this.pos.distanceTo(this.goal) < 130)) { this.mode = this.phase === 3 || Math.random() < 0.5 ? 'charge' : 'dive'; this.mt = 0; if (this.mode === 'charge') game.audio.roar(); }
    } else if (this.mode === 'charge') { // 冲向玩家
      this.goal.copy(P.pos).addScaledVector(P.vel, 0.5); speed = this.phase === 3 ? 74 : 165; turn = this.phase === 3 ? 1.6 : 1.0;
      const d = this.pos.distanceTo(P.pos);
      if (d < 120 || this.mt > 9) { this.mode = 'away'; this.mt = 0; }
    } else if (this.mode === 'dive') {
      this.goal.set(this.pos.x * 1.05, this.mt < 3.5 ? -320 : P.pos.y + 160, this.pos.z * 1.05).addScaledVector(this.vel, 0.6); speed = 170; turn = 1.3;
      if (this.mt > 7) { this.mode = 'orbit'; this.mt = 0; }
    } else { this.goal.copy(this.pos).addScaledVector(this.vel, 3); this.goal.y += 120; speed = 175; if (this.mt > (this.phase === 3 ? 1.6 : 2.6)) { this.mode = 'orbit'; this.mt = 0; } }
    if (this.dying) { this.goal.set(this.pos.x * 0.9, this.pos.y + 220, this.pos.z * 0.9); speed = 40; turn = 0.6; }
    v.subVectors(this.goal, this.pos).normalize();
    // 避开中央主峰
    const rc = Math.hypot(this.pos.x, this.pos.z);
    if (rc < 470 && !cine) v.add(w.set(this.pos.x / rc, 0.2, this.pos.z / rc).multiplyScalar((470 - rc) / 90));
    w.copy(this.vel).normalize().lerp(v.normalize(), 1 - Math.exp(-dt * turn)).normalize();
    const sp = damp(this.vel.length(), speed, 1.5, dt);
    this.vel.copy(w).multiplyScalar(sp);
    // 蛇行
    const sway = Math.sin(t * 1.5) * 16 * dt, side = v.crossVectors(this.vel, UP).normalize();
    const before = w.copy(this.pos);
    this.pos.addScaledVector(this.vel, dt).addScaledVector(side, sway);
    const wasIn = before.y < -170, isIn = this.pos.y < -170;
    if (wasIn !== isIn) this.splash(this.pos);
    // 轨迹按弧长 2m 采样
    let d = this.pos.distanceTo(this.trail[0]);
    while (d >= 2) { const p = this.trail.pop(); p.copy(this.trail[0]).lerp(this.pos, 2 / d); this.trail.unshift(p); d = this.pos.distanceTo(p); }
    const at = (s, out) => { const f = Math.max(0, s - d) / 2, i = Math.min(this.trail.length - 2, f | 0); return s < d ? out.lerpVectors(this.pos, this.trail[0], d ? s / d : 0) : out.lerpVectors(this.trail[i], this.trail[i + 1], Math.min(1, f - i)); };

    const { M, q, s } = this, a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const k = i / (N - 1);
      at(22 + i * GAP, a); at(22 + i * GAP - 5, b);
      this.segs[i].copy(a);
      M.lookAt(a, b, UP); // lookAt 的 +Z 指向后方
      M.lookAt(b, a, UP); q.setFromRotationMatrix(M);
      // 让 -Z 指向头部
      q.multiply(ROT);
      const sc = (0.72 + 0.62 * smoothstep(0, 0.16, k)) * (1 - 0.84 * Math.pow(k, 2.2)) * (1 + 0.03 * Math.sin(t * 3 - i * 0.5));
      this.body.setMatrixAt(i, M.compose(a, q, s.set(sc, sc, Math.max(0.55, sc))));
      const ripple = Math.pow(Math.max(0, Math.sin(t * 2.6 - i * 0.34)), 6);
      const dk = this.dying ? clamp(this.dying * 1.6 - (1 - k) * 2.2, 0, 1) : 0;
      this.fxA.setXYZW(i, dk * 0.6, ripple * 0.35 + this.rage * 0.8 + (this.phase - 1) * 0.12 + dk * 2, 0, k);
      const ci = CORE_SEGS.indexOf(i);
      if (ci >= 0) {
        const c = this.cores[ci];
        c.flash *= Math.exp(-dt * 11);
        c.pos.copy(a).add(v.set(0, 13.5 * sc, 0).applyQuaternion(q));
        const cs = c.alive ? (c.open ? 1 + 0.08 * Math.sin(t * 5 + ci) : 0.62) : 0;
        this.coreMesh.setMatrixAt(ci, M.compose(c.pos, q, s.setScalar(cs)));
        this.cfx.setXYZW(ci, c.flash, c.open ? 0.35 : 0, 0, c.seed);
      }
    }
    this.body.instanceMatrix.needsUpdate = this.fxA.needsUpdate = this.coreMesh.instanceMatrix.needsUpdate = this.cfx.needsUpdate = true;
    // 头
    this.head.position.copy(this.pos);
    M.lookAt(this.pos, v.copy(this.pos).add(this.vel), UP); this.head.quaternion.setFromRotationMatrix(M);
    this.head.scale.setScalar(1.12);
    this.head.updateMatrixWorld(true);
    const wantOpen = this.dying ? 1 : this.openT > 0 || this.beam > 0 ? 1 : this.phase === 3 ? 0.62 : 0.1 + 0.06 * Math.sin(t * 2);
    this.openT -= dt;
    this.open = damp(this.open, wantOpen, 4, dt);
    this.petals.forEach((p, i) => (p.rotation.x = this.open * 0.95 + Math.sin(t * 3 + i) * 0.03));
    this.heart.pos.copy(this.eye.position).applyMatrix4(this.head.matrixWorld);
    this.heart.flash *= Math.exp(-dt * 11);
    this.eyeFx.x = this.heart.flash; this.eyeFx.y = this.open * 0.5 + (this.beam > 0 ? 0.5 : 0); this.hfx.x = this.heart.flash * 0.3; this.hfx.y = this.rage;
    this.light.intensity = 2200 + this.open * 14000;
    this.heart.lockable = this.phase === 3 && !cine && !this.dying && this.heart.alive;
    if (!cine && !this.dying && game.combat) this.attack(dt, t);
    // 碰撞
    const [nd, ni] = this.near(P.pos), hd = this.pos.distanceTo(P.pos);
    if (!cine && !this.dying && (nd < 13 || hd < 22)) { v.subVectors(P.pos, hd < 22 ? this.pos : this.segs[ni]).normalize(); P.pos.addScaledVector(v, 60 * dt); if (P.inv <= 0 && !P.dodging) { P.hurt(14, v); P.push.addScaledVector(v, 90); P.inv = 1.4; if (this.mode === 'charge') { this.mode = 'away'; this.mt = 0; } } }
  }
  splash(p) {
    const g = this.game;
    if (this.pos.distanceTo(g.camera.position) > 2600) return;
    for (let i = 0; i < 70; i++) { const a = Math.random() * 6.28, r = Math.random() * 34, u = 30 + Math.random() * 130; g.fx.p.emit(T.SMOKE, p.x + Math.cos(a) * r, -175, p.z + Math.sin(a) * r, Math.cos(a) * r * 1.6, u, Math.sin(a) * r * 1.6, 2.4 + Math.random() * 2, 0.3, 0.25, 0.42, 22, 80, 1.1, 14); }
    g.fx.pipe.wave(p, 260, 1.4, 0.8); g.cam.shake(0.7); g.audio.explode(30, g.player.pos.distanceTo(p));
  }
  attack(dt, t) {
    const { game, v, w } = this, P = game.player;
    if (this.beam > 0) { // 横扫光束
      this.beam -= dt;
      const total = 4.4, el = total - this.beam, charge = clamp(el / 1.3, 0, 1);
      v.copy(P.pos).addScaledVector(P.vel, -0.1).sub(this.heart.pos).normalize();
      this.bd.lerp(v, 1 - Math.exp(-dt * (el < 1.3 ? 6 : 0.62))).normalize();
      w.copy(this.heart.pos).addScaledVector(this.bd, 1500);
      if (el < 1.3) { game.fx.beams.add(this.heart.pos, w, 0.8, 0.8, 2 * charge, 0.5 * charge, 0.2, 1); game.fx.orbs.add(this.heart.pos, 30 * charge, 3, 1, 0.4, 1); }
      else {
        game.fx.beams.add(this.heart.pos, w, 11, 15, 5.5, 1.3, 0.5, 1); game.fx.orbs.add(this.heart.pos, 60, 6, 2, 0.8, 1);
        const pr = clamp(v.subVectors(P.pos, this.heart.pos).dot(this.bd), 0, 1500); v.copy(this.heart.pos).addScaledVector(this.bd, pr);
        const dd = v.distanceTo(P.pos);
        if (dd < 12) { if (P.inv <= 0 && !P.dodging) { P.hurt(20, this.bd.clone().multiplyScalar(90)); P.inv = 1.1; } } else if (dd < 60) game.cam.shake(0.25);
      }
      return;
    }
    this.at -= dt * game.aggression * (0.8 + this.phase * 0.12);
    if (this.at > 0) return;
    const dist = this.pos.distanceTo(P.pos), r = Math.random();
    if (r < 0.28 && dist < 900 && this.phase > 1 && this.lastBeam !== true) { this.beam = 4.4; this.bd = new THREE.Vector3().subVectors(P.pos, this.heart.pos).normalize(); this.at = 4.5; this.lastBeam = true; game.audio.beam(); return; }
    this.lastBeam = false;
    if (r < 0.7) { // 体节齐射
      const [, ni] = this.near(P.pos);
      for (let i = -4; i <= 4; i++) { const sg = this.segs[clamp(ni + i * 2, 0, N - 1)]; if (sg.distanceTo(P.pos) > 700) continue; game.weapons.enemyShot(sg, P, 105, 8, 0.1, 0.35); }
      this.at = 2.1;
    } else { // 螺旋弹幕
      const m = 26 + this.phase * 6; this.openT = 1.2;
      for (let i = 0; i < m; i++) { v.subVectors(P.pos, this.heart.pos).normalize(); w.crossVectors(v, UP).normalize(); const u2 = new THREE.Vector3().crossVectors(w, v), a = i * 0.72, k = 0.05 + i * 0.014; v.addScaledVector(w, Math.cos(a) * k).addScaledVector(u2, Math.sin(a) * k).normalize(); game.weapons.orb(this.heart.pos, v, 88 + (i % 3) * 14, 9, 0.12); }
      this.at = 3.1;
    }
  }
}
const ROT = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI);
