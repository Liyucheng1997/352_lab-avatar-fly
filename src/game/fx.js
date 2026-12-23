import * as THREE from 'three';
import { FX_DEPTH, FX_DEPTH_U } from '../core/fxlib.js';
import { G, pickG } from '../core/globals.js';
import { shardGeometry, obsidianMaterial } from '../entities/crystal.js';

const PREMUL = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
const QUAD = () => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};
export const T = { GLOW: 0, SPARK: 1, SMOKE: 2, RING: 3, FLARE: 4 };

/** 解析运动的 GPU 粒子：CPU 只负责写入出生参数 */
class Particles {
  constructor(tex, N = 14000) {
    this.N = N; this.i = 0;
    const g = QUAD();
    this.at = ['aP', 'aV', 'aC', 'aM'].map((n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; });
    this.at[0].array.fill(-1e3);
    g.instanceCount = N;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...PREMUL, uniforms: { ...FX_DEPTH_U, ...pickG('uTime'), tW: { value: tex.weather } },
      vertexShader: `attribute vec4 aP,aV,aC,aM; uniform float uTime; varying vec2 vQ; varying vec4 vC; varying float vT,vK,vZ,vR;
        void main(){ float age=uTime-aP.w, k=age/aV.w; if(k<0.||k>=1.){ gl_Position=vec4(2.,2.,2.,1.); return; }
          float drag=aM.y; float ty=floor(aM.z); vT=ty; vK=k; vR=fract(aM.z);
          float f=drag>.01?(1.-exp(-drag*age))/drag:age; vec3 p=aP.xyz+aV.xyz*f; p.y-=.5*aM.w*age*age;
          float s=mix(aC.w,aM.x,1.-pow(1.-k,ty==2.?2.2:1.6)); vec4 m=viewMatrix*vec4(p,1.); vQ=position.xy;
          if(ty==1.){ vec3 v=(viewMatrix*vec4(aV.xyz*exp(-drag*age)-vec3(0.,aM.w*age,0.),0.)).xyz; float L=length(v); vec2 d=L>.01?normalize(v.xy+1e-4):vec2(1.,0.); m.xy+=d*position.x*(s+L*.022)+vec2(-d.y,d.x)*position.y*s*.32; }
          else { float a=vR*6.28+(ty==2.?age*(vR-.5)*.8:0.); m.xy+=mat2(cos(a),sin(a),-sin(a),cos(a))*position.xy*s; }
          vZ=-m.z; vC=vec4(aC.rgb,1.); gl_Position=projectionMatrix*m; }`,
      fragmentShader: `varying vec2 vQ; varying vec4 vC; varying float vT,vK,vZ,vR; uniform sampler2D tW; ${FX_DEPTH}
        void main(){ float r=length(vQ); float f=1.-vK; vec4 o;
          if(vT<.5){ float a=exp(-r*r*5.)*smoothstep(1.,.6,r); o=vec4(vC.rgb*a*f*f,a*f*.15); }
          else if(vT<1.5){ float a=smoothstep(1.,0.,abs(vQ.x))*smoothstep(1.,0.,abs(vQ.y)); o=vec4(vC.rgb*a*a*f*2.,0.); }
          else if(vT<2.5){ float n=texture2D(tW,vQ*.22+vR*7.).g*.7+texture2D(tW,vQ*.6+vR*3.).r*.5; float a=smoothstep(1.,.1,r+(n-.55)*1.1)*f*smoothstep(0.,.08,vK); o=vec4(vC.rgb*a*(.5+n*.7),a*.62); }
          else if(vT<3.5){ float w=.10+.12*f; float a=exp(-pow((r-.82)/w,2.)*4.)*smoothstep(1.,.96,r); o=vec4(vC.rgb*a*f*f,0.); }
          else { float a=exp(-abs(vQ.x)*22.)*exp(-abs(vQ.y)*2.6)+exp(-abs(vQ.y)*22.)*exp(-abs(vQ.x)*2.6)+exp(-r*r*18.); o=vec4(vC.rgb*a*f*f*smoothstep(1.,.7,r),0.); }
          o*=softDepth(vZ,vT>1.5&&vT<2.5?10.:1.5)*smoothstep(1.,4.,vZ); if(o.r+o.g+o.b+o.a<.002) discard; gl_FragColor=o; }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.lo = N; this.hi = -1;
  }
  emit(type, x, y, z, vx, vy, vz, life, r, g, b, s0, s1, drag = 0, grav = 0) {
    const i = this.i, k = i * 4, [P, V, C, M] = this.at;
    P.array[k] = x; P.array[k + 1] = y; P.array[k + 2] = z; P.array[k + 3] = G.uTime.value;
    V.array[k] = vx; V.array[k + 1] = vy; V.array[k + 2] = vz; V.array[k + 3] = life;
    C.array[k] = r; C.array[k + 1] = g; C.array[k + 2] = b; C.array[k + 3] = s0;
    M.array[k] = s1; M.array[k + 1] = drag; M.array[k + 2] = type + Math.random() * 0.99; M.array[k + 3] = grav;
    this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i);
    this.i = (i + 1) % this.N;
    if (this.i === 0) { this.lo = 0; this.hi = this.N - 1; }
  }
  flush() {
    if (this.hi < 0) return;
    for (const a of this.at) { a.clearUpdateRanges(); a.addUpdateRange(this.lo * 4, (this.hi - this.lo + 1) * 4); a.needsUpdate = true; }
    this.lo = this.N; this.hi = -1;
  }
}

/** 每帧重建的光束段：灵矢、激光、连线 */
class Beams {
  constructor(N = 1200) {
    this.N = N; this.n = 0;
    const g = QUAD();
    this.a = ['aA', 'aB', 'aC'].map((n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; });
    this.g = g;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...PREMUL, uniforms: { ...FX_DEPTH_U, ...pickG('uTime') },
      vertexShader: `attribute vec4 aA,aB,aC; varying vec2 vQ; varying vec3 vC; varying float vZ,vM; void main(){ vQ=position.xy; vC=aC.rgb; vM=aC.w;
        vec4 a=viewMatrix*vec4(aA.xyz,1.), b=viewMatrix*vec4(aB.xyz,1.); if(a.z>-1.&&b.z>-1.){gl_Position=vec4(2.);return;} if(a.z>-1.) a=mix(a,b,(-1.-a.z)/(b.z-a.z)); if(b.z>-1.) b=mix(b,a,(-1.-b.z)/(a.z-b.z));
        float t=position.x*.5+.5; vec4 m=mix(a,b,t); float w=mix(aA.w,aB.w,t); vec3 d=normalize(b.xyz-a.xyz+1e-5); vec3 s=normalize(cross(d,normalize(m.xyz))); m.xyz+=s*position.y*w+d*position.x*w*.8; vZ=-m.z; gl_Position=projectionMatrix*m; }`,
      fragmentShader: `varying vec2 vQ; varying vec3 vC; varying float vZ,vM; uniform float uTime; ${FX_DEPTH}
        void main(){ float y=abs(vQ.y); float core=exp(-y*y*26.), halo=exp(-y*y*4.)*smoothstep(1.,.5,y); float e=vM>.5?1.:smoothstep(-1.,.6,vQ.x)*smoothstep(1.,.85,vQ.x);
          if(vM>.5) halo*=.8+.2*sin(vQ.x*60.-uTime*40.); gl_FragColor=vec4((vC*halo*.55+mix(vC,vec3(1.)*max(vC.r,max(vC.g,vC.b)),.7)*core*1.3)*e*softDepth(vZ,1.),0.); }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }
  add(a, b, wa, wb, r, g, bl, mode = 0) {
    if (this.n >= this.N) return;
    const k = this.n++ * 4, [A, B, C] = this.a;
    A.array[k] = a.x; A.array[k + 1] = a.y; A.array[k + 2] = a.z; A.array[k + 3] = wa;
    B.array[k] = b.x; B.array[k + 1] = b.y; B.array[k + 2] = b.z; B.array[k + 3] = wb;
    C.array[k] = r; C.array[k + 1] = g; C.array[k + 2] = bl; C.array[k + 3] = mode;
  }
  flush() {
    this.g.instanceCount = this.n;
    for (const a of this.a) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4); a.needsUpdate = true; }
    this.n = 0;
  }
}

