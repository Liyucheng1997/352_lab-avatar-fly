export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const clamp01 = (v) => clamp(v, 0, 1);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** 帧率无关的指数趋近 */
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const wrapAngle = (a) => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOut = (t) => 1 - Math.pow(1 - t, 3);

export function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 改进版 Perlin 噪声，返回约 [-1, 1] */
export function makeNoise(seed) {
  const rnd = mulberry32(seed);
  const p = new Uint8Array(512);
  const src = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = (rnd() * (i + 1)) | 0;
    [src[i], src[j]] = [src[j], src[i]];
  }
  for (let i = 0; i < 512; i++) p[i] = src[i & 255];
  const grad = (h, x, y, z) => {
    h &= 15;
    const u = h < 8 ? x : y;
    const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
    return (h & 1 ? -u : u) + (h & 2 ? -v : v);
  };
  const n3 = (x, y, z) => {
    const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
    const X = fx & 255, Y = fy & 255, Z = fz & 255;
    x -= fx; y -= fy; z -= fz;
    const u = x * x * x * (x * (x * 6 - 15) + 10);
    const v = y * y * y * (y * (y * 6 - 15) + 10);
    const w = z * z * z * (z * (z * 6 - 15) + 10);
    const A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z;
    const B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
    const x1 = grad(p[AA], x, y, z), x2 = grad(p[BA], x - 1, y, z);
    const x3 = grad(p[AB], x, y - 1, z), x4 = grad(p[BB], x - 1, y - 1, z);
    const x5 = grad(p[AA + 1], x, y, z - 1), x6 = grad(p[BA + 1], x - 1, y, z - 1);
    const x7 = grad(p[AB + 1], x, y - 1, z - 1), x8 = grad(p[BB + 1], x - 1, y - 1, z - 1);
    const y1 = x1 + u * (x2 - x1), y2 = x3 + u * (x4 - x3);
    const y3 = x5 + u * (x6 - x5), y4 = x7 + u * (x8 - x7);
    const z1 = y1 + v * (y2 - y1), z2 = y3 + v * (y4 - y3);
    return z1 + w * (z2 - z1);
  };
  n3.fbm = (x, y, z, o = 4) => {
    let a = 0.5, s = 0;
    for (let i = 0; i < o; i++) {
      s += a * n3(x, y, z);
      x = x * 2.03 + 13.1; y = y * 2.03 + 7.7; z = z * 2.03 + 3.3;
      a *= 0.5;
    }
    return s;
  };
  /** 山脊噪声，[0, 1] */
  n3.ridge = (x, y, z, o = 3) => {
    let a = 0.5, s = 0, w = 1;
    for (let i = 0; i < o; i++) {
      let r = 1 - Math.abs(n3(x, y, z));
      r *= r;
      s += a * r * w;
      w = r;
      x = x * 2.05 + 5.1; y = y * 2.05 + 1.7; z = z * 2.05 + 9.3;
      a *= 0.5;
    }
    return s;
  };
  return n3;
}
