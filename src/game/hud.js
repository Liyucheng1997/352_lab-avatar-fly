import * as THREE from 'three';
import { clamp, clamp01 } from '../core/math.js';

const $ = (s) => document.querySelector(s);
const set = (el, k, v) => { if (el['_' + k] !== v) { el['_' + k] = v; return true; } return false; };

export class HUD {
  constructor(game) {
    this.g = game; this.c = $('#ov'); this.x = this.c.getContext('2d'); this.v = new THREE.Vector3(); this.nums = []; this.hitK = 0; this.killK = 0;
    this.e = { hud: $('#hud'), objS: $('#obj small'), objB: $('#obj b'), pips: $('#pips'), score: $('#score b'), combo: $('#score span'), boss: $('#boss'), bi: $('#boss i'), bu: $('#boss u'), hp: $('.hp'), hpi: $('.hp i'), en: $('.en i'), nova: $('#nova'), arc: $('#novaArc'), spd: $('#spd b'), tip: $('#tip'), toast: $('#toast'), cap: $('#cap'), card: $('#card'), skip: $('#skip'), unlock: $('#unlock') };
  }
  resize(w, h, d) { this.w = w; this.h = h; this.d = Math.min(d, 2); this.c.width = w * this.d; this.c.height = h * this.d; }
  show(b) { this.e.hud.classList.toggle('off', !b); }
  text(el, s) { if (set(el, 't', s)) el.textContent = s; }
  objective(small, big, pips) { this.text(this.e.objS, small || ''); this.text(this.e.objB, big || ''); const k = JSON.stringify(pips || []); if (set(this.e.pips, 'p', k)) { this.e.pips.replaceChildren(...(pips || []).map(([c, on]) => { const i = document.createElement('i'); i.style.color = c; if (on) i.className = 'on'; return i; })); } }
  tip(html) { const t = this.e.tip; if (html) t.innerHTML = html; t.classList.toggle('on', !!html); }
  toast(s) { const t = this.e.toast; t.textContent = s; t.classList.remove('on'); void t.offsetWidth; t.classList.add('on'); }
  caption(s) { if (s) this.e.cap.firstElementChild.textContent = s; this.e.cap.classList.toggle('on', !!s); }
  card(h, p) { if (h) { this.e.card.children[0].textContent = h; this.e.card.children[1].textContent = p || ''; } this.e.card.classList.toggle('on', !!h); }
  boss(f) { this.e.boss.classList.toggle('off', f === null); if (f !== null) { this.e.bi.style.transform = `scaleX(${f})`; this.e.bu.style.transform = `scaleX(${f})`; } }
  num(pos, s, big) { if (this.nums.length < 26) this.nums.push({ p: pos.clone(), s, t: 0, big, ox: (Math.random() - 0.5) * 34 }); }