/** 每帧重建的发光球：敌弹、灵息 */
class Orbs {
  constructor(N = 1200) {
    this.N = N; this.n = 0;
    const g = QUAD();
    this.a = ['aA', 'aC'].map((n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; });
    this.g = g;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...PREMUL, uniforms: { ...FX_DEPTH_U, ...pickG('uTime') },
      vertexShader: `attribute vec4 aA,aC; varying vec2 vQ; varying vec4 vC; varying float vZ; void main(){ vQ=position.xy; vC=aC; vec4 m=viewMatrix*vec4(aA.xyz,1.); m.xy+=position.xy*aA.w; vZ=-m.z; gl_Position=projectionMatrix*m; }`,
      fragmentShader: `varying vec2 vQ; varying vec4 vC; varying float vZ; uniform float uTime; ${FX_DEPTH}
        void main(){ float r=length(vQ); vec4 o; if(vC.w<.5){ float a=atan(vQ.y,vQ.x); float core=smoothstep(.36,.26,r); float rim=exp(-pow((r-.40)/.07,2.)); float h=exp(-r*r*5.)*smoothstep(1.,.6,r); o=vec4(vC.rgb*(rim*2.2+h*.8)+vec3(1.,.9,.85)*core*(.5+.5*sin(uTime*18.))*.6,core*.92); o.rgb+=core*vC.rgb*.25; }
          else { float h=exp(-r*r*7.)*smoothstep(1.,.6,r); float st=exp(-abs(vQ.x)*20.)*exp(-abs(vQ.y)*3.)+exp(-abs(vQ.y)*20.)*exp(-abs(vQ.x)*3.); o=vec4(vC.rgb*(h+st*.7*smoothstep(1.,.6,r)),0.); }
          gl_FragColor=o*softDepth(vZ,1.); }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
  }
  add(p, s, r, g, b, mode = 0) {
    if (this.n >= this.N) return;
    const k = this.n++ * 4, [A, C] = this.a;
    A.array[k] = p.x; A.array[k + 1] = p.y; A.array[k + 2] = p.z; A.array[k + 3] = s;
    C.array[k] = r; C.array[k + 1] = g; C.array[k + 2] = b; C.array[k + 3] = mode;
  }
  flush() {
    this.g.instanceCount = this.n;
    for (const a of this.a) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4); a.needsUpdate = true; }
    this.n = 0;
  }
}

/** 光带拖尾 */
class Ribbons {
  constructor(max = 90, L = 26) {
    this.max = max; this.L = L; this.list = [];
    const g = new THREE.BufferGeometry(), V = max * L * 2, idx = [];
    for (let r = 0; r < max; r++) for (let i = 0; i < L - 1; i++) { const a = (r * L + i) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    this.p = new THREE.BufferAttribute(new Float32Array(V * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.c = new THREE.BufferAttribute(new Float32Array(V * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.p); g.setAttribute('aC', this.c); g.setIndex(idx);
    this.g = g;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...PREMUL, side: THREE.DoubleSide, uniforms: { ...FX_DEPTH_U },
      vertexShader: `attribute vec4 aC; varying vec4 vC; varying float vZ; void main(){ vC=aC; vec4 m=viewMatrix*vec4(position,1.); vZ=-m.z; gl_Position=projectionMatrix*m; }`,
      fragmentShader: `varying vec4 vC; varying float vZ; ${FX_DEPTH} void main(){ float e=1.-vC.w*vC.w; gl_FragColor=vec4(vC.rgb*e*e*softDepth(vZ,1.)*smoothstep(5.,34.,vZ),0.); }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this._d = new THREE.Vector3(); this._s = new THREE.Vector3(); this._v = new THREE.Vector3();
  }
  create(r, g, b, w, step = 0.016) {
    if (this.list.length >= this.max) return null;
    const t = { pts: [], r, g, b, w, k: 1, dead: false, acc: 0, step };
    this.list.push(t);
    return t;
  }
  push(t, p, dt) {
    if (!t) return;
    t.acc += dt;
    if (t.pts.length && t.acc < t.step) { t.pts[0].copy(p); return; }
    t.acc = 0;
    t.pts.unshift(t.pts.length >= this.L ? t.pts.pop().copy(p) : p.clone());
  }
  flush(cam, dt) {
    const { L, _d, _s, _v } = this, P = this.p.array, C = this.c.array;
    this.list = this.list.filter((t) => { if (t.dead) { t.k -= dt * 2.4; t.acc += dt; if (t.acc > t.step) { t.pts.pop(); t.acc = 0; } } return t.k > 0 && (!t.dead || t.pts.length > 1); });
    let o = 0;
    for (const t of this.list) {
      const n = t.pts.length;
      for (let i = 0; i < L; i++) {
        const q = t.pts[Math.min(i, n - 1)] || cam;
        if (n > 1) _d.subVectors(t.pts[Math.min(i, n - 2)], t.pts[Math.min(i + 1, n - 1)]);
        _s.crossVectors(_d, _v.subVectors(cam, q)).normalize();
        const f = 1 - i / (L - 1), w = t.w * (0.25 + 0.75 * f), a = n > 1 && i < n ? f * f * t.k : 0;
        for (const s of [-1, 1]) {
          P[o * 3] = q.x + _s.x * w * s; P[o * 3 + 1] = q.y + _s.y * w * s; P[o * 3 + 2] = q.z + _s.z * w * s;
          C[o * 4] = t.r * a; C[o * 4 + 1] = t.g * a; C[o * 4 + 2] = t.b * a; C[o * 4 + 3] = s;
          o++;
        }
      }
    }
    this.g.setDrawRange(0, this.list.length * (L - 1) * 6);
    this.p.needsUpdate = this.c.needsUpdate = true;
  }
}

