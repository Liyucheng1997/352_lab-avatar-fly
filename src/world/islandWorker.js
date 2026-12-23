// 在 Worker 里雕刻一座浮空岛：距离场 → 网格 / LOD / 遮蔽 / 植被散布点 / 瀑布 / 碰撞网格
import { makeNoise, mulberry32, smoothstep, clamp } from '../core/math.js';
import { smin, smax, cone, surfaceNets, gridSampler, shadeVerts } from '../core/sdf.js';

function buildField(P) {
  const n = makeNoise(P.seed);
  const rnd = mulberry32(P.seed * 7 + 3);
  const { R, H } = P;
  const lobes = [[0, 0, R * 0.74, H]];
  for (let i = 0; i < P.lobes; i++) {
    const a = (i / P.lobes) * Math.PI * 2 + rnd() * 0.9;
    const d = R * (0.3 + rnd() * 0.32);
    lobes.push([Math.cos(a) * d, Math.sin(a) * d, R * (0.26 + rnd() * 0.24), H * (0.3 + rnd() * 0.5)]);
  }
  const spires = [];
  for (let i = 0; i < (P.spires || 0); i++) {
    const a = rnd() * 6.283, d = R * (0.3 + rnd() * 0.5);
    spires.push([Math.cos(a) * d, Math.sin(a) * d, 9 + rnd() * 9, 45 + rnd() * 70, (rnd() - 0.5) * 24, (rnd() - 0.5) * 24]);
  }
  return (x, y, z) => {
    const lx = n(x * 0.011, y * 0.011, z * 0.011), lz = n(x * 0.011 + 40, y * 0.011, z * 0.011);
    const wx = x + 16 * lx, wz = z + 16 * lz;
    let d = 1e9;
    for (const L of lobes) {
      const t = clamp((y + L[3]) / L[3], 0, 1);
      const r = L[2] * (0.84 * Math.pow(t, 0.62) + 0.16 * smoothstep(0.62, 0.95, t));
      const ddx = wx - L[0], ddz = wz - L[1];
      let q = Math.sqrt(ddx * ddx + ddz * ddz) - r;
      if (y < -L[3]) q = Math.sqrt(ddx * ddx + ddz * ddz + (y + L[3]) ** 2);
      d = smin(d, q * 0.8, 16);
    }
    const rad = Math.sqrt(wx * wx + wz * wz) / R;
    let top = 0;
    if (y > -60) {
      top = 20 * n.fbm(x * 0.011, 3.7, z * 0.011, 3) - 4 * smoothstep(0.55, 0.95, rad);
      if (P.peak) {
        const px = x - R * 0.12, pz = z + R * 0.1;
        const m = Math.exp(-((px * px + pz * pz) / (R * R * 0.13)));
        top += P.peak * m * (0.5 + 1.0 * n.ridge(x * 0.013, 1.3, z * 0.013, 4));
      }
      if (P.flat) top *= smoothstep(0.12, 0.5, rad) * 0.8 + 0.2;
    }
    // 只在表面附近叠加细节，远处直接返回，省掉绝大部分噪声计算
    const rough = Math.max(d, y - top);
    let out;
    if (Math.abs(rough) < 26) {
      const s = y / 11 + 1.6 * n(x * 0.02, y * 0.01, z * 0.02);
      const saw = s - Math.floor(s);
      const ledge = (saw < 0.82 ? saw / 0.82 : (1 - saw) / 0.18) - 0.5;
      const cliff = smoothstep(8, -8, y - top);
      d += -ledge * 4.2 * cliff;
      d -= (n.ridge(x * 0.024, y * 0.007, z * 0.024, 3) - 0.42) * 15;
      d += n.fbm(x * 0.055, y * 0.05, z * 0.055, 3) * 6.5;
      out = smax(d, y - top, 5);
    } else out = smax(d, y - top, 5);
    for (const S of spires) {
      const q = cone(x, y, z, S[0], -10, S[1], S[0] + S[4], S[3], S[1] + S[5], S[2], 1.2);
      if (q < 20) out = smin(out, q + n.fbm(x * 0.06, y * 0.03, z * 0.06, 3) * 7, 9);
    }
    if (P.arch) {
      for (const A of P.arch) {
        const c = Math.cos(A.yaw), s = Math.sin(A.yaw);
        const u = (x - A.x) * c + (z - A.z) * s, w = -(x - A.x) * s + (z - A.z) * c;
        const v = (y - A.y) * 0.86;
        const q = Math.sqrt((Math.sqrt(u * u + v * v) - A.R) ** 2 + w * w) - A.r * (1 + 0.35 * n(x * 0.03, y * 0.03, z * 0.03));
        if (q < 24) out = smin(out, q + n.fbm(x * 0.05, y * 0.05, z * 0.05, 3) * 6, 12);
      }
    }
    if (P.tunnel) {
      const T = P.tunnel;
      const q = cone(x, y, z, ...T.a, ...T.b, T.r, T.r) + n(x * 0.04, y * 0.04, z * 0.04) * 5;
      out = smax(out, -q, 7);
    }
    return out;
  };
}