  update(dt) {
    const { g, e, x, v } = this, P = g.player, C = g.camera;
    this.text(e.score, g.score.toLocaleString('en-US'));
    this.text(e.combo, g.combo > 1 ? `${g.combo} 连击` : '');
    e.hpi.style.transform = `scaleX(${clamp01(P.hp / 100)})`; e.hp.classList.toggle('low', P.hp < 30);
    e.en.style.transform = `scaleX(${clamp01(P.energy / 100)})`;
    e.arc.style.strokeDasharray = `${clamp01(P.nova / 100) * 100} 100`; e.nova.classList.toggle('rdy', P.nova >= 100);
    this.text(e.spd, String(Math.round(P.speed * 3.6)));
    x.setTransform(this.d, 0, 0, this.d, 0, 0); x.clearRect(0, 0, this.w, this.h);
    if (g.cine || !g.playing) return;
    const W = this.w, H = this.h, cx = W / 2, cy = H / 2;
    const proj = (p) => { v.copy(p).project(C); return [(v.x * 0.5 + 0.5) * W, (0.5 - v.y * 0.5) * H, v.z < 1]; };
    x.lineCap = 'round';
    // 飞行朝向指示
    v.copy(P.pos).addScaledVector(P.dir, 260); const [fx, fy, ff] = proj(v.clone());
    if (ff) { x.strokeStyle = 'rgba(255,240,215,.55)'; x.lineWidth = 1.5; x.beginPath(); x.arc(fx, fy, 5, 0, 7); x.stroke(); x.setLineDash([2, 6]); x.beginPath(); x.moveTo(fx, fy); x.lineTo(cx, cy); x.stroke(); x.setLineDash([]); }
    // 准星
    const lockOn = g.weapons.wasLock, col = lockOn ? '#ffcf5e' : '#fff4e0', rr = lockOn ? Math.min(W, H) * 0.29 : 17;
    this.rr = (this.rr || 17) + (rr - (this.rr || 17)) * Math.min(1, dt * 14);
    x.shadowColor = 'rgba(20,5,30,.8)'; x.shadowBlur = 4;
    x.strokeStyle = col; x.lineWidth = lockOn ? 1.4 : 2; const rot = lockOn ? g.time * 0.5 : 0;
    for (let i = 0; i < 4; i++) { const a = rot + i * 1.5708 + 0.42; x.beginPath(); x.arc(cx, cy, this.rr + this.hitK * 3, a, a + 0.73); x.stroke(); }
    x.fillStyle = col; x.beginPath(); x.arc(cx, cy, 2, 0, 7); x.fill();
    this.hitK *= Math.exp(-dt * 12); this.killK *= Math.exp(-dt * 6);
    if (this.hitK > 0.06 || this.killK > 0.06) { const k = Math.max(this.hitK, this.killK), s = 9 + this.killK * 9; x.strokeStyle = this.killK > 0.1 ? `rgba(255,90,60,${k})` : `rgba(255,255,255,${k})`; x.lineWidth = 2.4; for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { x.beginPath(); x.moveTo(cx + a * s, cy + b * s); x.lineTo(cx + a * (s + 8), cy + b * (s + 8)); x.stroke(); } }
    // 敌人标记
    const T = g.targets(), counts = new Map(); g.weapons.locks.forEach((l) => counts.set(l, (counts.get(l) || 0) + 1));
    for (const o of T) {
      if (!o.alive || !o.lockable) continue;
      const [sx, sy, f] = proj(o.pos), d = o.pos.distanceTo(C.position);
      if (!f || d > 1500) continue;
      const s = clamp((o.r / d) * H * 0.95, 9, 90), n = counts.get(o);
      if (n) { const k = clamp01((g.time - o.lockT) * 7), q = s * (2 - k) + 7; x.strokeStyle = '#ffcf5e'; x.lineWidth = 2.4; x.save(); x.translate(sx, sy); x.rotate(0.785 + (1 - k) * 1.4); x.strokeRect(-q * 0.7, -q * 0.7, q * 1.4, q * 1.4); x.restore(); if (n > 1) { x.fillStyle = '#ffcf5e'; x.font = "15px 'Marcellus',serif"; x.fillText('×' + n, sx + q + 3, sy + 5); } }
      else if (o.kind !== 'shardling' || d < 420) { x.strokeStyle = 'rgba(255,96,84,.85)'; x.lineWidth = 1.6; const y = sy - s - 8; x.beginPath(); x.moveTo(sx - 5, y - 5); x.lineTo(sx, y); x.lineTo(sx + 5, y - 5); x.stroke(); }
      if (o.maxHp > 60 && o.hp < o.maxHp) { const w = clamp(s * 1.6, 34, 130); x.shadowBlur = 0; x.fillStyle = 'rgba(12,6,26,.6)'; x.fillRect(sx - w / 2, sy + s + 9, w, 4); x.fillStyle = '#ff6a4c'; x.fillRect(sx - w / 2, sy + s + 9, w * clamp01(o.hp / o.maxHp), 4); x.shadowBlur = 4; }
    }
    // 目标点
    for (const m of g.director.markers()) {
      let [sx, sy, f] = proj(m.pos); const d = m.pos.distanceTo(P.pos), pad = 64, padB = 150;
      const out = !f || sx < pad || sx > W - pad || sy < pad || sy > H - padB;
      x.fillStyle = x.strokeStyle = m.color; x.lineWidth = 2;
      if (out) { let a = Math.atan2(sy - cy, sx - cx); if (!f) a += Math.PI; const k = Math.min((W / 2 - pad) / Math.abs(Math.cos(a) || 1e-4), (H / 2 - (Math.sin(a) > 0 ? padB : pad)) / Math.abs(Math.sin(a) || 1e-4)); sx = cx + Math.cos(a) * k; sy = cy + Math.sin(a) * k; x.save(); x.translate(sx, sy); x.rotate(a); x.beginPath(); x.moveTo(13, 0); x.lineTo(-7, -9); x.lineTo(-3, 0); x.lineTo(-7, 9); x.fill(); x.restore(); }
      else { x.save(); x.translate(sx, sy); x.rotate(0.785); x.strokeRect(-7, -7, 14, 14); x.fillRect(-2.5, -2.5, 5, 5); x.restore(); }
      x.font = "600 14px 'Noto Serif SC',serif"; x.textAlign = 'center'; x.fillText(`${m.name ? m.name + '  ' : ''}${Math.round(d)} m`, sx, sy + 30); x.textAlign = 'left';
    }
    // 伤害数字
    this.nums = this.nums.filter((n) => { n.t += dt; const [sx, sy, f] = proj(n.p); if (f) { x.globalAlpha = clamp01(2.2 - n.t * 2.6); x.fillStyle = n.big ? '#ffd166' : '#fff4e0'; x.font = `${n.big ? 25 : 16}px 'Marcellus',serif`; x.fillText(n.s, sx + n.ox, sy - 14 - n.t * 46); x.globalAlpha = 1; } return n.t < 0.85; });
    // 受击方向与屏外威胁
    x.shadowBlur = 0;
    for (const o of g.weapons.orbs) { const d = o.p.distanceTo(P.pos); if (d > 90) continue; const [sx, sy, f] = proj(o.p); if (f && sx > 0 && sx < W && sy > 0 && sy < H) continue; let a = Math.atan2(sy - cy, sx - cx); if (!f) a += Math.PI; const R = Math.min(W, H) * 0.36; x.strokeStyle = `rgba(255,70,90,${1 - d / 90})`; x.lineWidth = 4; x.beginPath(); x.arc(cx, cy, R, a - 0.09, a + 0.09); x.stroke(); }
  }
}
