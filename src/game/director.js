import * as THREE from 'three';
import { G } from '../core/globals.js';
import { clamp, clamp01, damp, easeInOut, smoothstep } from '../core/math.js';
import { SHRINES } from '../world/world.js';
import { T } from './fx.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const GATES = [[0, 215, 2560], [-26, 172, 2121], [168, 192, 1690], [-172, 232, 1240], [-420, 250, 960]].map((p) => V(...p));
const SUN_DAY = V(0.36, 0.27, -0.89).normalize();

/** 关卡导演：用生成器把演出、教学、战斗和 Boss 串成一条时间线 */
export class Director {
  constructor(game) { this.g = game; this.run = null; this.mk = []; this.checkpoint = 0; this.done = [false, false, false]; this.gates = []; this.sub = []; }
  markers() { return this.mk; }

  start(mode, checkpoint = 0) {
    this.mode = mode; this.mk = []; this.sub = []; this.clearGates(); this.camFn = null;
    if (checkpoint > 0) this.g.score = this.savedScore || 0;
    if (mode === 'story') this.run = this.story(checkpoint);
    else if (mode === 'endless') this.run = this.endless();
    else if (mode === 'free') this.run = this.free();
    else this.run = this.menu();
    this.wait = null;
    this.advance(0);
  }
  advance(dt) {
    if (!this.run) return;
    if (typeof this.wait === 'number') { this.wait -= dt; if (this.wait > 0) return; }
    else if (typeof this.wait === 'function' && !this.wait(dt)) return;
    const r = this.run.next();
    if (r.done) this.run = null; else this.wait = r.value ?? 0;
  }
  update(dt, rdt) { this.sub = this.sub.filter((f) => !f(dt)); this.updateGates(dt); this.advance(this.g.cine ? rdt : dt); }

  // —— 演出工具 ——
  /** 过场：fn(t 0..1, 秒) 摆放镜头；可跳过 */
  *cine(dur, fn, o = {}) {
    const g = this.g; let t = 0; g.cine = true; g.skip = false; g.hud.show(false); g.hud.e.skip.classList.toggle('on', o.skip !== false);
    this.camFn = () => fn(clamp01(t / dur), t);
    yield (dt) => { t += dt; return t >= dur || (o.skip !== false && g.skip); };
    if (!o.hold) this.endCine(o.rel ?? 1.8);
  }
  endCine(rel) { const g = this.g; g.cine = false; g.skip = false; this.camFn = null; g.hud.show(true); g.hud.caption(''); g.hud.card(''); g.hud.e.skip.classList.remove('on'); g.cam.release(rel); g.player.aimYaw = g.player.yaw; g.player.aimPitch = g.player.pitch; }
  cam(p, look, fov = 50) { const c = this.g.camera; c.position.copy(p); c.up.set(0, 1, 0); c.lookAt(look); this.fov = fov; }
  say(t, list) { let s = ''; for (const [a, b, str] of list) if (t >= a && t < b) s = str; this.g.hud.caption(s); }
  autopilot(dt, speed = 62) { const P = this.g.player; P.speed = damp(P.speed, speed, 2, dt); P.vel.copy(P.dir).multiplyScalar(P.speed); P.pos.addScaledVector(P.vel, dt); P.pose(dt, 0, 0, false); P.effects(dt); }

  resetWorld(mood) {
    const g = this.g;
    g.enemies.clear(); g.weapons.reset(); g.boss.active = false; g.boss.group.visible = false; g.boss.script = null; g.hud.boss(null); g.hud.tip(''); g.hud.card(''); g.hud.caption('');
    g.combat = false; g.fade(0); g.pipe.fx.uWhite.value = 0; g.aggression = g.baseAgg; g.weapons.spread = 1; g.weapons.maxLocks = 8;
    G.uBlight.value.set(0, 170, 0, 0); G.uPur.value.forEach((p) => p.set(0, 0, 0, 0)); G.uWaveGlow.value = 0; G.uShock.value.set(0, 0, 0, 0); G.uEclipse.value = 0; G.uSunDir.value.copy(SUN_DAY);
    g.mood.set(mood, 0); g.shrines.forEach((s) => (s.targetPower = 1)); this.done = [false, false, false];
  }

