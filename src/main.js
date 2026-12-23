import * as THREE from 'three';
import { G, Mood } from './core/globals.js';
import { SKY_GLSL, SKY_UNIFORMS } from './core/glsl.js';
import { FX_DEPTH, FX_DEPTH_U } from './core/fxlib.js';
import { bakeTextures } from './core/textures.js';
import { Pipeline } from './core/pipeline.js';
import { Input } from './core/input.js';
import { AudioEngine } from './core/audio.js';
import { clamp, clamp01, damp } from './core/math.js';
import { World, SHRINES } from './world/world.js';
import { CreatureLib, mountMaterial } from './entities/mount.js';
import { Shrine } from './entities/shrine.js';
import { Enemies } from './entities/enemies.js';
import { Boss } from './entities/boss.js';
import { FX } from './game/fx.js';
import { Weapons } from './game/weapons.js';
import { Player } from './game/player.js';
import { CameraRig } from './game/camera.js';
import { HUD } from './game/hud.js';
import { Director } from './game/director.js';

const $ = (s) => document.querySelector(s);
const store = { get: (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return { ...d }; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 无痕模式 */ } } };
const DIFF = { easy: { dmg: 0.55, agg: 0.75, hp: 0.8 }, normal: { dmg: 1, agg: 1, hp: 1 }, hard: { dmg: 1.55, agg: 1.4, hp: 1.25 } };

class Game {
  constructor() {
    this.opt = store.get('aeloria.opts2', { quality: 'high', diff: 'normal', invert: '0', sens: 1, vol: 0.8 });
    this.best = store.get('aeloria.best2', { endless: 0, wave: 0, story: 0 });
    this.time = 0; this.scale = 1; this.slowT = 0; this.state = 'load'; this.queue = []; this.heat = 0; this.hurtK = 0; this.shadowTick = 0;
    this.score = 0; this.combo = 0; this.comboT = 0; this.aggression = this.baseAgg = 1; this.dmgScale = 1; this.hpScale = 1; this.fadeV = 1; this.fadeT = 1; this.stats = {};
    this.fxU = FX_DEPTH_U; this.fxDepth = FX_DEPTH;
  }
  get playing() { return this.state === 'play'; }