/** 山间云絮：大尺寸软粒子 */
function wispMesh(tex, world) {
  const g = QUAD(), A = [], B = [];
  for (const P of world.placements) {
    if (P.far && Math.random() < 0.5) continue;
    const n = P.far ? 2 : 4;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, R = P.r * (0.65 + Math.random() * 0.45);
      A.push(P.x + Math.cos(a) * R, P.y - P.r * (0.1 + Math.random() * 0.9), P.z + Math.sin(a) * R, P.r * (0.35 + Math.random() * 0.4));
      B.push(Math.random(), Math.random());
    }
  }
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
  g.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(B), 2));
  g.instanceCount = A.length / 4;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    ...PREMUL, uniforms: { ...FX_DEPTH_U, ...pickG('uTime', 'uCloudLit', 'uCloudDark', 'uSunCol', 'uSunDir', 'uFogDen', 'uFogCol'), tW: { value: tex.weather } },
    vertexShader: `attribute vec4 aA; attribute vec2 aB; uniform float uTime; varying vec2 vQ,vB; varying float vZ; varying vec3 vD; void main(){ vQ=position.xy; vB=aB; vec3 p=aA.xyz+vec3(sin(uTime*.03+aB.x*6.),0.,cos(uTime*.025+aB.y*6.))*30.; vD=normalize(p-cameraPosition); vec4 m=viewMatrix*vec4(p,1.); m.xy+=position.xy*aA.w*vec2(1.5,.62); vZ=-m.z; gl_Position=projectionMatrix*m; }`,
    fragmentShader: `varying vec2 vQ,vB; varying float vZ; varying vec3 vD; uniform float uTime,uFogDen; uniform vec3 uCloudLit,uCloudDark,uSunCol,uSunDir,uFogCol; uniform sampler2D tW; ${FX_DEPTH}
      void main(){ float r=length(vQ); vec2 u=vQ*.10+vB*3.+uTime*.0016; float n=texture2D(tW,u).r*.62+texture2D(tW,u*3.1).g*.38; float a=smoothstep(.36,.85,n+(1.-r)*.55-.22)*smoothstep(1.,.35,r);
        a*=softDepth(vZ,60.)*smoothstep(25.,160.,vZ)*.55; float mu=max(dot(vD,uSunDir),0.); vec3 c=uCloudDark*.8+uCloudLit*uSunCol*(.07+.26*pow(mu,5.))*(.6+n*.7); float fo=exp(-vZ*uFogDen*.7); gl_FragColor=vec4(mix(uFogCol,c,fo)*a,a); }`,
  }));
  m.frustumCulled = false;
  m.renderOrder = -2;
  return m;
}

