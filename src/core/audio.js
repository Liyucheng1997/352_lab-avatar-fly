// 全程序化声音：自适应配乐（铺底 / 拨弦 / 弦乐顿弓 / 鼓 / 旋律随战况叠加）与全部音效
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const cl = (v, a, b) => Math.min(b, Math.max(a, v));

// 和声进行（MIDI 音高），每小节一个和弦
const SONGS = {
  calm: { bpm: 84, ch: [[50, 57, 62, 66, 69], [47, 54, 62, 66, 73], [43, 55, 59, 62, 69], [45, 57, 61, 64, 71]], mel: [81, 0, 78, 0, 76, 74, 0, 0, 78, 0, 0, 73, 0, 71, 0, 0, 74, 0, 71, 0, 69, 0, 66, 0, 71, 0, 73, 0, 76, 0, 0, 0] },
  dark: { bpm: 84, ch: [[38, 50, 53, 57, 64], [34, 50, 53, 58, 65], [36, 48, 55, 58, 63], [33, 49, 52, 57, 61]], mel: [69, 0, 0, 0, 65, 0, 64, 0, 62, 0, 0, 0, 0, 0, 0, 0, 67, 0, 0, 0, 63, 0, 62, 0, 61, 0, 0, 0, 0, 0, 0, 0] },
  battle: { bpm: 142, ch: [[38, 50, 57, 62, 65], [38, 50, 58, 62, 67], [34, 46, 58, 62, 65], [36, 48, 55, 60, 64]], mel: [74, 0, 0, 77, 0, 0, 76, 0, 74, 0, 72, 0, 70, 0, 72, 0, 74, 0, 0, 70, 0, 0, 69, 0, 67, 0, 69, 0, 72, 0, 0, 0] },
  boss: { bpm: 156, ch: [[36, 48, 55, 60, 63], [32, 44, 56, 60, 63], [41, 53, 56, 60, 65], [35, 47, 55, 59, 62]], mel: [84, 0, 0, 0, 82, 0, 79, 0, 80, 0, 0, 0, 75, 0, 0, 0, 77, 0, 80, 0, 84, 0, 0, 0, 83, 0, 79, 0, 74, 0, 0, 0] },
  triumph: { bpm: 96, ch: [[41, 53, 60, 65, 69], [48, 55, 60, 64, 67], [38, 50, 57, 65, 69], [46, 53, 58, 62, 70]], mel: [77, 0, 0, 79, 81, 0, 84, 0, 79, 0, 0, 0, 76, 0, 79, 0, 81, 0, 0, 77, 74, 0, 77, 0, 82, 0, 81, 0, 77, 0, 0, 0] },
};