  // —— 风门 ——
  makeGate(p, dir, i) {
    const geo = new THREE.TorusGeometry(26, 0.5, 8, 90), m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...this.g.fxU, uTime: G.uTime, uK: { value: 1 }, uH: { value: 0 } },
      vertexShader: `varying vec2 vU; varying float vZ; uniform float uTime; void main(){ vU=uv; vec3 p=position; float a=atan(p.y,p.x); p.xy*=1.+.05*sin(a*9.+uTime*2.); p.z+=sin(a*6.-uTime*3.)*1.2; vec4 m=modelViewMatrix*vec4(p,1.); vZ=-m.z; gl_Position=projectionMatrix*m; }`,
      fragmentShader: `varying vec2 vU; varying float vZ; uniform float uTime,uK,uH; ${this.g.fxDepth} void main(){ float s=.55+.45*sin(vU.x*50.-uTime*5.); gl_FragColor=vec4(mix(vec3(.7,1.3,1.5),vec3(3.2,1.9,.6),uH)*(.6+s)*uK*softDepth(vZ,1.),1.); }`,
    }));
    m.position.copy(p); m.lookAt(p.clone().add(dir)); this.g.fxScene.add(m);
    return { m, p, dir, i, t: 0, hit: false };
  }
  clearGates() { this.gates.forEach((g) => { this.g.fxScene.remove(g.m); g.m.geometry.dispose(); g.m.material.dispose(); }); this.gates = []; this.gi = 0; }
  updateGates(dt) {
    const g = this.g, P = g.player;
    for (const q of this.gates) {
      q.m.material.uniforms.uH.value = damp(q.m.material.uniforms.uH.value, q.i === this.gi ? 1 : 0, 4, dt);
      if (q.hit) { q.t += dt; q.m.scale.setScalar(1 + q.t * 2.4); q.m.material.uniforms.uK.value = Math.max(0, 1 - q.t * 1.6); }
      else if (q.i === this.gi) {
        const d = P.pos.clone().sub(q.p), z = d.dot(q.dir), r = d.addScaledVector(q.dir, -z).length();
        if (Math.abs(z) < 9 && r < 29) { q.hit = true; this.gi++; P.speed = Math.max(P.speed, 135); P.energy = 100; g.audio.gate(q.i); g.fx.spray(T.GLOW, P.pos, 50, 60, 1.2, [2.6, 1.6, 0.6], 1.1, 0.2, 1.6, 0, P.vel, 0.6); g.pipe.wave(q.p, 90, 0.8, 0.5); g.addScore(150); }
        else if (z > 60) this.gi++; // 飞过头了就算过，不强迫回头
      }
    }
  }

  // —— 枯蚀与净化 ——
  spreadBlight(dur) { let t = 0; this.sub.push((dt) => { t += dt; G.uBlight.value.w = 9000 * Math.pow(clamp01(t / dur), 1.7); return t >= dur; }); }
  purify(i, pos, R, dur, delay = 0) {
    const g = this.g; let t = -delay, p = G.uPur.value[i], once = false; p.set(pos.x, pos.y, pos.z, 0);
    this.sub.push((dt) => {
      t += dt; if (t < 0) return false;
      if (!once) { once = true; g.fx.nova(pos, 700, [3.2, 2.1, 0.9], 2.6); g.cam.shake(1.3); }
      const k = clamp01(t / dur); G.uWaveGlow.value = 1 - k * k * k; p.w = R * (1 - Math.pow(1 - k, 2.2));
      if (p.w < 1600) for (let n = 0; n < 5; n++) { const a = Math.random() * 6.283, x = pos.x + Math.cos(a) * p.w, z = pos.z + Math.sin(a) * p.w; if (Math.hypot(x - g.camera.position.x, z - g.camera.position.z) > 900) continue; const y = g.world.ground(x, z, pos.y + 190); if (y > -200) g.fx.p.emit(T.GLOW, x, y + 1, z, 0, 9 + Math.random() * 14, 0, 2.6, 2.4, 1.5, 0.6, 1.6, 0.3, 0.6); }
      return k >= 1;
    });
  }

  // —— 时间线 ——
  *menu() {
    const g = this.g, P = g.player; this.resetWorld('golden'); g.audio.play('calm'); g.cine = true; g.hud.show(false);
    P.reset(V(-60, 300, 2500), -0.15); let t = 0;
    this.camFn = (dt) => {
      t += dt; const a = t * 0.045;
      P.aimYaw = P.yaw = -0.15 + Math.sin(t * 0.09) * 0.5; P.pitch = Math.sin(t * 0.21) * 0.07; P.updateDirs();
      if (P.pos.z < 700 || Math.abs(P.pos.x) > 900) { P.pos.set(-60, 300, 2700); P.mount.cape.ready = false; }
      this.autopilot(dt, 34);
      const s = V(Math.sin(1.95 + Math.sin(a) * 0.6) * 21, 3.2 + Math.sin(t * 0.17) * 3.5, Math.cos(1.95 + Math.sin(a) * 0.6) * 21).applyAxisAngle(V(0, 1, 0), P.yaw).add(P.pos);
      const lk = P.pos.clone().add(V(-7.6, 0.8, -2).applyAxisAngle(V(0, 1, 0), P.yaw)); this.cam(s, lk, 46);
    };
    yield () => false;
  }

  *story(cp) {
    const g = this.g, P = g.player;
    if (cp === 0) {
      this.resetWorld('golden'); g.audio.play('calm'); P.reset(V(0, 330, 3150), 0);
      yield* this.cine(17, (k, t) => {
        this.autopilot(g.rdt, 60); P.pitch = -0.07; P.updateDirs();
        if (t < 6) { const u = t / 6; this.cam(V(-900 + u * 210, 520 - u * 90, 1500 - u * 330), V(60, 215, -200), 42); }
        else if (t < 11) { const u = (t - 6) / 5; this.cam(P.pos.clone().add(V(15 - u * 5, 4 + u * 2, -34 + u * 20)), P.pos.clone().add(V(0, 0.4, 0)), 34); }
        else { const u = easeInOut((t - 11) / 6); this.cam(P.pos.clone().add(V(10 - u * 10, 5 + u * 1.5, -12 + u * 31)), P.pos.clone().add(V(0, 1.5, -10 - u * 60)), 48 + u * 14); }
        this.say(t, [[0.8, 5.4, '三座鸣石把群山托在云上。只要它们还在歌唱，Aeloria 就不会坠落。'], [6.3, 10.6, '你是御风者岚。阿曜驮着你，从学会走路之前就开始飞。'], [11.4, 14.6, '今天是逐日节。去追太阳吧。']]);
      });
      g.combat = false; this.clearGates();
      this.gates = GATES.map((p, i) => this.makeGate(p, (i < GATES.length - 1 ? GATES[i + 1].clone().sub(p) : V(0.3, 0, -1)).setY(0).normalize(), i));
      g.hud.card('逐日节', '序章'); this.sub.push(this.after(3.2, () => g.hud.card('')));
      const tips = ['移动<kbd style="margin:0 7px">鼠标</kbd>转向，朝光门飞去', '按住<kbd style="margin:0 7px">Shift</kbd>冲刺', '贴着山壁飞可以迅速回复灵息', '<kbd>空格</kbd>滚转闪避，配合 <kbd>A</kbd><kbd>D</kbd>选择方向', '俯冲蓄速，爬升减速'];
      const t0 = g.time;
      yield () => { g.hud.objective('逐日节', '穿过风门', null); g.hud.tip(tips[Math.min(this.gi, 4)]); this.mk = this.gates[this.gi] ? [{ pos: this.gates[this.gi].p, color: '#ffd27a', name: '风门' }] : []; return this.gi >= GATES.length || g.time - t0 > 120; };
      g.hud.tip(''); this.mk = []; yield 1.2; this.clearGates();
      yield* this.eclipse();
      this.setCP(1);
    }
    if (cp > 0) {
      this.resetWorld('eclipse'); G.uEclipse.value = 1; G.uBlight.value.w = 9000; this.done = [...(this.saved || [false, false, false])];
      g.shrines.forEach((s, i) => { s.targetPower = this.done[i] ? 1 : 0; if (this.done[i]) G.uPur.value[i].set(s.heart.x, s.heart.y, s.heart.z, 1150); });
      const n = this.done.filter(Boolean).length; g.weapons.maxLocks = 8 + (n > 0 ? 4 : 0); g.weapons.spread = n > 1 ? 2 : 1;
      P.reset(cp === 1 ? V(-330, 270, 1050) : V(0, 420, 900), 0); g.hud.show(true); g.cam.release(0.01); yield 0.5;
    }
    if (cp < 2) {
      while (this.done.includes(false)) yield* this.trial();
      this.setCP(2); yield 2.5;
    }
    yield* this.bossFight();
  }
  after(s, f) { return (dt) => { s -= dt; if (s <= 0) { f(); return true; } return false; }; }
  setCP(n) { this.checkpoint = n; this.saved = [...this.done]; this.savedScore = this.g.score; }

  *eclipse() {
    const g = this.g, P = g.player, S = G.uSunDir.value; g.audio.eclipse(); let hit = false, roar = false;
    P.pos.y = Math.max(P.pos.y, 260); const base = P.pos.clone();
    const rise = () => { g.boss.spawn(V(S.x * 2600 - 1300, 560, S.z * 2600), V(1, 0.12, 0.1)); g.boss.script = { goal: V(S.x * 2600 + 2600, 900, S.z * 2600), speed: 260, turn: 0.6 }; };
    yield* this.cine(15.5, (k, t) => {
      this.autopilot(g.rdt, 30); G.uEclipse.value = smoothstep(0.8, 7.0, t);
      if (t > 5.4 && !hit) { hit = true; g.mood.set('eclipse', 2.6); this.spreadBlight(8); g.shrines.forEach((s) => (s.targetPower = 0)); g.audio.play('dark'); g.cam.shake(1.1); g.fx.flash([0.9, 0.2, 0.25], 0.9); }
      if (t > 7.4 && !roar) { roar = true; rise(); g.audio.roar(); g.cam.shake(1.2); }
      if (t < 8.4) { const p = P.pos.clone().addScaledVector(S, -26).add(V(3.6, -2.2, 0)); this.cam(p, p.clone().addScaledVector(S, 100), 40 - t * 1.5); }
      else { const u = easeInOut(clamp01((t - 8.4) / 7)); this.cam(V(-520 + u * 260, 470 - u * 40, 1080 - u * 180), V(120, 190 + u * 40, -300), 50); }
      this.say(t, [[1.2, 4.8, '……太阳上有个缺口。'], [6.0, 8.3, '那不是云。它在吞食光。'], [9.2, 12.0, '噬日者醒了。鸣石一座接一座沉默。'], [12.3, 15.2, '唤醒三座鸣石，让光回来。']]);
    });
    G.uEclipse.value = 1; g.mood.set('eclipse', 0.5); G.uBlight.value.w = Math.max(G.uBlight.value.w, 5000); g.boss.active = false; g.boss.group.visible = false; g.boss.script = null;
    P.pos.copy(base); P.mount.cape.ready = false; P.reset(base, P.yaw);
  }

  *trial() {
    const g = this.g, P = g.player; g.combat = true;
    const pip = () => SHRINES.map((s, i) => [s.color, this.done[i]]);
    let cur = -1, tt = 6;
    g.hud.tip('按住<kbd style="margin:0 7px">左键</kbd>连射　按住<kbd style="margin:0 7px">右键</kbd>扫过敌人再松开，灵箭齐射'); this.sub.push(this.after(9, () => g.hud.tip('')));
    yield (dt) => { // 前往任意一座鸣石，路上有游骑骚扰
      this.mk = g.shrines.map((s, i) => ({ pos: s.heart, color: SHRINES[i].color, name: SHRINES[i].name })).filter((_, i) => !this.done[i]);
      g.hud.objective('蚀日', '飞向一座沉默的鸣石', pip()); g.heat = 0.35; g.audio.play(g.enemies.list.length ? 'battle' : 'dark');
      tt -= dt; if (tt < 0 && g.enemies.count('shardling') < 5) { tt = 15; this.wave('shardling', 5, 260); }
      cur = g.shrines.findIndex((s, i) => !this.done[i] && s.heart.distanceTo(P.pos) < 430); return cur >= 0;
    };
    const S = g.shrines[cur], n = this.done.filter(Boolean).length, H = S.heart; g.audio.play('battle'); g.hud.card(SHRINES[cur].name + '之石', '击碎蚀晶，唤醒鸣石'); this.sub.push(this.after(2.8, () => g.hud.card('')));
    const nodes = []; const cnt = 4 + n;
    for (let i = 0; i < cnt; i++) { const a = (i / cnt) * 6.283 + 0.5, p = V(H.x + Math.cos(a) * 64, H.y + 6 + (i % 2) * 24, H.z + Math.sin(a) * 64); const e = g.enemies.spawn('node', p); e.anchor = p; nodes.push(e); }
    for (let i = 0, k = 0; i < 40 && k < 4 + n * 2; i++) { const a = Math.random() * 6.283, r = 55 + Math.random() * 75, x = H.x + Math.cos(a) * r, z = H.z + Math.sin(a) * r, y = g.world.ground(x, z, H.y + 150); if (y < H.y - 110) continue; const nn = V(0, 1, 0), p = V(x, y, z); g.world.sdf(p, nn); if (nn.y < 0.5) continue; g.enemies.spawn('bloom', p, { up: nn }); k++; }
    let w = 2; const pool = [() => this.wave('shardling', 7 + n * 2, 240), () => this.wave('lancer', 1 + n, 260), () => { this.wave('shardling', 6, 240); this.wave('lancer', 1, 280); }]; let wi = 0; if (n === 2) { const h = g.enemies.spawn('hive', H.clone().add(V(210, 130, 60))); if (h) h.home = H; }
    yield (dt) => {
      const left = nodes.filter((e) => e.alive); this.mk = left.length ? [{ pos: H, color: SHRINES[cur].color, name: SHRINES[cur].name }] : [];
      g.hud.objective(SHRINES[cur].name + '之石', `击碎蚀晶　剩余 ${left.length}`, pip()); g.heat = 0.65 + 0.35 * (1 - left.length / cnt);
      for (const e of left) g.fx.beams.add(e.pos, H, 0.9, 0.5, 1.7, 0.16, 0.42, 1);
      w -= dt; if (w < 0 && g.enemies.count('shardling') + g.enemies.count('lancer') * 3 < 9) { w = 9; pool[wi++ % 3](); }
      return !left.length;
    };
    // 净化演出
    this.done[cur] = true; g.combat = false; g.weapons.clearOrbs(P.pos, 2000); for (const e of [...g.enemies.list]) g.later(0.9 + e.pos.distanceTo(H) / 420, () => e.hit(9999)); S.targetPower = 1; g.audio.purify(); this.purify(cur, H, 1150, 8.5, 0.9); g.slowmo(1.0, 0.25);
    const from = P.pos.clone().sub(H).setY(0).normalize(), ang = Math.atan2(from.x, from.z);
    yield* this.cine(8.2, (k, t) => { P.pos.addScaledVector(P.vel.setLength(20), g.rdt); P.pose(g.rdt, 0, 0, false); const a = ang + 0.35 + t * 0.075, R = 108 + easeInOut(k) * 190; this.cam(V(H.x + Math.sin(a) * R, H.y + 16 + easeInOut(k) * 92, H.z + Math.cos(a) * R), H.clone().add(V(0, -4 - k * 26, 0)), 52); this.say(t, [[1.6, 7.4, [['它在回应你。听，风里有了声音。', '山在呼吸了。再快一点。', '三座鸣石同声。连天幕都在颤。'][n]][0]]]); });
    P.hp = 100; P.energy = 100; P.nova = Math.min(100, P.nova + 34); if (n === 2) P.nova = 100;
    if (n === 0) { g.weapons.maxLocks = 12; g.hud.toast('灵箭齐射上限 12'); } else if (n === 1) { g.weapons.spread = 2; g.hud.toast('灵矢化为双翼齐发'); } else g.hud.toast('新星已满盈');
    g.audio.play('dark'); this.setCP(1); this.mk = []; this.away(H); yield 2.2;
  }
  /** 过场结束后保证玩家不会卡在山里 */
  away(H) { const P = this.g.player; if (this.g.world.sdf(P.pos) < 12) { P.reset(H.clone().add(V(0, 70, 130)), 0); } }
  wave(kind, n, R) { const g = this.g, P = g.player; const a0 = Math.atan2(-P.dir.x, -P.dir.z) + Math.PI + (Math.random() - 0.5) * 1.6; for (let i = 0; i < n; i++) { const a = a0 + (Math.random() - 0.5) * 0.8, p = V(P.pos.x + Math.sin(a) * R * (0.9 + Math.random() * 0.4), P.pos.y + 20 + Math.random() * 70, P.pos.z + Math.cos(a) * R * (0.9 + Math.random() * 0.4)); if (g.world.sdf(p) < 8) p.y += 120; g.later(i * 0.12, () => g.enemies.spawn(kind, p)); } }

  *bossFight() {
    const g = this.g, P = g.player, B = g.boss; g.combat = false; g.enemies.clear(); g.weapons.reset2?.(); this.mk = [];
    g.audio.play('dark'); P.reset(V(0, 380, 1000), 0); let r1 = false;
    B.spawn(V(-430, -420, 420), V(0.35, 1, 0.1).normalize()); B.script = { goal: V(-120, 900, 250), speed: 175, turn: 0.35 };
    yield* this.cine(11.5, (k, t) => {
      this.autopilot(g.rdt, 22);
      if (t > 1.6 && !r1) { r1 = true; g.audio.roar(); g.cam.shake(1.5); }
      if (t > 4.6) B.script = { goal: V(520, 330, 620), speed: 150, turn: 0.95 };
      if (t < 5.6) this.cam(V(-120, 60 + t * 34, 960 - t * 12), V(-330 + t * 22, 60 + t * 92, 330), 58); else { const h = B.pos; this.cam(P.pos.clone().add(V(16, 7, 34)), P.pos.clone().lerp(h, 0.72), 54); }
      if (t > 6.6 && t < 10.6) g.hud.card('噬日者', '它把太阳含在喉咙里'); else g.hud.card('');
    });
    B.script = null; B.mode = 'orbit'; B.mt = 0; g.combat = true; g.audio.play('boss'); g.heat = 0.8; g.hud.objective('噬日者', '击碎它背脊上的日核', null); let add = 14;
    yield (dt) => {
      g.hud.boss(B.hpFrac); g.heat = 0.6 + B.phase * 0.14; this.mk = B.phase === 3 ? [{ pos: B.heart.pos, color: '#ffb545', name: '噬日之心' }] : [{ pos: B.cores.find((c) => c.alive && c.open)?.pos || B.pos, color: '#ffb545', name: '日核' }];
      add -= dt; if (add < 0) { add = 17; if (g.enemies.list.length < 8) this.wave('shardling', 5, 240); }
      return !B.heart.alive;
    };
    yield* this.finale();
  }

  *finale() {
    const g = this.g, P = g.player, B = g.boss; g.combat = false; g.enemies.list.forEach((e) => (e.hp = 0, e.alive = false)); g.weapons.reset(); this.mk = []; g.hud.boss(null); g.audio.supernova(3.6); B.script = null; B.dying = 0.001;
    let boom = false, dawn = false, flock = false; const c0 = new THREE.Vector3();
    yield* this.cine(24, (k, t) => {
      B.dying = Math.min(1, t / 3.4); this.autopilot(g.rdt, 26);
      if (t < 3.6) { if (Math.random() < 0.5) { const s = B.segs[(Math.random() * 86) | 0]; g.fx.explode(s, 9, null, [5, 2.2, 0.7]); g.cam.shake(0.5); } const h = B.head.position; c0.copy(h); this.cam(h.clone().add(V(150 - t * 14, 44, 190 - t * 18)), h, 46); g.pipe.fx.uWhite.value = smoothstep(3.0, 3.6, t); }
      else {
        const u = t - 3.6;
        if (!boom) { boom = true; B.active = false; B.group.visible = false; G.uShock.value.set(c0.x, c0.z, 0, 1); g.fx.nova(c0, 3200, [4.4, 2.9, 1.4], 6); g.fx.nova(c0, 1500, [4.6, 1.8, 0.8], 3.4); g.cam.shake(1.6); G.uPur.value[3].set(c0.x, c0.y, c0.z, 1); G.uWaveGlow.value = 1; P.pos.set(c0.x * 0.5, Math.max(330, c0.y - 60), 1250); P.yaw = P.aimYaw = 0; P.pitch = 0; P.updateDirs(); P.mount.cape.ready = false; }
        g.pipe.fx.uWhite.value = Math.max(0, 1 - u * 0.62);
        G.uShock.value.z = 9000 * Math.pow(clamp01(u / 13), 0.82); G.uPur.value[3].w = Math.min(12000, 40 + u * u * 95 + u * 260);
        if (!dawn) { dawn = true; g.mood.set('dawn', 5); } G.uEclipse.value = 1 - smoothstep(0.4, 5.5, u);
        if (u > 4 && !flock) { flock = true; g.audio.play('triumph'); g.flock.visible = true; }
        if (u < 8) { const e = easeInOut(clamp01(u / 8)); this.cam(V(-760 + e * 300, 700 - e * 120, 1500 - e * 250), c0.clone().lerp(V(100, 60, -300), e), 60 - e * 8); }
        else { const e = easeInOut(clamp01((u - 8) / 12)); this.cam(P.pos.clone().add(V(-15 + e * 9, 2.5 + e * 7, -19 + e * 52)), P.pos.clone().add(V(0, 0, -e * e * 34)), 44 + e * 14); }
        this.say(u, [[6.2, 9.6, '云海第一次散开。原来下面是一整片海。'], [11.2, 15.4, '太阳还回来了。'], [16.0, 20.0, '再飞一会儿吧，阿曜。']]);
      }
    }, { skip: false, rel: 3 });
    G.uShock.value.set(0, 0, 9000, 1); g.pipe.fx.uWhite.value = 0; g.onVictory();
    g.hud.objective('黎明', '自由飞行　按 Esc 离开', null); yield () => false;
  }

  *endless() {
    const g = this.g, P = g.player; this.resetWorld('eclipse'); G.uEclipse.value = 1; G.uBlight.value.w = 9000; g.shrines.forEach((s) => (s.targetPower = 0)); G.uPur.value[0].set(0, 170, 0, 1500);
    g.weapons.maxLocks = 12; g.weapons.spread = 2; P.reset(V(0, 420, 1100), 0); g.hud.show(true); g.cam.release(0.01); g.combat = true; g.audio.play('battle'); g.waveN = 0;
    for (;;) {
      const n = ++g.waveN; g.hud.toast(`第 ${n} 波`); g.aggression = g.baseAgg * (1 + n * 0.055); g.heat = Math.min(1, 0.45 + n * 0.06);
      this.wave('shardling', Math.min(26, 5 + n * 2), 270); if (n > 1) this.wave('lancer', Math.min(8, Math.ceil(n / 2)), 300);
      if (n % 3 === 0) { const h = g.enemies.spawn('hive', P.pos.clone().add(V(0, 90, -420))); if (h) h.home = V(0, 420, 700); }
      if (n % 5 === 0) { g.boss.spawn(V(-500, -400, 600), V(0.3, 1, 0)); g.boss.mode = 'orbit'; g.audio.play('boss'); g.audio.roar(); }
      yield 2.5;
      yield () => { const b = g.boss.active; g.hud.boss(b ? g.boss.hpFrac : null); g.hud.objective('无尽蚀潮', `第 ${n} 波　剩余 ${g.enemies.list.length + (b ? 1 : 0)}`, null); this.mk = b ? [{ pos: g.boss.phase === 3 ? g.boss.heart.pos : g.boss.pos, color: '#ffb545', name: '噬日者' }] : g.enemies.list.length < 4 ? g.enemies.list.map((e) => ({ pos: e.pos, color: '#ff7a68' })) : []; if (b && !g.boss.heart.alive) { g.fx.nova(g.boss.pos, 900, [4, 2.2, 0.9], 2.6); g.boss.active = false; g.boss.group.visible = false; g.audio.nova(); g.audio.play('battle'); } return !g.enemies.list.length && !g.boss.active; };
      P.hp = Math.min(100, P.hp + 25); g.addScore(500 * n); yield 2;
    }
  }
  *free() {
    const g = this.g; this.resetWorld('golden'); g.flock.visible = true; g.audio.play('calm'); g.player.reset(V(0, 300, 2500), 0); g.hud.show(true); g.cam.release(0.01); g.hud.objective('自由翱翔', '按 N 切换天光', null); this.fm = 0; yield () => false;
  }
  cycleMood() { const g = this.g; if (this.mode !== 'free') return; this.fm = (this.fm + 1) % 4; const m = ['golden', 'night', 'dawn', 'eclipse'][this.fm]; g.mood.set(m, 3.5); const e0 = G.uEclipse.value, e1 = m === 'eclipse' ? 1 : 0; let t = 0; this.sub.push((dt) => { t += dt / 3.5; G.uEclipse.value = e0 + (e1 - e0) * clamp01(t); return t >= 1; }); g.hud.toast(['黄金时刻', '星夜', '黎明', '日蚀'][this.fm]); g.audio.play(m === 'eclipse' ? 'dark' : m === 'dawn' ? 'triumph' : 'calm'); }
}