/** 环绕镜头的浮尘 / 花粉 / 余烬，高速时拉成风线 */
function moteMesh() {
  const N = 1100, g = QUAD(), A = new Float32Array(N * 4);
  for (let i = 0; i < N * 4; i++) A[i] = Math.random();
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(A, 4));
  g.instanceCount = N;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    ...PREMUL, uniforms: { ...FX_DEPTH_U, ...pickG('uTime', 'uCloudLit', 'uSunCol'), uVel: { value: new THREE.Vector3() }, uDead: { value: 0 }, uStreak: { value: 0 } },
    vertexShader: `attribute vec4 aA; uniform float uTime,uStreak; uniform vec3 uVel; varying vec2 vQ; varying float vZ,vR,vF; void main(){ vQ=position.xy; vR=aA.w; const float B=150.; vec3 w=aA.xyz*B+vec3(sin(uTime*.5+aA.w*40.)*3.,uTime*(1.2+aA.w*2.),cos(uTime*.4+aA.w*30.)*3.);
      vec3 p=cameraPosition+mod(w-cameraPosition,B)-B*.5; vec4 m=viewMatrix*vec4(p,1.); vec4 v=viewMatrix*vec4(uVel,0.); float s=.07+.10*aA.w*aA.w; vec3 d=v.xyz*uStreak; float L=length(d); vec2 n=L>.05?normalize(vec2(-(m.x*d.z-d.x*m.z),(m.y*d.z-d.y*m.z)).yx*vec2(1.,-1.)+1e-5):vec2(0.,1.);
      vec4 a=m+vec4(d*position.x*.5,0.); vec2 side=L>.05?normalize(vec2(-(a.y+d.y)/(a.z+d.z)+(a.y-d.y)/(a.z-d.z),(a.x+d.x)/(a.z+d.z)-(a.x-d.x)/(a.z-d.z))+1e-6):vec2(0.,1.); a.xy+=side*position.y*s+(L>.05?vec2(0.):vec2(position.x*s,0.)); vZ=-a.z; vF=smoothstep(75.,40.,length(p-cameraPosition))*smoothstep(2.,9.,-m.z); gl_Position=projectionMatrix*a; }`,
    fragmentShader: `varying vec2 vQ; varying float vZ,vR,vF; uniform vec3 uCloudLit,uSunCol; uniform float uDead,uStreak,uTime; ${FX_DEPTH} void main(){ float a=smoothstep(1.,0.,abs(vQ.y))*smoothstep(1.,.3,abs(vQ.x)); vec3 c=mix(uCloudLit*(.3+uSunCol*.18),vec3(1.6,.22,.12)*(.6+.4*sin(uTime*3.+vR*50.)),uDead*step(.4,vR)); gl_FragColor=vec4(c*a*vF*(.35+vR*.8)*softDepth(vZ,1.)*mix(1.,.34,clamp(uStreak*9.,0.,1.)),0.); }`,
  }));
  m.frustumCulled = false;
  m.renderOrder = 1;
  return m;
}