export class AudioEngine {
  constructor() { this.ready = false; this.vol = 0.8; this.heat = 0; this.last = {}; }
  init() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = this.g(this.vol);
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5; comp.release.value = 0.2;
    this.master.connect(comp).connect(c.destination);
    // 大空间混响
    const L = c.sampleRate * 3.6, ir = c.createBuffer(2, L, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lp = 0; for (let i = 0; i < L; i++) { const t = i / L; lp += (Math.random() * 2 - 1 - lp) * (0.75 - t * 0.6); d[i] = lp * Math.pow(1 - t, 2.6); } }
    this.verb = c.createConvolver(); this.verb.buffer = ir;
    const vg = this.g(0.9); this.verb.connect(vg).connect(this.master);
    this.sfx = this.g(0.85); this.sfx.connect(this.master); this.sfxV = this.g(0.22); this.sfx.connect(this.sfxV).connect(this.verb);
    this.music = this.g(0.55); this.duck = this.g(1); this.music.connect(this.duck).connect(this.master); const mv = this.g(0.42); this.duck.connect(mv).connect(this.verb);
    const mk = (f) => { const n = c.sampleRate * 2, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); f(d); return b; };
    this.white = mk((d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
    this.brown = mk((d) => { let l = 0; for (let i = 0; i < d.length; i++) { l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = l * 3.5; } });
    this.wind = this.loop(this.white, 'bandpass', 500, 0.5); this.rumble = this.loop(this.brown, 'lowpass', 160, 0.7);
    this.song = 'calm'; this.next = c.currentTime + 0.1; this.step = 0;
    this.timer = setInterval(() => this.schedule(), 60);
    this.ready = true;
  }
  g(v) { const g = this.ctx.createGain(); g.gain.value = v; return g; }
  loop(buf, type, f, q) { const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true; const fl = this.ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = this.g(0); s.connect(fl).connect(g).connect(this.master); s.start(); return { f: fl, g }; }
  setVolume(v) { this.vol = v; if (this.ready) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  play(name) { if (this.song === name) return; this.song = name; if (this.ready) { this.step = 0; this.next = Math.max(this.next, this.ctx.currentTime + 0.05); } }
  duckFor(t, k = 0.15) { if (!this.ready) return; const n = this.ctx.currentTime, d = this.duck.gain; d.cancelScheduledValues(n); d.setTargetAtTime(k, n, 0.08); d.setTargetAtTime(1, n + t, 0.8); }

  // —— 配乐 ——
  schedule() {
    const c = this.ctx;
    if (c.state !== 'running') return;
    if (this.next < c.currentTime - 0.3) this.next = c.currentTime + 0.05;
    while (this.next < c.currentTime + 0.22) {
      const S = SONGS[this.song], d = 60 / S.bpm / 4;
      this.tick(S, this.step, this.next, d);
      this.step++;
      this.next += d;
    }
  }
  tick(S, st, t, d) {
    const i = st % 16, bar = (st / 16) | 0, ch = S.ch[bar % S.ch.length], hot = this.song === 'battle' || this.song === 'boss', big = this.song === 'triumph' || this.song === 'boss';
    const barL = d * 16, h = hot ? 0.55 + 0.45 * this.heat : 1;
    if (i === 0) {
      ch.slice(1).forEach((m, k) => this.pad(mtof(m), t, barL * 1.15, (hot ? 0.028 : 0.05) * (big ? 1.25 : 1), k));
      this.pad(mtof(ch[0]), t, barL * 1.1, 0.1, 9);
      if (big || this.song === 'dark') [0, 2, 3].forEach((k) => this.choir(mtof(ch[k + 1] + 12), t, barL * 1.1, this.song === 'dark' ? 0.02 : 0.034));
    }
    if (!hot) { // 拨弦琶音
      const pat = [1, 3, 2, 4, 3, 2, 4, 3];
      if (i % 2 === 0) this.pluck(mtof(ch[pat[(i / 2 + bar) % 8]] + 12), t + Math.random() * 0.008, this.song === 'dark' ? 0.03 : 0.065);
    } else {
      this.stab(mtof(ch[[1, 1, 2, 1, 3, 1, 2, 1][i % 8]]), t, d * 0.8, (i % 4 === 0 ? 0.085 : 0.05) * h);
      if (i % 4 === 2 && this.heat > 0.4) this.stab(mtof(ch[4] + 12), t, d * 0.6, 0.03);
    }
    // 旋律：每 4 小节的后两小节进入
    const mp = S.mel[(st >> (hot || big ? 1 : 1)) % 32];
    const sing = hot ? bar % 8 >= 4 : bar % 4 !== 3 || big;
    if (st % 2 === 0 && mp && sing) this.lead(mtof(mp), t, d * (hot ? 5 : 6.5), hot ? 0.05 : 0.045, hot);
    if (hot) {
      if (i === 0 || i === 6 || i === 10 || (i === 14 && bar % 2)) this.taiko(t, i === 0 ? 0.75 : 0.45);
      if (i % 4 === 0 && this.heat > 0.3) this.taiko(t, 0.3, 82);
      if (i % 8 === 4) this.snap(t, 0.16 * h);
      if (i % 2 === 0) this.hat(t, 0.03 * h);
      if (bar % 4 === 3 && i >= 12) this.taiko(t, 0.35 + (i - 12) * 0.1, 64 + (i - 12) * 7);
    } else if (this.song === 'triumph' && (i === 0 || i === 8 || (bar % 2 && i >= 14))) this.taiko(t, 0.5);
    else if (this.song === 'dark' && i === 0 && bar % 2 === 0) this.taiko(t, 0.6, 44);
  }
  osc(type, f, t, dur, dest, det = 0) { const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det; o.connect(dest); o.start(t); o.stop(t + dur); return o; }
  env(t, a, p, r, dest = this.music) { const g = this.g(0); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(p, t + a); g.gain.setTargetAtTime(0.0001, t + a, r); g.connect(dest); return g; }
  filt(type, f, q, dest) { const n = this.ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.connect(dest); return n; }
  pad(f, t, L, v, k) { const g = this.g(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + L * 0.3); g.gain.linearRampToValueAtTime(0, t + L); g.connect(this.music); const lp = this.filt('lowpass', 420, 0.7, g); lp.frequency.setValueAtTime(380, t); lp.frequency.linearRampToValueAtTime(1100 + (k % 4) * 260, t + L * 0.5); lp.frequency.linearRampToValueAtTime(400, t + L); this.osc('sawtooth', f, t, L, lp, -7); this.osc('sawtooth', f, t, L, lp, 8); if (k === 9) this.osc('sine', f, t, L, g); }
  choir(f, t, L, v) { const g = this.g(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + L * 0.35); g.gain.linearRampToValueAtTime(0, t + L); g.connect(this.music); for (const [ff, q, a] of [[640, 7, 1], [1080, 9, 0.6], [2600, 10, 0.2]]) { const x = this.g(a * 3); x.connect(g); const b = this.filt('bandpass', ff, q, x); const o = this.osc('sawtooth', f, t, L, b, (Math.random() - 0.5) * 16); const l = this.ctx.createOscillator(), lg = this.g(5); l.frequency.value = 5.2; l.connect(lg).connect(o.detune); l.start(t); l.stop(t + L); } }
  pluck(f, t, v) { const g = this.env(t, 0.004, v, 0.28), lp = this.filt('lowpass', f * 5, 1, g); lp.frequency.setTargetAtTime(f * 1.3, t, 0.12); this.osc('triangle', f, t, 1.6, lp); this.osc('sawtooth', f * 1.002, t, 1.6, lp, 4); }
  stab(f, t, L, v) { const g = this.env(t, 0.008, v, L * 0.45), lp = this.filt('lowpass', 1700, 1.2, g); lp.frequency.setTargetAtTime(500, t, 0.08); for (const x of [-9, 0, 9]) this.osc('sawtooth', f, t, L * 3, lp, x); }
  lead(f, t, L, v, hot) { const g = this.g(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + (hot ? 0.05 : 0.16)); g.gain.setTargetAtTime(0, t + L * 0.6, L * 0.25); g.connect(this.music); const lp = this.filt('lowpass', hot ? 2600 : 1900, 0.8, g); const o = this.osc(hot ? 'sawtooth' : 'triangle', f, t, L * 2, lp), o2 = this.osc(hot ? 'square' : 'sine', hot ? f / 2 : f * 2, t, L * 2, this.wrap(0.3, lp)); const l = this.ctx.createOscillator(), lg = this.g(0); l.frequency.value = 5.4; lg.gain.linearRampToValueAtTime(13, t + L * 0.7); l.connect(lg); lg.connect(o.detune); lg.connect(o2.detune); l.start(t); l.stop(t + L * 2); }
  wrap(v, d) { const g = this.g(v); g.connect(d); return g; }
  taiko(t, v, f = 52) { const g = this.env(t, 0.003, v, 0.17), o = this.osc('sine', f * 2.2, t, 1.1, g); o.frequency.exponentialRampToValueAtTime(f, t + 0.08); this.noise(this.brown, 'lowpass', 700, 0.7, t, 0.002, v * 0.7, 0.05, this.music); }
  snap(t, v) { this.noise(this.white, 'bandpass', 1900, 0.8, t, 0.001, v, 0.07, this.music); }
  hat(t, v) { this.noise(this.white, 'highpass', 8000, 0.7, t, 0.001, v, 0.025, this.music); }
  noise(b, type, f, q, t, a, p, r, dest = this.sfx) { const s = this.ctx.createBufferSource(); s.buffer = b; const g = this.env(t, a, p, r, dest), fl = this.filt(type, f, q, g); s.connect(fl); s.start(t, Math.random()); s.stop(t + a + r * 7 + 0.05); return fl; }
  tone(type, f0, f1, t, a, p, r) { const g = this.env(t, a, p, r, this.sfx), o = this.osc(type, f0, t, a + r * 7, g); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + a + r * 2.5); return o; }

  // —— 音效 ——
  can(k, gap) { if (!this.ready) return 0; const t = this.ctx.currentTime; if (t - (this.last[k] || -9) < gap) return 0; this.last[k] = t; return t + 0.001; }
  update(speed, skim, boost, heat) { this.heat += (heat - this.heat) * 0.02; if (!this.ready) return; const t = this.ctx.currentTime; this.wind.g.gain.setTargetAtTime(0.015 + speed * 0.13 + skim * 0.12 + (boost ? 0.07 : 0), t, 0.15); this.wind.f.frequency.setTargetAtTime(280 + speed * 1100 + skim * 700, t, 0.2); this.rumble.g.gain.setTargetAtTime(boost ? 0.3 : 0, t, 0.15); }
  bolt() { const t = this.can('b', 0.05); if (!t) return; const f = 980 + Math.random() * 120; this.tone('triangle', f, f * 0.42, t, 0.002, 0.075, 0.04); this.noise(this.white, 'bandpass', 3400, 1.4, t, 0.001, 0.045, 0.025); }
  lock(n) { const t = this.can('l', 0.02); if (!t) return; const f = mtof(74 + [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26][(n - 1) % 12]); this.tone('sine', f, f, t, 0.003, 0.1, 0.07); this.tone('sine', f * 2, f * 2, t, 0.002, 0.03, 0.03); }
  salvo(n) { const t = this.can('s', 0.1); if (!t) return; const f = this.noise(this.white, 'bandpass', 700, 1.1, t, 0.03, 0.34, 0.14); f.frequency.exponentialRampToValueAtTime(3600, t + 0.35); this.tone('sawtooth', 160, 620, t, 0.02, 0.06, 0.12); }
  pop() { const t = this.can('p', 0.03); if (!t) return; this.tone('sine', 230, 60, t, 0.002, 0.26, 0.07); this.noise(this.white, 'bandpass', 1500, 0.8, t, 0.001, 0.13, 0.05); }
  explode(size, d) { const t = this.can('e', 0.035); if (!t) return; const k = cl(1.15 - d / 900, 0.12, 1), b = cl(size / 24, 0.15, 1), r = 0.14 + b * 0.55; this.tone('sine', 150 - b * 60, 30, t, 0.003, (0.3 + b * 0.5) * k, r * 0.7); const f = this.noise(this.white, 'lowpass', 2400, 0.7, t, 0.002, (0.18 + b * 0.35) * k, r * 0.6); f.frequency.exponentialRampToValueAtTime(140, t + r * 2); this.tone('triangle', 1700 + Math.random() * 900, 700, t + 0.02, 0.002, 0.04 * k, 0.1); if (b > 0.7) this.duckFor(0.35, 0.4); }
  dodge() { const t = this.can('d', 0.1); if (!t) return; const f = this.noise(this.white, 'bandpass', 500, 1.3, t, 0.08, 0.4, 0.1); f.frequency.exponentialRampToValueAtTime(2700, t + 0.2); }
  dash() { const t = this.can('ds', 0.1); if (!t) return; const f = this.noise(this.white, 'bandpass', 2400, 2, t, 0.02, 0.3, 0.2); f.frequency.exponentialRampToValueAtTime(260, t + 0.6); }
  graze() { const t = this.can('g', 0.2); if (!t) return; [86, 93, 98].forEach((m, i) => this.tone('sine', mtof(m), mtof(m), t + i * 0.04, 0.004, 0.08, 0.3)); this.duckFor(0.4, 0.35); }
  mote() { const t = this.can('m', 0.045); if (!t) return; const f = mtof([86, 88, 91, 93, 98][(Math.random() * 5) | 0]); this.tone('sine', f, f, t, 0.003, 0.028, 0.09); }
  hurt() { const t = this.can('h', 0.12); if (!t) return; this.tone('sawtooth', 190, 55, t, 0.003, 0.24, 0.12); this.noise(this.brown, 'lowpass', 900, 0.7, t, 0.002, 0.7, 0.12); }
  enemyShot(d) { const t = this.can('es', 0.07); if (!t) return; this.tone('square', 330, 120, t, 0.004, 0.05 * cl(1 - d / 600, 0.1, 1), 0.09); }
  charge() { const t = this.can('c', 0.2); if (!t) return; this.tone('sawtooth', 110, 1100, t, 0.9, 0.05, 0.06); }
  beam() { const t = this.can('bm', 1); if (!t) return; this.tone('sawtooth', 60, 520, t, 1.25, 0.1, 0.05); [55, 82.5, 110.5, 221].forEach((f) => { const g = this.g(0); g.gain.setValueAtTime(0, t + 1.3); g.gain.linearRampToValueAtTime(0.11, t + 1.4); g.gain.setValueAtTime(0.11, t + 4.1); g.gain.linearRampToValueAtTime(0, t + 4.4); g.connect(this.sfx); this.osc('sawtooth', f, t + 1.3, 3.2, this.filt('lowpass', 1400, 1, g)); }); }
  roar() { const t = this.can('r', 1.2); if (!t) return; for (const [f, d] of [[92, 0], [61, 14], [139, -20], [46, 5]]) { const g = this.g(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.2, t + 0.25); g.gain.setTargetAtTime(0, t + 1.3, 0.55); g.connect(this.sfx); const b = this.filt('bandpass', 320, 1.4, g); b.frequency.linearRampToValueAtTime(900, t + 0.6); b.frequency.linearRampToValueAtTime(210, t + 2.6); const o = this.osc('sawtooth', f, t, 4, b, d); o.frequency.linearRampToValueAtTime(f * 1.5, t + 0.5); o.frequency.exponentialRampToValueAtTime(f * 0.55, t + 3); const l = this.ctx.createOscillator(), lg = this.g(70); l.frequency.value = 27 + Math.random() * 9; l.connect(lg).connect(o.detune); l.start(t); l.stop(t + 4); } this.noise(this.brown, 'bandpass', 260, 0.8, t, 0.3, 0.9, 0.8); }
  gate(n) { const t = this.can('gt', 0.1); if (!t) return; [74, 78, 81, 86].forEach((m, i) => this.tone('sine', mtof(m + (n % 3) * 2), mtof(m + (n % 3) * 2), t + i * 0.05, 0.005, 0.1, 0.35)); }
  /** 净化：上行和弦 + 低频浪涌 */
  purify() { if (!this.ready) return; const t = this.ctx.currentTime; this.duckFor(3.5, 0.1); this.tone('sine', 70, 28, t, 0.01, 0.9, 1.2); [50, 57, 62, 66, 69, 74, 78, 81, 86].forEach((m, i) => { this.tone('triangle', mtof(m), mtof(m), t + 0.1 + i * 0.09, 0.02, 0.1, 0.9); this.choirS(mtof(m), t + 0.3 + i * 0.05, 4, 0.02); }); const f = this.noise(this.white, 'bandpass', 200, 0.6, t, 0.5, 0.5, 1.1); f.frequency.exponentialRampToValueAtTime(5200, t + 3); }
  choirS(f, t, L, v) { const m = this.music; this.music = this.sfx; this.choir(f, t, L, v); this.music = m; }
  nova() { if (!this.ready) return; const t = this.ctx.currentTime; this.duckFor(1.6, 0.08); this.tone('sine', 95, 24, t, 0.005, 1, 0.8); const f = this.noise(this.white, 'lowpass', 7000, 0.6, t, 0.005, 0.7, 0.7); f.frequency.exponentialRampToValueAtTime(90, t + 2.6); [62, 69, 74, 81].forEach((m) => this.tone('sawtooth', mtof(m), mtof(m - 12), t, 0.01, 0.06, 0.7)); }
  /** 终局：先静默，再炸开 */
  supernova(delay = 1.6) { if (!this.ready) return; const t = this.ctx.currentTime; this.duckFor(delay + 7, 0.0); const r = this.noise(this.white, 'bandpass', 5000, 3, t, delay * 0.95, 0.35, 0.03); r.frequency.exponentialRampToValueAtTime(300, t + delay); const u = t + delay; for (let i = 0; i < 3; i++) this.tone('sine', 80 - i * 18, 20, u + i * 0.05, 0.004, 1, 2.2); const f = this.noise(this.brown, 'lowpass', 3000, 0.5, u, 0.004, 1.4, 2.4); f.frequency.exponentialRampToValueAtTime(60, u + 7); [41, 53, 60, 65, 69, 72, 77, 81, 84].forEach((m, i) => this.choirS(mtof(m), u + 1 + i * 0.1, 8, 0.035)); }
  eclipse() { if (!this.ready) return; const t = this.ctx.currentTime; this.duckFor(6, 0.05); [31, 38, 43, 44].forEach((m, i) => { const o = this.tone('sawtooth', mtof(m), mtof(m - 5), t + i * 0.4, 2.4, 0.14, 1.6); o.detune.value = i * 9; }); this.tone('sine', 52, 24, t + 4.4, 0.02, 1, 1.4); }
  ui(k) { const t = this.can('u', 0.03); if (!t) return; const f = mtof(k ? 81 : 74); this.tone('sine', f, f, t, 0.003, k ? 0.1 : 0.04, 0.08); }
}
