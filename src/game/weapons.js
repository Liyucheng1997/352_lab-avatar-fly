import * as THREE from 'three';
import { clamp } from '../core/math.js';
import { T } from './fx.js';

const segHit = (a, b, c, r) => { // 线段 ab 与球 c
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, ex = c.x - a.x, ey = c.y - a.y, ez = c.z - a.z;
  const t = clamp((ex * dx + ey * dy + ez * dz) / (dx * dx + dy * dy + dz * dz + 1e-6), 0, 1);
  const x = ex - dx * t, y = ey - dy * t, z = ez - dz * t;
  return x * x + y * y + z * z < r * r;
};

/** 玩家：连射灵矢、锁定齐射、新星；敌方：弹幕 */
export class Weapons {
  constructor(game) {
    this.g = game;
    this.v = new THREE.Vector3(); this.w = new THREE.Vector3(); this.n = new THREE.Vector3();
    this.reset();
  }
  reset() {
    this.bolts = []; this.arrows = []; this.orbs = []; this.motes = [];
    this.cd = 0; this.side = 1; this.locks = []; this.lt = 0; this.maxLocks = 8; this.salvo = []; this.lockCd = 0; this.spread = 1; this.wasLock = false;
  }
  targets() { return this.g.targets(); }

  /** 准星附近最优目标（用于辅助瞄准） */
  aimTarget(maxA) {
    const P = this.g.player, o = this.g.camera.position;
    let best = null, bs = maxA;
    for (const e of this.targets()) {
      if (!e.lockable) continue;
      this.v.subVectors(e.pos, o);
      const d = this.v.length();
      if (d > 950) continue;
      const a = Math.acos(clamp(this.v.dot(P.aim) / d, -1, 1)) - Math.atan(e.r / d);
      if (a < bs) { bs = a; best = e; }
    }
    return best;
  }

