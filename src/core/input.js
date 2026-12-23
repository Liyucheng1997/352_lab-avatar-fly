import { clamp } from './math.js';

/** 键鼠 + 手柄。鼠标控制瞄准方向；未锁定指针时可用方向键 */
export class Input {
  constructor(canvas) {
    this.canvas = canvas; this.keys = new Set(); this.pressed = new Set(); this.dx = 0; this.dy = 0; this.L = false; this.R = false; this.locked = false; this.sens = 1; this.invert = false; this.onLock = null; this.onKey = null;
    addEventListener('keydown', (e) => { if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); if (!e.repeat) { this.pressed.add(e.code); this.onKey?.(e.code); } this.keys.add(e.code); });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.L = this.R = false; });
    document.addEventListener('mousemove', (e) => { if (this.locked) { this.dx += clamp(e.movementX, -160, 160); this.dy += clamp(e.movementY, -160, 160); } });
    canvas.addEventListener('mousedown', (e) => { if (!this.locked) { this.onClick?.(); return; } if (e.button === 0) this.L = true; if (e.button === 2) this.R = true; });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.L = false; if (e.button === 2) this.R = false; });
    addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; if (!this.locked) this.L = this.R = false; this.onLock?.(this.locked); });
    this.pp = {};
  }
  lock() { try { this.canvas.requestPointerLock()?.catch?.(() => {}); } catch { /* 不支持指针锁定时仍可用键盘 */ } }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  down(...c) { return c.some((k) => this.keys.has(k)); }
  hit(...c) { return c.some((k) => this.pressed.has(k)); }
  read(dt) {
    const k = 0.00165 * this.sens, inv = this.invert ? -1 : 1;
    const o = { dx: this.dx * k, dy: this.dy * k * inv, move: { x: 0, y: 0 }, fire: this.L || this.down('KeyJ'), lock: this.R || this.down('KeyK'), boost: this.down('ShiftLeft', 'ShiftRight'), dodge: this.hit('Space'), nova: this.hit('KeyQ', 'KeyF') };
    this.dx = this.dy = 0;
    const a = 1.7 * dt * this.sens;
    if (this.down('ArrowLeft')) o.dx -= a; if (this.down('ArrowRight')) o.dx += a; if (this.down('ArrowUp')) o.dy -= a * 0.8 * inv; if (this.down('ArrowDown')) o.dy += a * 0.8 * inv;
    if (this.down('KeyA')) o.move.x -= 1; if (this.down('KeyD')) o.move.x += 1; if (this.down('KeyW')) o.move.y += 1; if (this.down('KeyS')) o.move.y -= 1;
    const gp = [...(navigator.getGamepads?.() || [])].find(Boolean);
    if (gp) {
      const z = (v) => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86), b = (i) => gp.buttons[i]?.value > 0.3, edge = (i) => { const n = b(i), r = n && !this.pp[i]; this.pp[i] = n; return r; };
      const rx = z(gp.axes[2] || 0), ry = z(gp.axes[3] || 0);
      o.dx += rx * Math.abs(rx) * 2.4 * dt * this.sens; o.dy += ry * Math.abs(ry) * 1.9 * dt * inv * this.sens;
      o.move.x = clamp(o.move.x + z(gp.axes[0] || 0), -1, 1); o.move.y = clamp(o.move.y - z(gp.axes[1] || 0), -1, 1);
      o.fire ||= b(7); o.lock ||= b(6); o.boost ||= b(0) || b(10); o.dodge ||= edge(1) || edge(5); o.nova ||= edge(3);
      if (edge(9)) this.onKey?.('Escape');
    }
    this.pressed.clear();
    return o;
  }
}