function build(P) {
  const field = buildField(P);
  const h = P.cell;
  const X = P.R * 1.32, top = P.top, bot = -P.H - 14;
  const nx = Math.ceil((X * 2) / h), nz = nx, ny = Math.ceil((top - bot) / h);
  const ox = -X, oy = bot, oz = -X;
  const f = new Float32Array(nx * ny * nz);
  let i = 0;
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++, i++) f[i] = field(ox + x * h, oy + y * h, oz + z * h);

  const sample = gridSampler(f, nx, ny, nz, ox, oy, oz, h);
  const hi = surfaceNets(f, nx, ny, nz, ox, oy, oz, h);
  const steps = [3, 7, 15, 30, 48];
  Object.assign(hi, shadeVerts(hi.position, sample, h * 0.9, steps));

  // 低模：隔点采样
  const k = 3, mx = Math.floor(nx / k), my = Math.floor(ny / k), mz = Math.floor(nz / k);
  const g = new Float32Array(mx * my * mz);
  i = 0;
  for (let z = 0; z < mz; z++)
    for (let y = 0; y < my; y++)
      for (let x = 0; x < mx; x++, i++) g[i] = f[x * k + y * k * nx + z * k * nx * ny];
  const lo = surfaceNets(g, mx, my, mz, ox, oy, oz, h * k);
  Object.assign(lo, shadeVerts(lo.position, sample, h * 1.6, steps));

  // —— 植被散布 ——
  const rnd = mulberry32(P.seed + 99);
  const n = makeNoise(P.seed + 5);
  const tri = hi.index.length / 3;
  const pick = (want, tries, minDist, test) => {
    const out = [];
    const cells = new Map();
    for (let a = 0; a < tries && out.length / 8 < want; a++) {
      const t = ((rnd() * tri) | 0) * 3;
      let u = rnd(), v = rnd();
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const A = hi.index[t] * 3, B = hi.index[t + 1] * 3, C = hi.index[t + 2] * 3;
      const p = [0, 0, 0], q = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        p[c] = hi.position[A + c] * (1 - u - v) + hi.position[B + c] * u + hi.position[C + c] * v;
        q[c] = hi.normal[A + c] * (1 - u - v) + hi.normal[B + c] * u + hi.normal[C + c] * v;
      }
      if (!test(p, q, hi.ao[A / 3])) continue;
      if (minDist) {
        const cx = Math.floor(p[0] / minDist), cz = Math.floor(p[2] / minDist);
        let bad = false;
        for (let dx = -1; dx <= 1 && !bad; dx++)
          for (let dz = -1; dz <= 1 && !bad; dz++) {
            const o = cells.get((cx + dx) * 4096 + cz + dz);
            if (o && (o[0] - p[0]) ** 2 + (o[2] - p[2]) ** 2 + (o[1] - p[1]) ** 2 < minDist * minDist) bad = true;
          }
        if (bad) continue;
        cells.set(cx * 4096 + cz, p);
      }
      out.push(p[0], p[1], p[2], q[0], q[1], q[2], rnd(), rnd());
    }
    return new Float32Array(out);
  };
  const grove = (p) => n.fbm(p[0] * 0.018, 0.5, p[2] * 0.018, 3);
  const clear = P.flat ? (p) => p[0] * p[0] + p[2] * p[2] > 27 * 27 : () => true;
  const scatter = {
    trees: pick(P.trees, P.trees * 90, P.gap || 7.5, (p, q) => q[1] > 0.8 && p[1] > -34 && clear(p) && grove(p) + rnd() * 0.3 > 0.05),
    pines: pick(P.trees * 0.55, P.trees * 80, (P.gap || 7.5) * 0.72, (p, q) => q[1] > 0.6 && p[1] > -46 && clear(p) && grove(p) - rnd() * 0.3 < 0.0),
    shrubs: pick(P.trees * 4, P.trees * 160, (P.gap || 7.5) * 0.27, (p, q) => q[1] > 0.55 && p[1] > -60 && clear(p) && rnd() < 0.8),
    grass: pick(P.trees * 34, P.trees * 420, 0, (p, q) => q[1] > 0.72 && p[1] > -46),
    vines: pick(P.trees * 0.9, P.trees * 160, 5, (p, q) => q[1] < -0.12 && p[1] > -P.H * 0.55),
    crystals: pick(26, 9000, 16, (p, q) => q[1] < 0.35 && q[1] > -0.8 && p[1] < 0),
  };
  // —— 瀑布：从岛顶向外走，找到悬崖边缘 ——
  const falls = [];
  for (let a = 0, tries = 0; falls.length < P.falls && tries < 40; tries++) {
    a = rnd() * Math.PI * 2;
    if (falls.some((w) => Math.cos(w.a - a) > 0.3)) continue;
    const dx = Math.cos(a), dz = Math.sin(a);
    let prev = null;
    for (let r = P.R * 0.35; r < P.R * 1.25; r += h) {
      let y = top - 2;
      while (y > -80 && sample(dx * r, y, dz * r) > 0) y -= 1.5;
      if (prev !== null && prev - y > 26 && prev < 30) {
        falls.push({ a, x: dx * (r - h * 0.4), y: prev - 0.5, z: dz * (r - h * 0.4), dx, dz, w: 7 + rnd() * 8, len: P.H * (0.8 + rnd() * 0.5) });
        break;
      }
      if (y <= -80) break;
      prev = y;
    }
  }
  // 顶部参考高度（岛心）
  let cy = top - 2;
  while (cy > -60 && sample(0, cy, 0) > 0) cy -= 1;

  return { hi, lo, scatter, falls, centerY: cy, grid: { f: g, nx: mx, ny: my, nz: mz, ox, oy, oz, h: h * k } };
}

self.onmessage = (e) => {
  const r = build(e.data.params);
  const tr = [];
  for (const m of [r.hi, r.lo]) tr.push(m.position.buffer, m.normal.buffer, m.ao.buffer, m.index.buffer);
  tr.push(r.grid.f.buffer);
  self.postMessage({ id: e.data.id, ...r }, tr);
};