  update(dt, c) {
    const { g, v, w, n } = this, P = g.player, fx = g.fx;
    this.cd -= dt; this.lockCd -= dt;
    // —— 连射 ——
    if (c.fire && this.cd <= 0 && P.alive) {
      this.cd = 0.085;
      const tgt = this.aimTarget(0.10), speed = 620;
      this.side = -this.side;
      const m = P.mount.matrixWorld;
      for (let k = 0; k < this.spread; k++) {
        const s = this.spread === 1 ? this.side : k % 2 ? -1 : 1;
        v.set(1.9 * s, 0.35, -3.4).applyMatrix4(m);
        if (tgt) { const tt = v.distanceTo(tgt.pos) / speed; w.copy(tgt.pos).addScaledVector(tgt.vel, tt); if (g.boss.active && tgt.seg !== undefined) w.addScaledVector(tgt.vel, 0); } else w.copy(g.camera.position).addScaledVector(P.aim, 700);
        w.sub(v).normalize();
        w.x += (Math.random() - 0.5) * 0.006; w.y += (Math.random() - 0.5) * 0.006;
        this.bolts.push({ p: v.clone(), q: v.clone(), v: w.clone().multiplyScalar(speed), t: 0 });
        fx.p.emit(T.GLOW, v.x, v.y, v.z, P.vel.x, P.vel.y, P.vel.z, 0.08, 5, 3, 1.2, 1.3, 1.8);
      }
      g.audio.bolt(); g.cam.kick(0.05);
    }
    // —— 锁定 ——
    if (c.lock && P.alive && this.lockCd <= 0) {
      this.wasLock = true;
      this.lt -= dt;
      if (this.lt <= 0 && this.locks.length < this.maxLocks) {
        let best = null, bs = 0.36;
        for (const e of this.targets()) {
          if (!e.lockable) continue;
          const cnt = this.locks.reduce((a, l) => a + (l === e ? 1 : 0), 0);
          if (cnt >= e.maxLocks) continue;
          v.subVectors(e.pos, g.camera.position);
          const d = v.length();
          if (d > 900) continue;
          const a = Math.acos(clamp(v.dot(P.aim) / d, -1, 1)) + cnt * 0.12;
          if (a < bs) { bs = a; best = e; }
        }
        if (best) { this.locks.push(best); this.lt = 0.075; g.audio.lock(this.locks.length); best.lockT = g.time; }
      }
    } else if (this.wasLock) {
      this.wasLock = false;
      this.locks.forEach((e, i) => this.salvo.push({ e, t: i * 0.045, i }));
      if (this.locks.length) { this.lockCd = 0.7; g.cam.shake(0.18); g.audio.salvo(this.locks.length); g.stats.salvo = Math.max(g.stats.salvo, this.locks.length); }
      this.locks = [];
    }
    this.locks = this.locks.filter((e) => e.alive);
    this.salvo = this.salvo.filter((s) => {
      s.t -= dt;
      if (s.t > 0) return true;
      const m = P.mount.matrixWorld, sd = s.i % 2 ? 1 : -1;
      v.set(sd * 2.2, 0.8, 0).applyMatrix4(m);
      w.set(sd * (1 + Math.random()), 0.5 + Math.random() * 1.1, -0.5 + Math.random() * 0.9).transformDirection(m).multiplyScalar(105).addScaledVector(P.vel, 0.9);
      const hue = s.i / 12;
      this.arrows.push({ p: v.clone(), q: v.clone(), v: w.clone(), e: s.e, t: 0, tr: fx.ribbons.create(3.2, 1.7 - hue * 0.7, 0.45 + hue * 1.6, 0.55) });
      return false;
    });

    const T_ = this.targets();
    // —— 灵矢飞行 ——
    this.bolts = this.bolts.filter((b) => {
      b.t += dt; b.q.copy(b.p); b.p.addScaledVector(b.v, dt);
      for (const e of T_) if (e.alive && segHit(b.q, b.p, e.pos, e.r + 1.2)) { fx.hit(v.copy(b.p).lerp(e.pos, 0.3)); if (e.kind !== 'heart' || e.lockable) { e.hit(9, b.p); g.onHit(e); } return false; }
      if (b.t > 0.04 && g.world.sdf(b.p) < 0.5) { fx.hit(b.q, [2, 1.2, 0.6]); fx.spray(T.SMOKE, b.q, 2, 6, 0.7, [0.16, 0.13, 0.11], 0.8, 3); return false; }
      v.copy(b.p).addScaledVector(b.v, -0.017);
      fx.beams.add(v, b.p, 0.10, 0.36, 4.6, 2.5, 0.8);
      return b.t < 1.5;
    });
    // —— 追踪箭 ——
    this.arrows = this.arrows.filter((a) => {
      a.t += dt; a.q.copy(a.p);
      if (!a.e.alive || !a.e.lockable) { const alt = T_.filter((e) => e.alive && e.lockable && e.pos.distanceTo(a.p) < 500)[0]; if (alt) a.e = alt; }
      const sp = 150 + Math.min(1, a.t * 1.3) * 330;
      if (a.e.alive) { w.subVectors(a.e.pos, a.p).normalize(); v.copy(a.v).normalize().lerp(w, 1 - Math.exp(-dt * (1.5 + a.t * a.t * 34))).normalize(); a.v.copy(v).multiplyScalar(sp); }
      a.p.addScaledVector(a.v, dt);
      fx.ribbons.push(a.tr, a.p, dt);
      fx.orbs.add(a.p, 1.9, 4, 2.4, 1.0, 1);
      let end = a.t > 5;
      if (a.e.alive && segHit(a.q, a.p, a.e.pos, a.e.r + 2)) {
        fx.explode(a.p, 3.2, null, [3.6, 2.0, 0.9]); a.e.hit(48, a.p); g.onHit(a.e); g.audio.pop(); end = true;
      } else if (a.t > 0.5 && g.world.sdf(a.p) < 0) { fx.explode(a.q, 3, null, [3, 1.6, 0.7]); end = true; }
      if (end && a.tr) a.tr.dead = true;
      return !end;
    });
    // —— 敌弹 ——
    this.orbs = this.orbs.filter((o) => {
      o.t += dt; o.q.copy(o.p);
      if (o.h > 0 && o.t < 3.2) { w.subVectors(P.pos, o.p).normalize().multiplyScalar(o.sp); o.v.lerp(w, 1 - Math.exp(-dt * o.h)).setLength(o.sp); }
      o.p.addScaledVector(o.v, dt);
      const d = o.p.distanceTo(P.pos);
      if (d < 3.6 && P.alive) {
        if (P.dodging) P.graze(o); else { P.hurt(o.dmg, o.v); fx.explode(o.p, 2.4, null, [3.4, 0.5, 0.9]); return false; }
      } else if (d < 10 && !o.gz) { o.gz = true; if (P.dodging) P.graze(o); }
      if (o.t > 0.15 && d < 700 && g.world.sdf(o.p) < 0) { fx.hit(o.q, [2.4, 0.4, 0.7]); return false; }
      fx.orbs.add(o.p, 3.1 + Math.sin(o.t * 20) * 0.2, 3.4, 0.35, 0.85, 0);
      return o.t < 8;
    });
    // —— 灵息：击破后飞向玩家 ——
    this.motes = this.motes.filter((m) => {
      m.t += dt;
      if (m.t > 0.35) { w.subVectors(P.pos, m.p); const d = w.length(); if (d < 5 || m.t > 6) { P.absorb(m.k); fx.p.emit(T.GLOW, P.pos.x, P.pos.y, P.pos.z, P.vel.x, P.vel.y, P.vel.z, 0.25, 1.4, 1.1, 0.5, 2, 6); return false; } m.v.lerp(w.normalize().multiplyScalar(170 + m.t * 120), 1 - Math.exp(-dt * 4.5)); } else m.v.multiplyScalar(1 - dt * 2);
      m.p.addScaledVector(m.v, dt);
      fx.orbs.add(m.p, 1.7, 2.4, 1.8, 0.6, 1);
      return true;
    });
  }