/** 能量球壳：新星、净化波 */
class Shells {
  constructor(tex) {
    this.g = new THREE.SphereGeometry(1, 64, 40);
    this.tex = tex; this.list = []; this.group = new THREE.Group();
  }
  add(pos, R, life, col, ease = 0.5) {
    const m = new THREE.Mesh(this.g, new THREE.ShaderMaterial({
      ...PREMUL, side: THREE.DoubleSide, uniforms: { ...FX_DEPTH_U, ...pickG('uTime'), uC: { value: new THREE.Color(...col) }, uK: { value: 0 }, tW: { value: this.tex.weather } },
      vertexShader: `varying vec3 vN,vV; varying float vZ; void main(){ vN=position; vec4 w=modelMatrix*vec4(position,1.); vV=normalize(w.xyz-cameraPosition); vec4 m=viewMatrix*w; vZ=-m.z; gl_Position=projectionMatrix*m; }`,
      fragmentShader: `varying vec3 vN,vV; varying float vZ; uniform vec3 uC; uniform float uK,uTime; uniform sampler2D tW; ${FX_DEPTH} void main(){ float f=1.-abs(dot(normalize(vN),vV)); float n=texture2D(tW,vec2(atan(vN.x,vN.z)*.6,vN.y*.8)+uTime*.05).g; float a=pow(f,5.)*1.6+pow(f,2.)*.10*smoothstep(.4,.7,n); float sd=softDepth(vZ,40.); a+=(1.-sd)*sd*2.2; gl_FragColor=vec4(uC*a*pow(1.-uK,1.5)*sd,0.); }`,
    }));
    m.position.copy(pos); m.frustumCulled = false; m.renderOrder = 3;
    this.group.add(m);
    this.list.push({ m, R, life, t: 0, ease });
  }
  update(dt) {
    this.list = this.list.filter((s) => {
      s.t += dt;
      const k = s.t / s.life;
      if (k >= 1) { this.group.remove(s.m); s.m.material.dispose(); return false; }
      s.m.scale.setScalar(Math.max(0.01, s.R * Math.pow(k, s.ease)));
      s.m.material.uniforms.uK.value = k;
      return true;
    });
  }
}