  async init() {
    const canvas = $('#scene');
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false }));
    r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.info.autoReset = false;
    this.scene = new THREE.Scene(); this.fxScene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 1, 16000);
    this.mood = new Mood();
    this.tex = bakeTextures(r);
    this.pipe = new Pipeline(r, this.tex);
    this.pipe.setQuality(this.opt.quality);
    this.audio = new AudioEngine(); this.audio.vol = this.opt.vol;
    this.input = new Input(canvas);

    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sun.castShadow = true; this.sun.shadow.mapSize.setScalar(this.pipe.q.shadow);
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 1.1; this.sun.shadow.radius = 2.2;
    this.scene.add(this.sun, this.sun.target);
    this.setupEnv();

    const bar = $('.lb i'); let wp = 0, cp = 0; const prog = () => (bar.style.transform = `scaleX(${wp * 0.8 + cp * 0.1})`);
    this.world = new World(this.tex); this.world.setVeg(this.pipe.q.veg);
    this.lib = new CreatureLib(this.tex);
    await Promise.all([this.world.load((p) => { wp = p; prog(); }), this.lib.load().then(() => { cp = 1; prog(); })]);
    $('#load p').textContent = '正在点亮天空'; await new Promise((f) => setTimeout(f, 30));
    this.scene.add(this.world.group); this.fxScene.add(this.world.fx);
    this.shrines = SHRINES.map((d) => { const s = new Shrine(d, this.tex, this.world.ground(d.pos[0], d.pos[2], 500)); this.scene.add(s); return s; });
    this.fx = new FX(this.tex, this.world, this.pipe, this.scene, this.fxScene);
    this.cam = new CameraRig(this.camera, this);
    this.hud = new HUD(this);
    this.enemies = new Enemies(this.scene, this); this.boss = new Boss(this.scene, this);
    this.player = new Player(this, this.lib);
    this.weapons = new Weapons(this);
    this.makeFlock();
    this.director = new Director(this);
    this.resize(); addEventListener('resize', () => this.resize());
    this.bindUI();
    this.applyOpts();
    this.newStats();
    this.toMenu();
    // 预热着色器，避免首战卡顿
    this.boss.spawn(new THREE.Vector3(0, 900, 0), new THREE.Vector3(0, 0, 1)); this.boss.active = false; this.flock.visible = true;
    this.frame(0.016); this.renderer.compile(this.scene, this.camera); this.frame(0.016);
    this.boss.group.visible = false; this.flock.visible = false;
    bar.style.transform = 'scaleX(1)';
    $('#load').style.opacity = 0; setTimeout(() => $('#load').remove(), 1500);
    this.fade(0);
    let last = performance.now();
    const loop = (now) => { requestAnimationFrame(loop); const dt = Math.min(0.05, (now - last) / 1000); last = now; if (!this.frozen) this.frame(dt); this.adapt(dt); };
    requestAnimationFrame(loop);
  }

  setupEnv() {
    // 天空 → PMREM 环境光
    this.pm = new THREE.PMREMGenerator(this.renderer);
    this.envScene = new THREE.Scene();
    this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { ...SKY_UNIFORMS() }, vertexShader: 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: `varying vec3 vD; ${SKY_GLSL} void main(){ vec3 d=normalize(vD); vec3 c=skyBase(d); vec3 cl=mix(uCloudDark,uCloudLit*.55+uSunCol*.05,.55); c=mix(c,cl,smoothstep(.02,-.25,d.y)*.85); gl_FragColor=vec4(c*1.15,1.); }` })));
    this.envT = 0;
  }
  updateEnv(rdt) {
    this.envT -= rdt;
    if (this.env && !(this.mood.changed && this.envT <= 0) && !this.envDirty) return;
    this.envDirty = this.mood.changed; this.envT = 0.3;
    const rt = this.pm.fromScene(this.envScene, 0, 0.1, 100);
    this.env?.dispose(); this.env = rt; this.scene.environment = rt.texture;
  }
  makeFlock() { // 伴飞的野生鳐群
    const n = 15, m = mountMaterial(this.tex, 'F'), I = (this.flock = new THREE.InstancedMesh(this.lib.flockGeo, m, n));
    I.frustumCulled = false; I.visible = false; I.customDepthMaterial = m.userData.depth; this.scene.add(I);
    this.fl = Array.from({ length: n }, (_, i) => ({ a: (i / n) * 6.283, r: 40 + (i % 5) * 26, h: (Math.sin(i * 7.3)) * 34, s: 0.55 + (i % 4) * 0.22, sp: 0.1 + (i % 3) * 0.035 }));
    this.flC = new THREE.Vector3(0, 300, 1500); this.fo = new THREE.Object3D();
  }
  updateFlock(dt) {
    if (!this.flock.visible) return;
    const t = this.time, P = this.player, v = new THREE.Vector3().copy(P.pos).addScaledVector(P.dir, 110); this.flC.lerp(v, 1 - Math.exp(-dt * 0.55));
    this.fl.forEach((f, i) => { const a = f.a + t * f.sp, x = Math.cos(a) * f.r * 1.7, z = Math.sin(a) * f.r; this.fo.position.set(this.flC.x + x, this.flC.y + f.h + Math.sin(t * 0.4 + i) * 9, this.flC.z + z); this.fo.rotation.set(0, Math.atan2(Math.sin(a) * 1.7, -Math.cos(a)), -0.32, 'YXZ'); this.fo.scale.setScalar(f.s); this.fo.updateMatrix(); this.flock.setMatrixAt(i, this.fo.matrix); });
    this.flock.instanceMatrix.needsUpdate = true;
  }

  // —— 流程 ——
  newStats() { this.stats = { kills: 0, salvo: 0, graze: 0, skim: 0, hurt: 0, maxCombo: 0, t0: this.time }; this.score = 0; this.combo = 0; }
  screen(id) { for (const s of ['menu', 'opts', 'pause', 'end']) $('#' + s).classList.toggle('off', s !== id); this.scr = id; }
  toMenu() { this.state = 'menu'; this.paused = false; this.input.unlock(); this.screen('menu'); this.flock.visible = false; this.director.start('menu'); $('#bestE').textContent = this.best.wave ? `最远第 ${this.best.wave} 波，${this.best.endless.toLocaleString('en-US')} 分` : '一波强过一波，看你能撑多久'; }
  begin(mode, cp = 0) { this.audio.init(); this.audio.setVolume(this.opt.vol); this.screen(null); this.paused = false; this.mode = mode; this.fadeV = 1; this.fade(0); if (cp === 0) this.newStats(); this.state = 'play'; this.flock.visible = false; this.scale = 1; this.slowT = 0; this.queue = []; this.won = false; this.god = false; this.cine = false; this.input.lock(); this.director.start(mode, cp); }
  retry() { this.begin(this.mode, this.mode === 'story' ? this.director.checkpoint : 0); }
  pause(b) { if (!this.playing || this.scr === 'end') return; this.paused = b; this.screen(b ? 'pause' : null); if (b) this.input.unlock(); else this.input.lock(); if (this.audio.ready) b ? this.audio.ctx.suspend() : this.audio.ctx.resume(); }
  onDeath() { this.fx.explode(this.player.pos, 6, null, [3, 1.6, 0.8]); this.player.mount.visible = this.player.mount.cape.mesh.visible = false; this.slowmo(1.4, 0.2); this.combat = false; this.later(1.0, () => { this.player.mount.visible = this.player.mount.cape.mesh.visible = true; this.finish(false); }); }
  onVictory() { this.won = true; this.best.story = Math.max(this.best.story, this.score); store.set('aeloria.best2', this.best); this.finish(true); }
  finish(win) {
    this.state = 'end'; this.input.unlock(); this.hud.show(false); this.screen('end');
    const s = this.stats, sec = Math.round(this.time - s.t0), en = this.mode === 'endless';
    if (en && this.score > this.best.endless) { this.best.endless = this.score; this.best.wave = this.waveN; store.set('aeloria.best2', this.best); }
    $('#eS').textContent = win ? '黎明' : en ? `止步第 ${this.waveN} 波` : '坠落'; $('#eT').textContent = win ? '太阳还在' : en ? '蚀潮退去' : '风还没停';
    const rank = win ? (s.hurt < 60 ? 'S' : s.hurt < 160 ? 'A' : s.hurt < 320 ? 'B' : 'C') : ''; $('#eR').textContent = rank;
    $('#eD').innerHTML = [['得分', this.score.toLocaleString('en-US')], ['用时', `${(sec / 60) | 0}:${String(sec % 60).padStart(2, '0')}`], ['击破', s.kills], ['最高连击', s.maxCombo], ['最大齐射', s.salvo], ['擦弹', s.graze]].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
    $('#eA').textContent = win ? '再飞一次' : en ? '再来一次' : '从检查点重来'; $('#eM').textContent = win ? '返回标题' : '返回标题';
  }
  bindUI() {
    document.querySelectorAll('button').forEach((b) => { b.addEventListener('mouseenter', () => this.audio.ui(0)); b.addEventListener('click', () => this.audio.ui(1)); });
    document.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => { const k = b.dataset.go; if (k === 'opts') { this.back = 'menu'; this.screen('opts'); } else this.begin(k); }));
    $('#optBack').onclick = () => this.screen(this.back); $('#pR').onclick = () => this.pause(false); $('#pC').onclick = () => { this.audio.ctx?.resume(); this.retry(); }; $('#pO').onclick = () => { this.back = 'pause'; this.screen('opts'); }; $('#pM').onclick = () => { this.audio.ctx?.resume(); this.toMenu(); };
    $('#eA').onclick = () => (this.won ? this.begin('story') : this.retry()); $('#eM').onclick = () => this.toMenu();
    document.querySelectorAll('.seg').forEach((s) => s.querySelectorAll('button').forEach((b) => (b.onclick = () => { this.opt[s.dataset.k] = b.dataset.v; this.applyOpts(); })));
    $('#oS').oninput = (e) => { this.opt.sens = +e.target.value; this.applyOpts(); }; $('#oV').oninput = (e) => { this.opt.vol = +e.target.value; this.applyOpts(); };
    this.input.onClick = () => { if (this.playing && !this.paused) this.input.lock(); };
    this.input.onLock = (l) => { if (!l && this.playing && !this.paused && !this.cine && document.hasFocus()) this.pause(true); };
    this.input.onKey = (k) => {
      if (k === 'Escape' || k === 'KeyP') { if (this.playing) this.pause(!this.paused); }
      if (k === 'KeyN') this.director.cycleMood();
      if (this.cine && this.playing && (k === 'Space' || k === 'Enter')) this.skip = true;
    };
    addEventListener('blur', () => { if (this.playing && !this.cine && !window.__dbg) this.pause(true); });
  }
  applyOpts() {
    const o = this.opt; store.set('aeloria.opts2', o);
    document.querySelectorAll('.seg').forEach((s) => s.querySelectorAll('button').forEach((b) => b.classList.toggle('on', String(o[s.dataset.k]) === b.dataset.v)));
    $('#oS').value = o.sens; $('#oV').value = o.vol; this.input.sens = o.sens; this.input.invert = o.invert === '1'; this.audio.setVolume(o.vol);
    const d = DIFF[o.diff]; this.dmgScale = d.dmg; this.baseAgg = this.aggression = d.agg; this.hpScale = d.hp;
    if (this.curQ !== o.quality) { this.curQ = o.quality; this.pipe.dyn = 1; this.capped = false; this.trial = null; this.at = 0; this.pipe.setQuality(o.quality); this.world.setVeg(this.pipe.q.veg); const s = this.sun.shadow; s.mapSize.setScalar(this.pipe.q.shadow); s.map?.dispose(); s.map = null; }
  }
  resize() { const w = innerWidth, h = innerHeight, d = devicePixelRatio || 1; this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.pipe.resize(w, h, d); this.hud.resize(w, h, d); }
  /** 动态分辨率：掉帧时降低内部渲染尺寸；若降了也没变快，说明是刷新率上限，恢复并停手 */
  adapt(dt) {
    if (document.hidden || this.capped || dt > 0.049) return;
    this.ft = damp(this.ft || 0.016, dt, 1.2, dt); this.at = (this.at || 0) + dt;
    if (this.at < 3.5) return;
    this.at = 0;
    const p = this.pipe;
    if (this.trial) {
      const { dyn, ft } = this.trial; this.trial = null;
      if (this.ft > ft * 0.93) { this.capped = true; p.dyn = dyn; p.build(); return; }
    }
    if (this.ft > 0.0235 && p.dyn > 0.55) { this.trial = { dyn: p.dyn, ft: this.ft }; p.dyn *= 0.85; p.build(); }
  }

  // —— 事件 ——
  targets() { return this.boss.active ? [...this.enemies.list, ...this.boss.targets()] : this.enemies.list; }
  later(t, f) { this.queue.push({ t, f }); }
  slowmo(d, s) { this.slowT = Math.max(this.slowT, d); this.slowS = s; }
  fade(v) { this.fadeT = v; }
  addScore(n) { this.score += Math.round(n); }
  breakCombo() { this.combo = 0; }
  onHit(e) { this.hud.hitK = 1; if (e.maxHp > 60 && Math.random() < 0.35) this.hud.num(e.pos, String(9 + ((Math.random() * 5) | 0)), false); }
  onKill(e) { this.combo++; this.comboT = 5; this.stats.kills++; this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo); const s = Math.round(e.D.score * (1 + Math.min(this.combo, 40) * 0.05)); this.addScore(s); this.hud.killK = 1; this.hud.num(e.pos, '+' + s, true); this.weapons.dropMotes(e.pos, e.D.motes); }
  onBossPhase(n) { this.hud.toast(n === 2 ? '日核再生' : '噬日之心暴露'); this.hud.objective('噬日者', n === 2 ? '击碎剩余的日核' : '它张开了嘴。射向喉咙里的太阳', null); this.cam.shake(1.2); }
  onBossDown() { this.addScore(20000); }

  frame(rdt) {
    this.rdt = rdt;
    const frozen = this.paused;
    if (this.slowT > 0) { this.slowT -= rdt; this.scale = damp(this.scale, this.slowS, 22, rdt); } else this.scale = damp(this.scale, 1, 7, rdt);
    const dt = frozen ? 0 : rdt * this.scale; this.time += dt; G.uTime.value = this.time;
    const c = this.input.read(rdt);
    this.queue = this.queue.filter((q) => { q.t -= dt; if (q.t <= 0) { q.f(); return false; } return true; });
    if (!frozen) {
      this.mood.update(rdt);
      const live = this.playing && !this.cine && this.player.alive;
      if (live) {
        if (c.nova && this.player.nova >= 100) { this.player.nova = 0; this.weapons.nova(); }
        this.player.update(dt, c);
      } else if (this.state === 'end' && this.player.alive) this.director.autopilot(dt, 40);
      if (this.playing || this.state === 'end') this.director.update(dt, rdt); else this.director.advance(rdt);
      if (this.state !== 'menu') { this.enemies.update(dt); this.boss.update(dt); this.weapons.update(dt, live ? c : {}); }
      this.shrines.forEach((s) => s.update(dt, this.time)); this.updateFlock(dt);
      this.comboT -= dt; if (this.comboT < 0) this.combo = 0;
      if (this.director.camFn) { this.director.camFn(rdt); this.cam.finish(rdt, this.director.fov); } else this.cam.follow(Math.max(dt, rdt * 0.35), rdt);
    }
    const P = this.player, cp = this.camera.position; G.uPlayer.value.copy(P.pos);
    // 光照
    const sc = this.mood.cur.sunCol, m = Math.max(...sc); this.sun.color.setRGB(sc[0] / m, sc[1] / m, sc[2] / m); this.sun.intensity = m * 0.86; this.scene.environmentIntensity = this.mood.cur.ambient * 1.05;
    this.fitShadow(); this.updateEnv(rdt);
    this.world.update(cp);
    // 后期
    const f = this.pipe.fx, spd = this.cine ? 0 : clamp01((P.speed - 78) / 90);
    this.hurtK *= Math.exp(-rdt * 3.2); f.uHurt.value = this.playing ? Math.max(this.hurtK * 0.75, P.hp < 28 && P.alive ? 0.22 + 0.12 * Math.sin(this.time * 6) : 0) : 0;
    f.uRadial.value = damp(f.uRadial.value, this.cine ? 0 : spd * 0.42 + (P.boosting ? 0.5 : 0) + (this.scale < 0.6 ? 0.25 : 0), 5, rdt); f.uChroma.value = 0.22 + spd * 0.5 + this.hurtK * 2.5 + (1 - this.scale) * 0.9; f.uFocus.value = damp(f.uFocus.value, 1 - this.scale, 8, rdt); f.uSat.value = 1.1 - (1 - this.scale) * 0.25;
    f.uExposure.value = this.mood.cur.exposure; f.uFlareOn.value = this.flareVis() * this.mood.cur.sunDisk; f.uBars.value = damp(f.uBars.value, this.cine && this.playing ? 1 : 0, 4, rdt);
    this.fadeV = damp(this.fadeV, this.fadeT, 2.6, rdt); f.uFade.value = this.fadeV < 0.004 ? 0 : this.fadeV;
    FX_DEPTH_U.tSceneDepth.value = this.pipe.rtScene.depthTexture; FX_DEPTH_U.uFxRes.value.copy(this.pipe.size); FX_DEPTH_U.uFxNF.value.set(this.camera.near, this.camera.far);
    this.fx.update(dt, rdt, cp, P.vel, this.cine ? 0.004 : 0.004 + spd * 0.055, clamp01(G.uCorona.value));
    this.pipe.update(dt, this.camera);
    this.renderer.info.reset();
    this.pipe.render(this.scene, this.fxScene, this.camera);
    this.hud.update(rdt); this.hud.e.unlock.classList.toggle('off', !(this.playing && !this.cine && !this.paused && !this.input.locked));
    this.audio.update(clamp01((P.speed - 20) / 140) * (this.playing ? 1 : 0.4), P.skim, P.boosting && this.playing, this.heat);
  }
  flareVis() { // 太阳是否被山体遮住
    if (((this.shadowTick++) & 7) === 0) { const a = this.camera.position, b = a.clone().addScaledVector(G.uSunDir.value, 2600), d = this.camera.getWorldDirection(new THREE.Vector3()).dot(G.uSunDir.value); this.fv = d > 0.55 && !this.world.blocked(a, b) ? clamp((d - 0.55) * 3, 0, 1) : 0; }
    return (this.fk = damp(this.fk || 0, this.fv, 8, this.rdt));
  }
  fitShadow() {
    const s = this.sun, c = this.camera, S = G.uSunDir.value, E = 330, f = c.getWorldDirection(new THREE.Vector3()), t = s.target.position;
    const cam = s.shadow.camera; if (cam.right !== E) { cam.left = cam.bottom = -E; cam.right = cam.top = E; cam.near = 1; cam.far = 2400; cam.updateProjectionMatrix(); }
    const d = this.cine && this.state !== 'menu' ? 200 : 215; t.copy(c.position).addScaledVector(f, d);
    // 对齐到纹素，消除阴影抖动
    const tx = (E * 2) / this.pipe.q.shadow, r = new THREE.Vector3().crossVectors(S, new THREE.Vector3(0, 1, 0)).normalize(), u = new THREE.Vector3().crossVectors(r, S), a = t.dot(r), b = t.dot(u);
    t.addScaledVector(r, Math.round(a / tx) * tx - a).addScaledVector(u, Math.round(b / tx) * tx - b); s.position.copy(t).addScaledVector(S, 1200); t.x += 0; s.target.updateMatrixWorld();
  }
}

