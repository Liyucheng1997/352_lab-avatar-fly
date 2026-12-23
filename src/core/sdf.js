// 有向距离场雕刻工具：f < 0 为内部。模型（浮空岛、坐骑、骑手）都先雕成距离场，再网格化。
const { min, max, sqrt, abs } = Math;

export const smin = (a, b, k) => {
  const h = max(k - abs(a - b), 0) / k;
  return min(a, b) - h * h * k * 0.25;
};
export const smax = (a, b, k) => -smin(-a, -b, k);

/** 锥形胶囊：a→b，半径 ra→rb */
export function cone(px, py, pz, ax, ay, az, bx, by, bz, ra, rb) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const ex = px - ax, ey = py - ay, ez = pz - az;
  let t = (ex * dx + ey * dy + ez * dz) / (dx * dx + dy * dy + dz * dz);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ex - dx * t, qy = ey - dy * t, qz = ez - dz * t;
  return sqrt(qx * qx + qy * qy + qz * qz) - (ra + (rb - ra) * t);
}
/** 椭球（近似距离） */
export function ellipsoid(px, py, pz, cx, cy, cz, rx, ry, rz) {
  const x = px - cx, y = py - cy, z = pz - cz;
  const k0 = sqrt((x * x) / (rx * rx) + (y * y) / (ry * ry) + (z * z) / (rz * rz));
  const k1 = sqrt((x * x) / (rx ** 4) + (y * y) / (ry ** 4) + (z * z) / (rz ** 4));
  return k1 < 1e-9 ? -min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}

const EDGES = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];

/** Naive Surface Nets：把采样好的距离场转成平滑网格 */
export function surfaceNets(f, nx, ny, nz, ox, oy, oz, h) {
  const sy = nx, sz = nx * ny;
  const ids = new Int32Array(nx * ny * nz).fill(-1);
  const pos = [];
  const v = new Float32Array(8);
  let count = 0;
  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++) {
        const i = x + y * sy + z * sz;
        v[0] = f[i]; v[1] = f[i + 1]; v[2] = f[i + sy]; v[3] = f[i + sy + 1];
        v[4] = f[i + sz]; v[5] = f[i + sz + 1]; v[6] = f[i + sz + sy]; v[7] = f[i + sz + sy + 1];
        let m = 0;
        for (let k = 0; k < 8; k++) if (v[k] < 0) m |= 1 << k;
        if (m === 0 || m === 255) continue;
        let px = 0, py = 0, pz = 0, n = 0;
        for (let e = 0; e < 24; e += 2) {
          const a = EDGES[e], b = EDGES[e + 1];
          if ((v[a] < 0) === (v[b] < 0)) continue;
          const t = v[a] / (v[a] - v[b]);
          px += (a & 1) + ((b & 1) - (a & 1)) * t;
          py += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
          pz += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
          n++;
        }
        ids[i] = count++;
        pos.push(ox + (x + px / n) * h, oy + (y + py / n) * h, oz + (z + pz / n) * h);
      }
  const idx = [];
  const quad = (a, b, c, d, flip) => {
    a = ids[a]; b = ids[b]; c = ids[c]; d = ids[d];
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c);
    else idx.push(a, b, c, a, c, d);
  };
  for (let z = 1; z < nz - 1; z++)
    for (let y = 1; y < ny - 1; y++)
      for (let x = 1; x < nx - 1; x++) {
        const i = x + y * sy + z * sz;
        const s = f[i] < 0;
        if (s !== f[i + 1] < 0) quad(i - sy - sz, i - sz, i, i - sy, !s);
        if (s !== f[i + sy] < 0) quad(i - sz - 1, i - 1, i, i - sz, !s);
        if (s !== f[i + sz] < 0) quad(i - 1 - sy, i - sy, i, i - 1, !s);
      }
  return { position: new Float32Array(pos), index: new Uint32Array(idx) };
}

/** 三线性采样器 */
export function gridSampler(f, nx, ny, nz, ox, oy, oz, h) {
  const sy = nx, sz = nx * ny;
  return (x, y, z) => {
    x = (x - ox) / h; y = (y - oy) / h; z = (z - oz) / h;
    x = x < 0 ? 0 : x > nx - 1.001 ? nx - 1.001 : x;
    y = y < 0 ? 0 : y > ny - 1.001 ? ny - 1.001 : y;
    z = z < 0 ? 0 : z > nz - 1.001 ? nz - 1.001 : z;
    const X = x | 0, Y = y | 0, Z = z | 0;
    x -= X; y -= Y; z -= Z;
    const i = X + Y * sy + Z * sz;
    const a = f[i] + (f[i + 1] - f[i]) * x;
    const b = f[i + sy] + (f[i + sy + 1] - f[i + sy]) * x;
    const c = f[i + sz] + (f[i + sz + 1] - f[i + sz]) * x;
    const d = f[i + sz + sy] + (f[i + sz + sy + 1] - f[i + sz + sy]) * x;
    const e = a + (b - a) * y;
    return e + (c + (d - c) * y - e) * z;
  };
}

/** 从距离场求每个顶点的法线与环境光遮蔽 */
export function shadeVerts(position, sample, h, aoSteps) {
  const n = position.length / 3;
  const normal = new Float32Array(n * 3);
  const ao = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = position[i * 3], y = position[i * 3 + 1], z = position[i * 3 + 2];
    let gx = sample(x + h, y, z) - sample(x - h, y, z);
    let gy = sample(x, y + h, z) - sample(x, y - h, z);
    let gz = sample(x, y, z + h) - sample(x, y, z - h);
    const l = 1 / (sqrt(gx * gx + gy * gy + gz * gz) || 1);
    gx *= l; gy *= l; gz *= l;
    normal[i * 3] = gx; normal[i * 3 + 1] = gy; normal[i * 3 + 2] = gz;
    let occ = 0, w = 0, k = 1;
    for (const s of aoSteps) {
      const d = sample(x + gx * s, y + gy * s, z + gz * s);
      occ += k * min(1, max(0, 1 - d / s));
      w += k;
      k *= 0.8;
    }
    ao[i] = 1 - occ / w;
  }
  return { normal, ao };
}