/** 实体碎片：黑曜石残骸四散 */
class Debris {
  constructor(N = 420) {
    this.N = N; this.i = 0; this.d = [];
    this.mesh = new THREE.InstancedMesh(shardGeometry([0, -0.5, 0], [0, 0.5, 0], 0.24, 5, 7), obsidianMaterial(), N);
    this.mesh.frustumCulled = false; this.mesh.castShadow = true;
    this.mesh.geometry.setAttribute('aFx', new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4));
    const z = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < N; i++) { this.mesh.setMatrixAt(i, z); this.d.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), a: new THREE.Vector3(), w: 0, r: 0, s: 0, t: 0, l: 0 }); }
    this.M = new THREE.Matrix4(); this.Q = new THREE.Quaternion(); this.S = new THREE.Vector3();
  }
  burst(pos, n, speed, size, vel) {
    for (let k = 0; k < n; k++) {
      const d = this.d[this.i];
      this.i = (this.i + 1) % this.N;
      d.p.copy(pos);
      d.a.randomDirection();
      d.v.randomDirection().multiplyScalar(speed * (0.3 + Math.random()));
      if (vel) d.v.addScaledVector(vel, 0.5);
      d.w = (Math.random() - 0.5) * 16; d.r = Math.random() * 6; d.s = size * (0.35 + Math.random() * 1.1); d.t = 0; d.l = 1.3 + Math.random() * 1.8;
    }
  }
  update(dt) {
    const { M, Q, S } = this;
    let any = false;
    for (let i = 0; i < this.N; i++) {
      const d = this.d[i];
      if (d.l <= 0) continue;
      any = true;
      d.t += dt;
      if (d.t >= d.l) { d.l = 0; this.mesh.setMatrixAt(i, M.makeScale(0, 0, 0)); continue; }
      d.v.multiplyScalar(1 - dt * 0.7); d.v.y -= 16 * dt;
      d.p.addScaledVector(d.v, dt);
      d.r += d.w * dt;
      this.mesh.setMatrixAt(i, M.compose(d.p, Q.setFromAxisAngle(d.a, d.r), S.setScalar(d.s * Math.min(1, (d.l - d.t) * 2.5))));
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class FX {
  constructor(tex, world, pipeline, scene, fxScene) {
    this.pipe = pipeline;
    this.p = new Particles(tex); this.beams = new Beams(); this.orbs = new Orbs(); this.ribbons = new Ribbons(); this.shells = new Shells(tex); this.debris = new Debris(); this.motes = moteMesh();
    fxScene.add(this.p.mesh, this.beams.mesh, this.orbs.mesh, this.ribbons.mesh, this.shells.group, wispMesh(tex, world), this.motes);
    scene.add(this.debris.mesh);
    this.v = new THREE.Vector3();
    this.flashK = 0;
  }
  spray(type, pos, n, sp, life, col, s0, s1, drag = 2, grav = 0, vel = null, vk = 0.4) {
    const v = this.v;
    for (let i = 0; i < n; i++) {
      v.randomDirection().multiplyScalar(sp * (0.25 + Math.random() * 0.9));
      if (vel) v.addScaledVector(vel, vk);
      const f = 0.7 + Math.random() * 0.6;
      this.p.emit(type, pos.x, pos.y, pos.z, v.x, v.y, v.z, life * (0.5 + Math.random() * 0.7), col[0] * f, col[1] * f, col[2] * f, s0 * f, s1 * f, drag, grav);
    }
  }
  hit(pos, col = [3, 1.6, 0.5]) {
    this.spray(T.SPARK, pos, 7, 38, 0.35, col, 0.32, 0.05, 3, 20);
    this.p.emit(T.GLOW, pos.x, pos.y, pos.z, 0, 0, 0, 0.18, col[0] * 1.6, col[1] * 1.6, col[2] * 1.6, 2.4, 3.4);
  }
  explode(pos, size, vel, col = [4, 1.1, 0.5]) {
    const n = Math.min(3, 0.6 + size / 8);
    this.p.emit(T.FLARE, pos.x, pos.y, pos.z, 0, 0, 0, 0.34, col[0] * 3, col[1] * 3, col[2] * 3, size * 3, size * 6.5);
    this.p.emit(T.GLOW, pos.x, pos.y, pos.z, 0, 0, 0, 0.5, col[0] * 2.4, col[1] * 2, col[2] * 1.6, size * 2, size * 4.4);
    this.p.emit(T.RING, pos.x, pos.y, pos.z, 0, 0, 0, 0.55, col[0], col[1], col[2], size * 0.6, size * 5.5);
    this.spray(T.SPARK, pos, 26 * n, size * 11, 0.9, [col[0] * 1.3, col[1] * 1.3, col[2]], size * 0.12, 0.05, 1.8, 26, vel);
    this.spray(T.SMOKE, pos, 9 * n, size * 2.6, 1.5, [0.10, 0.075, 0.12], size * 0.7, size * 2.6, 1.6, -2, vel);
    this.spray(T.SMOKE, pos, 6 * n, size * 2.0, 0.6, [col[0] * 0.5, col[1] * 0.4, col[2] * 0.3], size * 0.5, size * 1.9, 2.2, 0, vel);
    this.debris.burst(pos, 8 * n, size * 6, size * 0.42, vel);
  }
  nova(pos, R, col = [3.4, 2.2, 1.0], life = 1.6) {
    this.shells.add(pos, R, life, col, 0.55);
    this.shells.add(pos, R * 0.72, life * 1.2, [col[0], col[1] * 0.6, col[2] * 0.5], 0.6);
    this.pipe.wave(pos, R / life, life, 1.4);
    this.p.emit(T.FLARE, pos.x, pos.y, pos.z, 0, 0, 0, 0.9, col[0] * 5, col[1] * 5, col[2] * 5, R * 0.2, R * 0.6);
    this.spray(T.SPARK, pos, 260, R * 1.3, 1.6, col, 1.3, 0.1, 1.6, 6);
    this.spray(T.GLOW, pos, 120, R * 0.9, 2.4, col, 1.4, 0.2, 1.7, -4);
    this.flash(col, 0.26);
  }
  flash(col, k) {
    this.pipe.flash.set(col[0], col[1], col[2], 0);
    this.flashK = Math.max(this.flashK, k);
  }
  update(dt, rdt, cam, vel, streak, dead) {
    this.flashK *= Math.exp(-rdt * 4.5);
    this.pipe.flash.w = this.flashK;
    this.shells.update(dt);
    this.debris.update(dt);
    const u = this.motes.material.uniforms;
    u.uVel.value.copy(vel); u.uStreak.value = streak; u.uDead.value = dead;
    this.p.flush(); this.beams.flush(); this.orbs.flush(); this.ribbons.flush(cam, dt);
  }
}
