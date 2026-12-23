import * as THREE from 'three';
import { mulberry32 } from '../core/math.js';
import { patch } from '../world/materials.js';
import { pickG } from '../core/globals.js';

/** 不规则晶体：from→to 的双锥棱柱，平面法线；aE 为自发光掩码 */
export function shardGeometry(from, to, width, sides = 5, seed = 1, o = {}) {
  const r = mulberry32(seed), A = new THREE.Vector3(...from), B = new THREE.Vector3(...to), D = B.clone().sub(A), L = D.length();
  const t = D.clone().normalize(), x = new THREE.Vector3(1, 0, 0);
  if (Math.abs(t.x) > 0.9) x.set(0, 1, 0);
  x.cross(t).normalize();
  if (o.flatDir) { x.set(...o.flatDir); x.addScaledVector(t, -x.dot(t)).normalize(); }
  const y = new THREE.Vector3().crossVectors(t, x), flat = o.flat ?? 1, belly = o.belly ?? 0.36;
  const rings = [[0.0, 0.32], [belly * 0.55, 0.86], [belly, 1], [0.72, 0.6]].map(([k, w], ri) => Array.from({ length: sides }, (_, i) => {
    const a = ((i + (ri % 2) * 0.22 + (r() - 0.5) * 0.3) / sides) * 6.2832, q = width * w * (0.82 + r() * 0.36);
    return A.clone().addScaledVector(t, L * (k + (r() - 0.5) * 0.05)).addScaledVector(x, Math.cos(a) * q).addScaledVector(y, Math.sin(a) * q * flat);
  }));
  const p = [], e = [], tri = (a, b, c, ea, eb, ec) => { p.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); e.push(ea, eb, ec); };
  const E = [1, 0.75, 0.42, 0.14, 0];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    tri(A, rings[0][j], rings[0][i], 1, 1, 1);
    for (let k = 0; k < 3; k++) { tri(rings[k][i], rings[k][j], rings[k + 1][i], E[k], E[k], E[k + 1]); tri(rings[k][j], rings[k + 1][j], rings[k + 1][i], E[k], E[k + 1], E[k + 1]); }
    tri(rings[3][i], rings[3][j], B, E[3], E[3], 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('aE', new THREE.Float32BufferAttribute(e.map((v) => v * (o.em ?? 1)), 1));
  g.computeVertexNormals();
  return g;
}
export function coreGeometry(r, detail = 2, squash = 1) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  g.deleteAttribute('uv');
  g.scale(1, squash, 1);
  g.setAttribute('aE', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(3), 1));
  return g;
}

/** 蚀晶材质：黑曜石镜面 + 裂隙熔光。aFx = (受击闪白, 蓄力, 溶解, 随机) */
export function obsidianMaterial(o = {}) {
  const m = new THREE.MeshPhysicalMaterial({ color: o.color || '#14101c', roughness: 0.16, metalness: 0.35, iridescence: 1, iridescenceIOR: 1.7, iridescenceThicknessRange: [180, 520], flatShading: false, side: THREE.DoubleSide });
  const glow = new THREE.Color(...(o.glow || [1, 0.09, 0.2]));
  return patch(m, 'obs' + (o.inst === false ? 'S' : 'I') + (o.key || '') + (o.vPars ? 'v' : ''), {
    uniforms: { ...pickG('uTime'), uGlow: { value: glow }, uFxS: { value: o.fx || new THREE.Vector4() }, ...(o.uniforms || {}) },
    vPars: `attribute float aE; varying float vE; varying vec3 vO; varying vec4 vFx; uniform float uTime; ${o.inst === false ? 'uniform vec4 uFxS;' : 'attribute vec4 aFx;'} ${o.vPars || ''}`,
    vBegin: `vE=aE; vO=position; vFx=${o.inst === false ? 'uFxS' : 'aFx'}; ${o.vBegin || ''}`,
    fPars: `varying float vE; varying vec3 vO; varying vec4 vFx; uniform vec3 uGlow; uniform float uTime;`,
    fEmissive: `{ float e=min(vE,1.); float vq=vO.x*.9+vO.y*.7+vO.z*.8+sin(vO.y*1.7+vO.z)*.9+sin(vO.x*3.1-vO.z*2.3)*.45; float vein=pow(1.-abs(sin(vq)),22.); float pl=.7+.3*sin(uTime*4.+vFx.w*30.);
      vec3 g=mix(uGlow,vec3(1.,.62,.3),vFx.y*.8); totalEmissiveRadiance+=g*(pow(e,2.6)*1.5+vein*(.12+e*1.4)*1.8)*pl*(1.+vFx.y*3.)+step(2.,vE)*mix(g,vec3(1.,.75,.6),.35)*(3.2+vFx.y*5.); totalEmissiveRadiance+=vec3(1.,.82,.7)*vFx.x*1.5; }`,
  });
}