const game = new Game();
game.init().catch((e) => { console.error(e); $('#load p').textContent = '加载失败：' + e.message; });
if (import.meta.env.DEV) {
  // 开发用：逐帧步进与摆机位
  const V3 = THREE.Vector3;
  window.__game = game;
  window.__G = G;
  window.dbg = {
    step(n, dt = 1 / 60) { for (let i = 0; i < n; i++) game.frame(dt); },
    hide() { for (const s of ['#hud', '#menu', '#ov', '#cap', '#card', '#unlock', '#load']) { const e = document.querySelector(s); if (e) e.style.display = 'none'; } },
    show() { for (const s of ['#hud', '#menu', '#ov', '#cap', '#card', '#unlock']) document.querySelector(s).style.display = ''; },
    async free(mode = 'free') { while (game.state === 'load') await new Promise((r) => setTimeout(r, 200)); game.frozen = true; window.__dbg = true; game.begin(mode); this.hide(); this.step(60); },
    view(p, l, f = 50, n = 24) { game.cine = true; game.state = 'play'; game.director.camFn = () => game.director.cam(new V3(...p), new V3(...l), f); this.step(n); game.pipe.fx.uBars.value = 0; this.step(1); },
    rel(p, l, f = 40, n = 24) { game.cine = true; game.director.camFn = () => game.director.cam(new V3(...p).add(game.player.pos), new V3(...l).add(game.player.pos), f); this.step(n); },
  };
}
