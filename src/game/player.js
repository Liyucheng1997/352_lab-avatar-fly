import * as THREE from 'three';
import { clamp, clamp01, damp, wrapAngle } from '../core/math.js';
import { Mount } from '../entities/mount.js';
import { T } from './fx.js';

const Z = new THREE.Vector3(0, 0, 1);

/** 御风者 + 曦鳐：鼠标指向哪里就飞向哪里 */
export class Player {
  constructor(game, lib) {
    this.g = game;
    this.mount = new Mount(lib);
    game.scene.add(this.mount, this.mount.cape.mesh);
    this.pos = this.mount.position;
    this.vel = new THREE.Vector3(); this.dir = new THREE.Vector3(0, 0, -1); this.aim = new THREE.Vector3(0, 0, -1);
    this.push = new THREE.Vector3(); this.v = new THREE.Vector3(); this.n = new THREE.Vector3(); this.e = new THREE.Euler(0, 0, 0, 'YXZ');
    this.trails = [];
    this.reset(new THREE.Vector3(0, 240, 2900), 0);
  }
  reset(pos, yaw) {
    this.pos.copy(pos);
    this.yaw = this.aimYaw = yaw; this.pitch = this.aimPitch = 0; this.roll = 0;
    this.speed = 62; this.hp = 100; this.energy = 100; this.nova = 0; this.alive = true;
    this.inv = 1; this.dodgeT = 0; this.dodgeDir = 1; this.spin = 0; this.hitCd = 0; this.skim = 0; this.skimT = 0; this.boosting = false; this.sinceHit = 9;
    this.push.set(0, 0, 0);
    this.trails.forEach((t) => t && (t.dead = true));
    this.trails = [];
    this.mount.cape.ready = false;
    this.updateDirs();
  }
  get dodging() { return this.dodgeT > 0.08; }
  updateDirs() {
    const d = (y, p, o) => o.set(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p));
    d(this.yaw, this.pitch, this.dir); d(this.aimYaw, this.aimPitch, this.aim);
  }

  update(dt, c) {
    const g = this.g, fx = g.fx;
    this.inv -= dt; this.hitCd -= dt; this.sinceHit += dt;
    // 瞄准
    this.aimYaw = wrapAngle(this.aimYaw - c.dx);
    this.aimPitch = clamp(this.aimPitch - c.dy, -1.35, 1.35);
    const brake = c.move.y < -0.3, push = c.move.y > 0.3;
    const agile = brake ? 4.4 : this.boosting ? 2.3 : 3.1;
    const dy = wrapAngle(this.aimYaw - this.yaw), dp = this.aimPitch - this.pitch;
    const yr = clamp(dy * agile, -2.4, 2.4), pr = clamp(dp * agile, -2.0, 2.0);
    this.yaw = wrapAngle(this.yaw + yr * dt); this.pitch += pr * dt;
    this.updateDirs();
    // 闪避
    if (c.dodge && this.dodgeT <= 0 && this.energy > 8) {
      this.dodgeT = 0.58; this.energy -= 8; this.dodgeDir = c.move.x ? Math.sign(c.move.x) : yr > 0 ? -1 : 1;
      g.audio.dodge(); g.cam.shake(0.12);
      this.v.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      this.push.addScaledVector(this.v, this.dodgeDir * 92);
      fx.p.emit(T.RING, this.pos.x, this.pos.y, this.pos.z, this.vel.x * 0.7, this.vel.y * 0.7, this.vel.z * 0.7, 0.5, 0.7, 1.4, 1.8, 3, 17);
    }
    if (this.dodgeT > 0) { this.dodgeT -= dt; this.spin = -this.dodgeDir * Math.PI * 2 * (1 - Math.pow(Math.max(this.dodgeT, 0) / 0.58, 1.6)); if (this.dodgeT <= 0) this.spin = 0; }
    // 速度：俯冲蓄速、爬升减速、冲刺耗灵息
    this.boosting = c.boost && this.energy > 1 && (this.boosting || this.energy > 12);
    let target = this.boosting ? 158 : push ? 92 : brake ? 30 : 64;
    target += -this.dir.y * (this.dir.y < 0 ? 62 : 26);
    this.speed = damp(this.speed, Math.max(20, target), this.speed > target ? 0.75 : this.boosting ? 2.6 : 1.3, dt);
    if (this.boosting) this.energy -= 21 * dt; else this.energy = Math.min(100, this.energy + 11 * dt);
    this.vel.copy(this.dir).multiplyScalar(this.speed);
    this.v.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.vel.addScaledVector(this.v, c.move.x * 26).add(this.push);
    this.push.multiplyScalar(Math.exp(-dt * 3.4));
    this.pos.addScaledVector(this.vel, dt);
    // 山体：掠风回能 / 碰撞
    const d = g.world.sdf(this.pos, this.n);
    const near = d < 22 && d > 2 && this.speed > 55;
    this.skim = damp(this.skim, near ? 1 : 0, near ? 8 : 4, dt);
    if (near) {
      this.energy = Math.min(100, this.energy + 34 * dt); this.nova = Math.min(100, this.nova + 3.2 * dt); this.skimT += dt; g.stats.skim += dt;
      if (Math.random() < dt * 50) { this.v.copy(this.pos).addScaledVector(this.n, -d + 0.5); fx.p.emit(T.SMOKE, this.v.x, this.v.y, this.v.z, this.vel.x * 0.35 + this.n.x * 12, this.n.y * 14, this.vel.z * 0.35 + this.n.z * 12, 0.9, 0.36, 0.28, 0.2, 1.4, 6, 1.2, 0); }
    } else this.skimT = 0;
    if (d < 3.4) {
      this.pos.addScaledVector(this.n, 3.4 - d);
      const vn = this.vel.dot(this.n);
      if (vn < -12) {
        this.push.addScaledVector(this.n, -vn * 0.7 + 14);
        if (this.hitCd < 0) { this.hitCd = 1.2; this.hurt(clamp(-vn * 0.08, 2, 8), null, true); this.speed *= 0.62; fx.spray(T.SMOKE, this.pos, 14, 24, 1.2, [0.3, 0.24, 0.2], 2, 8); fx.spray(T.SPARK, this.pos, 14, 40, 0.5, [3, 1.8, 0.7], 0.3, 0.05); }
      }
      // 沿表面滑开
      this.v.copy(this.dir).addScaledVector(this.n, -this.dir.dot(this.n) * 1.15).normalize();
      const k = 1 - Math.exp(-dt * 7);
      this.yaw = wrapAngle(this.yaw + wrapAngle(Math.atan2(-this.v.x, -this.v.z) - this.yaw) * k); this.pitch += (Math.asin(clamp(this.v.y, -1, 1)) - this.pitch) * k;
    }
    // 云海与边界
    if (this.pos.y < -150) this.push.y += (-150 - this.pos.y) * 5 * dt + 34 * dt;
    if (this.pos.y < -260) this.pos.y = -260;
    if (this.pos.y > 1150) this.push.y -= 50 * dt;
    const R = Math.hypot(this.pos.x, this.pos.z);
    this.outside = R > 3300;
    if (R > 3300) { this.push.x -= (this.pos.x / R) * (R - 3300) * dt * 1.4; this.push.z -= (this.pos.z / R) * (R - 3300) * dt * 1.4; }

    if (this.sinceHit > 6 && this.hp < 60) this.hp = Math.min(60, this.hp + 3.5 * dt);
    this.pose(dt, yr, pr, push);
    this.effects(dt);
  }

  pose(dt, yr, pr, push) {
    const m = this.mount;
    this.roll = damp(this.roll, clamp(yr * 0.62, -1.25, 1.25), 5, dt);
    m.quaternion.setFromEuler(this.e.set(this.pitch, this.yaw, this.roll + this.spin));
    m.animate(dt, {
      flap: this.boosting ? 0.62 : clamp01(0.16 + (push ? 0.4 : 0) + Math.max(0, this.dir.y) * 0.75 - Math.max(0, -this.dir.y) * 0.5 + Math.max(0, 60 - this.speed) * 0.012),
      fold: clamp01(Math.max(0, -this.dir.y - 0.15) * 1.0 + (this.boosting ? 0.42 : 0) + (this.dodgeT > 0 ? 0.6 : 0)),
      bank: clamp(yr * 0.5, -1, 1), pitchRate: clamp(pr * 0.3, -0.8, 0.8), yawRate: clamp(-yr * 0.35, -1, 1),
      glow: 0.22 + (this.boosting ? 0.8 : 0) + this.nova * 0.006 + this.skim * 0.35,
    });
    m.u.uHit.value = Math.max(0, m.u.uHit.value - dt * 4);
  }
  effects(dt) {
    const fx = this.g.fx, fast = clamp01((this.speed - 74) / 60);
    for (let i = 0; i < 2; i++) {
      this.mount.wingTip(i ? 1 : -1, this.v);
      if (fast > 0.04 || this.dodgeT > 0) {
        if (!this.trails[i] || this.trails[i].dead) this.trails[i] = fx.ribbons.create(1, 1, 1, 0.3, 0.012);
        const t = this.trails[i];
        if (t) { const k = Math.max(fast, this.dodgeT > 0 ? 0.9 : 0); if (this.boosting) { t.r = 2.6 * k; t.g = 1.3 * k; t.b = 0.45 * k; } else { t.r = 0.6 * k; t.g = 0.75 * k; t.b = 0.9 * k; } fx.ribbons.push(t, this.v, dt); }
      } else if (this.trails[i]) { this.trails[i].dead = true; this.trails[i] = null; }
    }
    if (this.boosting && Math.random() < dt * 60) { this.v.set((Math.random() - 0.5) * 3, 0, 5).applyMatrix4(this.mount.matrixWorld); fx.p.emit(T.GLOW, this.v.x, this.v.y, this.v.z, this.vel.x * 0.4, this.vel.y * 0.4, this.vel.z * 0.4, 0.7, 2.4, 1.0, 0.3, 0.5, 0.1, 1); }
  }

  /** 擦弹：闪避瞬间贴近敌弹，触发「逆风时刻」 */
  graze(o) {
    if (o.done) return;
    o.done = true;
    this.nova = Math.min(100, this.nova + 5); this.energy = Math.min(100, this.energy + 8);
    this.g.stats.graze++;
    if (!this.grazeCd || this.g.time - this.grazeCd > 1.6) { this.grazeCd = this.g.time; this.g.slowmo(0.55, 0.28); this.g.hud.toast('逆风时刻'); this.g.audio.graze(); }
  }
  absorb(k) { this.hp = Math.min(100, this.hp + 1.1 * k); this.nova = Math.min(100, this.nova + 2.4 * k); this.energy = Math.min(100, this.energy + 2.5 * k); this.g.audio.mote(); }
  hurt(d, vel, env) {
    if (!this.alive || (this.inv > 0 && !env) || (this.dodging && !env) || this.g.god || this.g.cine) return;
    this.hp -= d * (env ? 1 : this.g.dmgScale); this.inv = env ? this.inv : 0.4; this.sinceHit = 0; this.g.stats.hurt += d;
    this.mount.u.uHit.value = 1; this.g.hurtK = 1; this.g.cam.shake(0.45 + d * 0.02); this.g.audio.hurt(); this.g.breakCombo();
    if (vel) this.push.addScaledVector(this.v.copy(vel).normalize(), 22);
    if (this.hp <= 0) { this.hp = 0; this.alive = false; this.g.onDeath(); }
  }
}
