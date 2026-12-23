// 用距离场雕刻坐骑「曦鳐」的躯干与头部，以及骑手「御风者」
import { makeNoise, clamp } from '../core/math.js';
import { smin, smax, cone, ellipsoid, surfaceNets, gridSampler, shadeVerts } from '../core/sdf.js';

const n = makeNoise(77);
const chain = (x, y, z, pts, k) => {
  let d = 1e9;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const q = cone(x, y, z, a[0], a[1], a[2], b[0], b[1], b[2], a[3], b[3]);
    d = k ? smin(d, q, k) : Math.min(d, q);
  }
  return d;
};

function mount(x, y, z) {
  const ax = Math.abs(x);
  const yy = y / (0.78 + 0.1 * clamp((z - 2) / 3, 0, 1));
  let d = chain(x, yy, z, [[0, 0.3, -3.9, 0.36], [0, 0.22, -2.9, 0.5], [0, 0.05, -1.7, 0.82], [0, 0, -0.3, 1.0], [0, 0, 1.2, 0.84], [0, 0.03, 2.7, 0.52], [0, 0.05, 4.6, 0.29], [0, 0, 7.0, 0.15], [0, -0.1, 9.2, 0.05]], 0.5);
  d = smin(d, ellipsoid(ax, y, z, 0.86, 0.14, -0.55, 0.78, 0.36, 1.35), 0.45); // 肩胛
  d = smin(d, ellipsoid(ax, y, z, 0.62, 0.1, 0.95, 0.6, 0.3, 1.1), 0.4);
  d = smin(d, ellipsoid(x, y, z, 0, -0.5, -1.1, 0.5, 0.42, 1.4), 0.4); // 龙骨突
  d = smin(d, ellipsoid(ax, y, z, 0.2, 0.52, -0.3, 0.16, 0.24, 2.0), 0.25); // 背肌
  // 鳃裂
  for (let i = 0; i < 4; i++) d = smax(d, -ellipsoid(ax, y, z, 0.66 + i * 0.05, -0.12, -2.35 + i * 0.27, 0.22, 0.3, 0.035), 0.06);
  // 头：楔形、眉弓压眼、闭合的长吻
  let h = ellipsoid(x, y, z, 0, 0.32, -4.1, 0.5, 0.4, 0.95);
  h = smin(h, cone(x, y / 0.82, z, 0, 0.3, -4.7, 0, 0.12, -6.0, 0.33, 0.1), 0.3);
  h = smin(h, cone(ax, y, z, 0.17, 0.47, -5.35, 0.45, 0.66, -3.8, 0.045, 0.15), 0.1); // 眉弓
  h = smin(h, cone(ax, y, z, 0.2, 0.12, -5.3, 0.46, 0.08, -3.7, 0.07, 0.2), 0.14); // 颧线
  h = smin(h, cone(x, y, z, 0, 0.42, -5.75, 0, 0.72, -4.2, 0.03, 0.09), 0.12); // 鼻梁脊
  h = smax(h, -ellipsoid(ax, y, z, 0.12, 0.23, -5.8, 0.04, 0.03, 0.09), 0.04); // 鼻孔
  let jaw = cone(x, y / 0.75, z, 0, -0.08, -4.0, 0, -0.03, -5.72, 0.31, 0.08);
  h = Math.min(h, jaw) < 0.06 ? smin(h, jaw, 0.03) : Math.min(h, jaw);
  h = smax(h, -ellipsoid(ax, y, z, 0.49, 0.37, -4.68, 0.09, 0.075, 0.15), 0.07);
  h = Math.min(h, ellipsoid(ax, y, z, 0.385, 0.37, -4.68, 0.1, 0.085, 0.12)); // 眼球
  d = smin(d, h, 0.3);
  // 角：两对，向后舒展
  const horn = Math.min(
    chain(ax, y, z, [[0.3, 0.58, -4.0, 0.15], [0.56, 0.98, -3.3, 0.115], [0.8, 1.16, -2.4, 0.08], [0.82, 1.42, -1.55, 0.015]], 0.05),
    chain(ax, y, z, [[0.44, 0.28, -3.75, 0.11], [0.95, 0.36, -3.1, 0.075], [1.24, 0.5, -2.35, 0.012]], 0.05),
  );
  d = smin(d, horn + 0.012 * Math.sin(z * 34), 0.1);
  // 脊刺（鞍部留空）
  for (let i = 0; i < 20; i++) {
    const zz = -3.4 + i * 0.44;
    if (zz > -2.2 && zz < 0.25) continue;
    if (Math.abs(z - zz) > 0.7) continue;
    const k = 1 - Math.abs(zz) / 8, b = zz < 2 ? 0.72 : 0.72 - (zz - 2) * 0.13;
    d = smin(d, cone(x, y, z, 0, b * 0.8, zz, 0, b * 0.8 + 0.42 * k, zz + 0.38, 0.085 * k, 0.012), 0.08);
  }
  return d + n.fbm(x * 2.2, y * 2.2, z * 2.2, 2) * 0.02;
}