  dropMotes(p, n) { for (let i = 0; i < n; i++) this.motes.push({ p: p.clone(), v: new THREE.Vector3().randomDirection().multiplyScalar(30 + Math.random() * 40), t: -Math.random() * 0.2, k: 1 }); }
  orb(p, dir, sp, dmg, h) { if (this.orbs.length < 420) this.orbs.push({ p: p.clone(), q: p.clone(), v: dir.clone().multiplyScalar(sp), sp, dmg: dmg * this.g.dmgScale, h, t: 0 }); }
  enemyShot(from, P, sp, dmg, spread, home = 0.25) {
    const d = from.distanceTo(P.pos);
    this.n.copy(P.pos).addScaledVector(P.vel, (d / sp) * 0.72).sub(from).normalize();
    this.n.x += (Math.random() - 0.5) * spread; this.n.y += (Math.random() - 0.5) * spread; this.n.z += (Math.random() - 0.5) * spread;
    this.orb(from, this.n.normalize(), sp, dmg, home);
    this.g.audio.enemyShot(d);
  }
  clearOrbs(pos, R) { this.orbs = this.orbs.filter((o) => { if (o.p.distanceTo(pos) < R) { this.g.fx.p.emit(T.GLOW, o.p.x, o.p.y, o.p.z, 0, 0, 0, 0.4, 2.4, 1.6, 0.8, 2, 4); return false; } return true; }); }

  nova() {
    const { g } = this, P = g.player, R = 460;
    g.fx.nova(P.pos, R); g.cam.shake(1.6); g.slowmo(0.7, 0.18); g.audio.nova();
    this.clearOrbs(P.pos, 900);
    for (const e of this.targets()) if (e.alive && e.lockable) { const d = e.pos.distanceTo(P.pos); if (d < R + e.r) { this.g.later(0.06 + d / 900, () => e.hit(320, e.pos)); } }
  }
}
