import * as THREE from 'three';
import { clamp, clamp01, damp, smoothstep } from '../core/math.js';

/** 追随镜头：以瞄准方向为轴，坐骑在画面下三分之一处自由摆动 */
export class CameraRig {
  constructor(camera, game) {
    this.c = camera; this.g = game;
    this.trauma = 0; this.k = 0; this.fov = 68; this.roll = 0; this.dist = 17;
    this.pos = new THREE.Vector3(); this.v = new THREE.Vector3(); this.up = new THREE.Vector3(); this.r = new THREE.Vector3(); this.off = new THREE.Vector3(); this.look = new THREE.Vector3();
    this.blend = 1; this.from = { p: new THREE.Vector3(), q: new THREE.Quaternion(), f: 60 };
    this.q = new THREE.Quaternion();
  }
  shake(a) { this.trauma = Math.min(1.6, Math.max(this.trauma, a)); }
  kick(a) { this.k = Math.min(0.5, this.k + a); }
  /** 从当前机位平滑过渡回追随 */
  release(dur = 1.6) { this.from.p.copy(this.c.position); this.from.q.copy(this.c.quaternion); this.from.f = this.c.fov; this.blend = 0; this.bd = dur; }

  follow(dt, rdt) {
    const { c, g, v } = this, P = g.player, a = P.aim;
    const fast = clamp01((P.speed - 60) / 100);
    this.dist = damp(this.dist, 15.5 + fast * 5.5 + (P.boosting ? 1.5 : 0) - (P.speed < 45 ? 2.5 : 0), 3, dt);
    this.r.set(Math.cos(P.aimYaw), 0, -Math.sin(P.aimYaw));
    this.up.crossVectors(this.r, a).normalize();
    // 坐骑相对准星的偏移：转弯时拉到画面一侧
    v.copy(P.dir).sub(a);
    const ox = clamp(v.dot(this.r), -0.7, 0.7), oy = clamp(v.dot(this.up), -0.6, 0.6);
    this.off.lerp(v.set(-ox * 5.5, 4.7 - oy * 3.2, 0), 1 - Math.exp(-dt * 6));
    this.pos.copy(P.pos).addScaledVector(a, -this.dist).addScaledVector(this.r, this.off.x).addScaledVector(this.up, this.off.y);
    const d = g.world.sdf(this.pos, v);
    if (d < 3) this.pos.addScaledVector(v, 3 - d);
    c.position.copy(this.pos);
    this.roll = damp(this.roll, P.roll * 0.2, 4, dt);
    this.look.copy(this.pos).addScaledVector(a, 100);
    c.up.set(0, 1, 0); c.lookAt(this.look); c.rotateZ(this.roll);
    const f = 64 + fast * 17 + (P.boosting ? 7 : 0) + this.k * 5;
    this.fov = damp(this.fov, f, 4.5, dt);
    let fov = this.fov;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + rdt / this.bd);
      const k = smoothstep(0, 1, this.blend);
      c.position.lerpVectors(this.from.p, c.position.clone(), k); this.q.copy(c.quaternion); c.quaternion.slerpQuaternions(this.from.q, this.q, k); fov = this.from.f + (fov - this.from.f) * k;
    }
    this.finish(rdt, fov);
  }
  /** 过场：外部已设置好 position / lookAt */
  finish(rdt, fov) {
    const { c } = this;
    this.trauma = Math.max(0, this.trauma - rdt * 1.25); this.k *= Math.exp(-rdt * 9);
    const s = this.trauma * this.trauma, t = performance.now() * 0.001;
    if (s > 0.0005) {
      c.rotateX(s * 0.026 * (Math.sin(t * 61) + Math.sin(t * 37.3))); c.rotateY(s * 0.026 * (Math.sin(t * 53.7 + 2) + Math.sin(t * 41.1))); c.rotateZ(s * 0.03 * Math.sin(t * 47.9 + 4));
    }
    if (Math.abs(c.fov - fov) > 0.01) { c.fov = fov; c.updateProjectionMatrix(); }
  }
}