function rider(x, y, z, part) {
  const ax = Math.abs(x);
  const P = [
    [smin(cone(x, y, z, 0, 0.1, 0.14, 0, 0.36, 0.02, 0.17, 0.155), cone(x, y, z, 0, 0.36, 0.02, 0, 0.58, -0.17, 0.155, 0.19), 0.08), 0], // 躯干
    [cone(ax, y, z, 0.12, 0.09, 0.1, 0.43, 0.0, -0.4, 0.115, 0.085), 1], // 大腿
    [Math.min(cone(ax, y, z, 0.43, 0.0, -0.4, 0.5, -0.42, 0.02, 0.085, 0.06), cone(ax, y, z, 0.5, -0.45, 0.04, 0.5, -0.52, -0.2, 0.06, 0.045)), 2], // 小腿 / 靴
    [cone(ax, y, z, 0.21, 0.62, -0.2, 0.38, 0.4, -0.42, 0.068, 0.052), 1],
    [Math.min(cone(ax, y, z, 0.38, 0.4, -0.42, 0.2, 0.3, -0.8, 0.056, 0.042), ellipsoid(ax, y, z, 0.19, 0.29, -0.84, 0.05, 0.045, 0.06)), 2],
    [Math.max(ellipsoid(ax, y + (ax - 0.24) * 0.5, z, 0.25, 0.67, -0.2, 0.135, 0.062, 0.14) + 0.006 * Math.sin((ax - z * 0.2) * 95), 0.6 - y), 3], // 肩甲
    [cone(x, y, z, 0, 0.62, -0.22, 0, 0.84, -0.33, 0.075, 0.07), 0],
    [smin(ellipsoid(x, y, z, 0, 0.93, -0.38, 0.118, 0.145, 0.15), cone(x, y, z, 0, 1.0, -0.38, 0, 1.1, 0.2, 0.09, 0.01), 0.08), 4], // 头盔
    [Math.max(Math.abs(x) - 0.012, ellipsoid(x, y, z, 0, 1.0, -0.26, 0.1, 0.17, 0.3)), 3], // 头盔
    [Math.max(ellipsoid(x, y, z, 0, 0.92, -0.41, 0.122, 0.038, 0.138), z + 0.36), 5], // 目镜
    [chain(ax, y, z, [[0.1, 0.98, -0.38, 0.03], [0.17, 1.1, -0.18, 0.026], [0.2, 1.17, 0.12, 0.005]], 0.02), 3], // 羽冠
    [Math.abs(Math.hypot(x, z + 0.24) - 0.135) * 0.8 + Math.abs(y - 0.72 + z * 0.35) * 0.55 - 0.05, 6], // 毛领
    [Math.max(ellipsoid(ax, y, z, 0.24, 0.02, 0.18, 0.2, 0.13, 0.36), 0.03 - ax), 7], // 衣摆
    [cone(ax, y, z, 0.35, 0.39, -0.48, 0.24, 0.32, -0.7, 0.068, 0.054), 3], // 护腕
    [cone(ax, y, z, 0.47, -0.14, -0.26, 0.5, -0.38, -0.02, 0.098, 0.07), 3], // 胫甲
    [Math.max(Math.abs(x * 0.75 + (y - 0.4) * 0.66) - 0.022, cone(x, y, z, 0, 0.36, 0.02, 0, 0.6, -0.17, 0.165, 0.2)), 3], // 斜带
    [Math.max(Math.abs(Math.hypot(x, z - 0.1) - 0.175) - 0.02, Math.abs(y - 0.17) - 0.035), 3], // 腰封
  ];
  if (part) { let b = 0, bd = 1e9; for (const p of P) { const q = p[0] - (p[1] >= 3 ? 0.012 : 0); if (q < bd) { bd = q; b = p[1]; } } return b; }
  let d = 1e9;
  for (const p of P) d = p[1] >= 3 && p[1] < 7 ? Math.min(d, p[0]) : smin(d, p[0], 0.045);
  return d;
}

function mesh(fn, b, h, ao) {
  const nx = Math.ceil((b[3] - b[0]) / h), ny = Math.ceil((b[4] - b[1]) / h), nz = Math.ceil((b[5] - b[2]) / h);
  const f = new Float32Array(nx * ny * nz);
  let i = 0;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) f[i] = fn(b[0] + x * h, b[1] + y * h, b[2] + z * h);
  const m = surfaceNets(f, nx, ny, nz, b[0], b[1], b[2], h);
  Object.assign(m, shadeVerts(m.position, gridSampler(f, nx, ny, nz, b[0], b[1], b[2], h), h, ao));
  return m;
}

self.onmessage = () => {
  const B = [-1.75, -1.15, -6.4, 1.75, 1.65, 9.5];
  const hi = mesh(mount, B, 0.052, [0.08, 0.18, 0.4, 0.8]);
  const lo = mesh(mount, B, 0.13, [0.18, 0.4, 0.8]);
  const rd = mesh(rider, [-0.65, -0.66, -1.0, 0.65, 1.4, 0.62], 0.0125, [0.03, 0.07, 0.15]);
  rd.part = new Float32Array(rd.position.length / 3);
  for (let i = 0; i < rd.part.length; i++) rd.part[i] = rider(rd.position[i * 3], rd.position[i * 3 + 1], rd.position[i * 3 + 2], true);
  self.postMessage({ hi, lo, rider: rd });
};
