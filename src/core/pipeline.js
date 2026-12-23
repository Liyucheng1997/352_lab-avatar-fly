import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { G, pickG } from './globals.js';
import { SKY_GLSL, SKY_UNIFORMS, CELESTIAL_GLSL } from './glsl.js';

const VS = /* glsl */ `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;
const RAY = /* glsl */ `
uniform mat4 uInvPV; uniform vec3 uCam;
vec3 rayDir(vec2 uv){ vec4 a=uInvPV*vec4(uv*2.-1.,1.,1.); return normalize(a.xyz/a.w-uCam); }
`;
const DIST = /* glsl */ `
uniform sampler2D tDepth; uniform vec2 uNF; uniform vec3 uFwd;
float viewZ(float d){ return uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x)); }
float sceneDist(vec2 uv, vec3 rd){ float d=texture2D(tDepth,uv).r; if(d>=1.) return 1e6; return viewZ(d)/max(dot(rd,uFwd),.05); }
`;

const CLOUD_FS = /* glsl */ `
precision highp sampler3D;
in vec2 vUv;
layout(location=0) out vec4 oCol;
layout(location=1) out vec4 oInfo;
uniform sampler3D uNoise3; uniform sampler2D uWeather, tHist; uniform vec4 uShock;
uniform mat4 uPrevPV; uniform float uFrame, uHist, uSteps; uniform vec2 uRes;
#define varying in
#define texture2D texture
${RAY}${DIST}${SKY_GLSL}
const float BASE=-330.;
float cloudTop(vec2 xz){
  vec2 w=xz+vec2(uTime*7.,uTime*3.);
  float a=texture(uWeather,w*.000085).r, b=texture(uWeather,w*.00042+.3).g;
  float far=smoothstep(1500.,4200.,length(xz));
  float t=mix(-205.,-120.,b) + smoothstep(.54,.86,a)*mix(70.,560.,far)*(.55+.6*b);
  if(uShock.w>0.){ float d=length(xz-uShock.xy)-uShock.z; t+=exp(-d*d/52000.)*170.*uShock.w; t=mix(t,-420.,smoothstep(40.,-420.,d)*uShock.w); }
  return t;
}
float dens(vec3 p, float top, bool hi){
  float h=(p.y-BASE)/(top-BASE); if(h>1.||h<0.) return 0.;
  vec3 q=p+vec3(uTime*7.,-uTime*1.5,uTime*3.);
  float s=texture(uNoise3,q*.0011).r;
  float k=(top-p.y)/95.;
  float d=clamp(k,0.,1.4)+(s-.62)*2.1;
  if(d<=0.) return 0.;
  if(hi){ float e=texture(uNoise3,q*.0052+vec3(0.,uTime*.004,0.)).g; float e2=texture(uNoise3,q*.019).g; d-=(1.-e)*.55*(1.-clamp(d*.55,0.,1.))+(1.-e2)*.2*(1.-clamp(d,0.,1.)); }
  return clamp(d*1.5,0.,1.);
}
float hg(float m,float g){ float g2=g*g; return (1.-g2)/(12.566*pow(1.+g2-2.*g*m,1.5)); }
void main(){
  vec3 rd=rayDir(vUv), ro=uCam;
  float sd=sceneDist(vUv,rd);
  float maxTop=460.;
  float t0=0., t1=min(sd,14000.);
  if(ro.y>maxTop){ if(rd.y>=0.) t1=-1.; else t0=(maxTop-ro.y)/rd.y; }
  else if(rd.y>0.) t1=min(t1,(maxTop-ro.y)/rd.y);
  if(rd.y<0.) t1=min(t1,(BASE-ro.y)/rd.y);
  float ign=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  float jit=fract(ign+uFrame*.61803399);
  vec3 L=vec3(0.); float T=1.; float md=0., mw=0.;
  if(t1>t0){
    float mu=dot(rd,uSunDir);
    float ph=mix(hg(mu,.72),hg(mu,-.18),.42)*3.8+.34;
    float t=t0+jit*18.;
    int n=int(uSteps);
    for(int i=0;i<n;i++){
      if(t>t1||T<.015) break;
      vec3 p=ro+rd*t; float ds=8.+t*.0105;
      float top=cloudTop(p.xz);
      if(p.y>top+4.){ t+=max(ds,(p.y-top)*.62*mix(1.,1.7,clamp(-rd.y,0.,1.)))*(.72+.5*fract(jit+float(i)*.382)); continue; }
      float d=dens(p,top,t<5200.);
      if(d>.002){
        float ls=0., st=14.; vec3 lp=p;
        for(int j=0;j<5;j++){ lp+=uSunDir*st; ls+=dens(lp,cloudTop(lp.xz),j<2)*st; st*=1.75; }
        float od=ls*.021;
        float bt=exp(-od)+.42*exp(-od*.28)+.16*exp(-od*.08);
        float hh=clamp((p.y-(top-160.))/160.,0.,1.);
        float powder=1.-.55*exp(-d*ds*.05-od*1.4);
        vec3 amb=mix(uCloudDark*.38,uCloudDark*.95+uZenith*.25,hh);
        vec3 c=uSunCol*uCloudLit*bt*ph*powder*.23+amb;
        float a=1.-exp(-d*ds*.03);
        float fo=exp(-max(t-300.,0.)*(uFogDen*.62));
        c=mix(fogColor(rd),c,fo);
        L+=T*a*c; md+=T*a*t; mw+=T*a; T*=1.-a;
        t+=ds*mix(1.,.65,d);
      } else t+=ds*1.4;
    }
  }
  float dist=mw>.001?md/mw:min(sd,9000.);
  vec4 col=vec4(L,T);
  // 时间累积：按平均云距重投影
  vec4 pp=uPrevPV*vec4(ro+rd*dist,1.); vec2 pu=pp.xy/pp.w*.5+.5;
  if(uHist>0.&&pp.w>0.&&pu.x>0.&&pu.x<1.&&pu.y>0.&&pu.y<1.){
    vec4 h=texture(tHist,pu);
    float k=.92*clamp(1.-abs(h.a-col.a)*1.2,.25,1.);
    col=mix(col,h,k);
  }
  oCol=col; oInfo=vec4(dist,min(sd,60000.),0.,1.);
}`;

const COMP_FS = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tScene, tCloud, tInfo; uniform vec2 uCloudRes; uniform vec4 uShock; uniform vec4 uFlash;
${RAY}${DIST}${SKY_GLSL}${CELESTIAL_GLSL}
vec3 ocean(vec3 rd, float t){
  vec3 p=uCam+rd*t;
  vec2 u=p.xz*.0021; vec2 n=vec2(0.);
  for(int i=0;i<4;i++){ float s=pow(2.3,float(i)); vec2 a=texture2D(uWeather,u*s+uTime*.004*float(i+1)).rg, b=texture2D(uWeather,u*s+vec2(.004,0.)/s*2.+uTime*.004*float(i+1)).rg; n+=(b-a)*1.9; }
  n*=mix(1.,.18,smoothstep(500.,7000.,t)); vec3 N=normalize(vec3(n.x,1.,n.y)); vec3 r=reflect(rd,N); r.y=abs(r.y);
  float f=.04+.96*pow(1.-max(dot(-rd,N),0.),5.);
  vec3 deep=mix(vec3(.004,.10,.17),vec3(.015,.42,.42),smoothstep(.3,.8,texture2D(uWeather,p.xz*.00016).g));
  vec3 c=mix(deep*(uZenith*1.4+.25),skyBase(r),f);
  c+=uSunCol*pow(max(dot(r,uSunDir),0.),420.)*4.+uSunCol*pow(max(dot(r,uSunDir),0.),36.)*.12;
  c+=vec3(.05,.8,.75)*pow(texture2D(uWeather,p.xz*.0007+uTime*.001).b,3.)*smoothstep(.45,.75,texture2D(uWeather,p.xz*.0004).r)*(.03+.35*uStars);
  return c;
}
void main(){
  vec3 rd=rayDir(vUv);
  float raw=texture2D(tDepth,vUv).r;
  float sd=sceneDist(vUv,rd);
  vec3 col;
  // 上采样云层：按深度相似度加权，避免山体边缘出现光晕
  vec2 px=vUv*uCloudRes-.5; vec2 b=floor(px), f=px-b; vec4 C=vec4(0.); float W=0.; float ref=min(sd,60000.);
  for(int y=0;y<2;y++)for(int x=0;x<2;x++){ vec2 o=vec2(x,y); vec2 uv=(b+o+.5)/uCloudRes; float zz=texture2D(tInfo,uv).g;
    float w=mix(1.-f.x,f.x,o.x)*mix(1.-f.y,f.y,o.y)*exp(-abs(log(zz/ref))*7.)+1e-5; C+=texture2D(tCloud,uv)*w; W+=w; }
  C/=W;
  if(raw>=1.){
    float tO=rd.y<-.0005?(-430.-uCam.y)/rd.y:1e9;
    if(tO<30000.&&C.a>.004){ col=ocean(rd,tO); sd=tO; }
    else { col=celestial(rd,C.a); sd=-1.; }
  } else col=texture2D(tScene,vUv).rgb;
  if(sd>0.){
    float hb=.0021; float y0=uCam.y+120.; float dy=rd.y;
    float od=uFogDen*sd*(.42+.9*exp(-hb*max(y0,0.))*(abs(dy*sd*hb)>1e-3?(1.-exp(-clamp(dy*sd*hb,-6.,20.)))/(dy*sd*hb):1.));
    float fa=1.-exp(-od);
    col=mix(col,fogColor(rd),fa);
  }
  col=col*C.a+C.rgb;
  col+=uFlash.rgb*uFlash.w;
  gl_FragColor=vec4(min(col,vec3(60.)),1.);
}`;

const DOWN_FS = /* glsl */ `
varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uTx; uniform float uFirst;
vec3 S(vec2 o){ return texture2D(tMap,vUv+o*uTx).rgb; }
vec3 K(vec3 c){ return uFirst>.5? c/(1.+max(c.r,max(c.g,c.b))*.35):c; }
void main(){
  vec3 a=S(vec2(-2,2)),b=S(vec2(0,2)),c=S(vec2(2,2)),d=S(vec2(-2,0)),e=S(vec2(0)),f=S(vec2(2,0)),g=S(vec2(-2,-2)),h=S(vec2(0,-2)),i=S(vec2(2,-2));
  vec3 j=S(vec2(-1,1)),k=S(vec2(1,1)),l=S(vec2(-1,-1)),m=S(vec2(1,-1));
  vec3 r=K((j+k+l+m)*.25)*.5+K((a+b+d+e)*.25)*.125+K((b+c+e+f)*.25)*.125+K((d+e+g+h)*.25)*.125+K((e+f+h+i)*.25)*.125;
  if(uFirst>.5){ float l=max(r.r,max(r.g,r.b)); r*=smoothstep(.55,2.2,l); }
  gl_FragColor=vec4(max(r,0.),1.);
}`;
const UP_FS = /* glsl */ `
varying vec2 vUv; uniform sampler2D tMap, tAdd; uniform vec2 uTx; uniform float uK;
void main(){ vec3 r=vec3(0.);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ float w=(x==0?2.:1.)*(y==0?2.:1.)/16.; r+=texture2D(tMap,vUv+vec2(x,y)*uTx).rgb*w; }
  gl_FragColor=vec4(r*uK+texture2D(tAdd,vUv).rgb,1.); }`;

const RAYS_FS = /* glsl */ `
varying vec2 vUv; uniform sampler2D tScene, tDepth, tCloud; uniform vec2 uSun; uniform float uOn;
void main(){ vec3 acc=vec3(0.); if(uOn<.01){gl_FragColor=vec4(0.);return;}
  vec2 d=(uSun-vUv)/40.*.92; float j=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584)))); vec2 p=vUv+d*j; float w=1.;
  for(int i=0;i<40;i++){ float m=step(1.,texture2D(tDepth,p).r)*texture2D(tCloud,p).a; vec2 e=smoothstep(vec2(0.),vec2(.04),p)*smoothstep(vec2(1.),vec2(.96),p);
    vec3 c=texture2D(tScene,p).rgb; acc+=min(c,vec3(5.))*m*w*e.x*e.y; w*=.962; p+=d; }
  float r=length((vUv-uSun)*vec2(1.6,1.)); gl_FragColor=vec4(acc/40.*uOn*smoothstep(1.3,.0,r),1.); }`;

const FINAL_FS = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tMap, tBloom, tRays;
uniform vec2 uRes, uSun; uniform vec3 uFlareCol;
uniform float uTime, uExposure, uBloom, uRadial, uHurt, uFade, uWhite, uChroma, uSat, uFocus, uBars, uFlareOn;
uniform vec4 uWaves[4]; // 屏幕 xy，半径，强度
vec3 aces(vec3 x){ const mat3 a=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777); const mat3 b=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
  x=a*x; vec3 p=x*(x+.0245786)-.000090537, q=x*(.983729*x+.4329510)+.238081; return clamp(b*(p/q),0.,1.); }
float h12(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
void main(){
  vec2 uv=vUv; float asp=uRes.x/uRes.y; float ringLight=0.;
  for(int i=0;i<4;i++){ if(uWaves[i].w<=0.) continue; vec2 d=(uv-uWaves[i].xy)*vec2(asp,1.); float r=length(d)+1e-4; float x=(r-uWaves[i].z)/(.03+uWaves[i].z*.13);
    float k=exp(-x*x)*uWaves[i].w; uv-=d/r/vec2(asp,1.)*k*.055; ringLight+=k*.12; }
  vec2 c=uv-.5; float r2=dot(c,c);
  vec3 col;
  float ch=uChroma*(.35+r2*3.);
  if(uRadial>.01){ col=vec3(0.); float j=h12(gl_FragCoord.xy+fract(uTime)*60.); for(int i=0;i<9;i++){ float s=(float(i)+j)/9.*uRadial*.095*smoothstep(.02,.42,r2); vec2 q=.5+c*(1.-s); col+=vec3(texture2D(tMap,q+c*ch*.012).r,texture2D(tMap,q).g,texture2D(tMap,q-c*ch*.012).b); } col/=9.; }
  else col=vec3(texture2D(tMap,uv+c*ch*.012).r,texture2D(tMap,uv).g,texture2D(tMap,uv-c*ch*.012).b);
  col+=texture2D(tBloom,uv).rgb*uBloom + texture2D(tRays,uv).rgb + ringLight*vec3(1.,.9,.8);
  // 镜头光晕
  if(uFlareOn>.01){ vec2 s=uSun-.5; vec3 fl=vec3(0.);
    for(int i=0;i<5;i++){ float k=-.45-float(i)*.38; vec2 g=(uv-.5-s*k)*vec2(asp,1.); float R=.03+.028*float(i*i)*.6; float d=length(g); fl+=mix(vec3(1.,.5,.25),vec3(.3,.7,1.),float(i)/4.)*(smoothstep(R,R*.82,d)*.035+exp(-abs(d-R)*90.)*.03); }
    vec2 a=(uv-uSun)*vec2(asp,1.); fl+=vec3(1.,.65,.4)*exp(-abs(a.y)*190.)*exp(-abs(a.x)*2.6)*.3; col+=fl*uFlareCol*uFlareOn; }
  col*=uExposure;
  col=aces(col);
  float l=dot(col,vec3(.2126,.7152,.0722));
  col=mix(vec3(l),col,uSat);
  col=mix(col,col*mix(vec3(.93,.98,1.1),vec3(1.05,1.01,.94),smoothstep(.08,.7,l)),.75); // 冷影暖光
  col=pow(col,vec3(1./2.2));
  col=mix(col,smoothstep(0.,1.,col),.18);
  float vig=smoothstep(.85,.18,r2*(1.+uFocus*1.4)); col*=mix(.62,1.,vig);
  col=mix(col,vec3(.85,.05,.12)*(.3+l),uHurt*smoothstep(.08,.42,r2));
  col+=(h12(gl_FragCoord.xy+fract(uTime*7.)*91.)-.5)*.022;
  col=mix(col,vec3(1.,.985,.95),uWhite);
  col*=1.-uFade;
  float bar=uBars*.105; if(vUv.y<bar||vUv.y>1.-bar) col=vec3(0.);
  gl_FragColor=vec4(col,1.);
}`;

export const QUALITY = {
  low: { name: '流畅', scale: 0.7, msaa: 0, cloud: 0.33, steps: 44, shadow: 2048, veg: 0.45, bloom: 5 },
  medium: { name: '均衡', scale: 0.85, msaa: 2, cloud: 0.42, steps: 64, shadow: 3072, veg: 0.75, bloom: 6 },
  high: { name: '极致', scale: 1, msaa: 4, cloud: 0.5, steps: 92, shadow: 4096, veg: 1, bloom: 6 },
};

export class Pipeline {
  constructor(renderer, tex) {
    this.r = renderer;
    this.tex = tex;
    this.q = QUALITY.high;
    this.dyn = 1; // 动态分辨率
    this.size = new THREE.Vector2(1, 1);
    this.quad = new FullScreenQuad();
    this.frame = 0;
    this.prevPV = new THREE.Matrix4();
    this.pv = new THREE.Matrix4();
    this.hist = false;
    const cam = { uInvPV: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() }, uNF: { value: new THREE.Vector2() }, tDepth: { value: null } };
    this.cam = cam;
    const mk = (fs, uniforms, o = {}) => new THREE.ShaderMaterial({ vertexShader: o.glslVersion ? VS.replace('varying', 'out') : VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, ...o });
    this.mCloud = mk(CLOUD_FS, { ...cam, ...SKY_UNIFORMS(), ...pickG('uShock'), uNoise3: { value: tex.noise3 }, uWeather: { value: tex.weather }, tHist: { value: null }, uPrevPV: { value: this.prevPV }, uFrame: { value: 0 }, uHist: { value: 0 }, uSteps: { value: 90 }, uRes: { value: new THREE.Vector2() } }, { glslVersion: THREE.GLSL3 });
    this.mComp = mk(COMP_FS, { ...cam, ...SKY_UNIFORMS(), ...pickG('uShock'), uWeather: { value: tex.weather }, tScene: { value: null }, tCloud: { value: null }, tInfo: { value: null }, uCloudRes: { value: new THREE.Vector2() }, uFlash: { value: new THREE.Vector4() } });
    this.mDown = mk(DOWN_FS, { tMap: { value: null }, uTx: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.mUp = mk(UP_FS, { tMap: { value: null }, tAdd: { value: null }, uTx: { value: new THREE.Vector2() }, uK: { value: 1 } });
    this.mRays = mk(RAYS_FS, { tScene: { value: null }, tDepth: cam.tDepth, tCloud: { value: null }, uSun: { value: new THREE.Vector2() }, uOn: { value: 0 } });
    this.mFinal = mk(FINAL_FS, {
      tMap: { value: null }, tBloom: { value: null }, tRays: { value: null }, uRes: { value: new THREE.Vector2() }, uSun: { value: new THREE.Vector2() }, uFlareCol: { value: new THREE.Vector3(1, 1, 1) },
      uTime: G.uTime, uExposure: { value: 1 }, uBloom: { value: 0.16 }, uRadial: { value: 0 }, uHurt: { value: 0 }, uFade: { value: 1 }, uWhite: { value: 0 }, uChroma: { value: 0.3 }, uSat: { value: 1.08 }, uFocus: { value: 0 }, uBars: { value: 0 }, uFlareOn: { value: 0 },
      uWaves: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
    });
    this.fx = this.mFinal.uniforms;
    this.flash = this.mComp.uniforms.uFlash.value;
    this.waves = [];
    this.v = new THREE.Vector3();
  }

  setQuality(k) {
    this.q = QUALITY[k] || QUALITY.high;
    this.build();
  }

  resize(w, h, dpr) {
    this.css = [w, h, dpr];
    this.r.setPixelRatio(1);
    this.r.setSize(Math.round(w * Math.min(dpr, 2)), Math.round(h * Math.min(dpr, 2)), false);
    this.build();
  }

  build() {
    if (!this.css) return;
    for (const t of this.rts || []) t.dispose();
    const [cw, ch, dpr] = this.css;
    // 内部渲染分辨率上限约 2560×1600，避免 4K 屏把填充率拖垮
    let k = Math.min(dpr, 2) * this.q.scale * this.dyn;
    k = Math.min(k, Math.sqrt((2560 * 1600) / (cw * ch)));
    const w = Math.max(64, Math.round(cw * k)), h = Math.max(64, Math.round(ch * k));
    this.size.set(w, h);
    const H = THREE.HalfFloatType;
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.rtScene = new THREE.WebGLRenderTarget(w, h, { type: H, samples: this.q.msaa, depthTexture: depth });
    this.rtComp = new THREE.WebGLRenderTarget(w, h, { type: H, depthBuffer: false });
    const xw = Math.round(w * this.q.cloud), xh = Math.round(h * this.q.cloud);
    const mkC = () => new THREE.WebGLRenderTarget(xw, xh, { type: H, count: 2, depthBuffer: false });
    this.rtCloud = [mkC(), mkC()];
    this.rtCloud.forEach((r) => (r.textures[1].minFilter = r.textures[1].magFilter = THREE.NearestFilter));
    this.mCloud.uniforms.uSteps.value = this.q.steps;
    this.mComp.uniforms.uCloudRes.value.set(xw, xh);
    this.rtRays = new THREE.WebGLRenderTarget(w >> 2, h >> 2, { type: H, depthBuffer: false });
    this.down = []; this.up = [];
    for (let i = 0, a = w >> 1, b = h >> 1; i < this.q.bloom; i++, a = Math.max(2, a >> 1), b = Math.max(2, b >> 1)) {
      this.down.push(new THREE.WebGLRenderTarget(a, b, { type: H, depthBuffer: false }));
      this.up.push(new THREE.WebGLRenderTarget(a, b, { type: H, depthBuffer: false }));
    }
    this.rts = [this.rtScene, this.rtComp, ...this.rtCloud, this.rtRays, ...this.down, ...this.up];
    this.hist = false;
  }

  pass(mat, rt) {
    this.quad.material = mat;
    this.r.setRenderTarget(rt);
    this.quad.render(this.r);
  }

  /** 屏幕空间冲击波（折射 + 亮环） */
  wave(pos, speed, life, strength) {
    this.waves.push({ pos: pos.clone(), r: 0, speed, life, t: 0, strength });
    if (this.waves.length > 4) this.waves.shift();
  }

  update(dt, camera) {
    this.waves = this.waves.filter((w) => (w.t += dt) < w.life);
    const u = this.fx.uWaves.value;
    for (let i = 0; i < 4; i++) {
      const w = this.waves[i];
      if (!w) { u[i].w = 0; continue; }
      const p = this.v.copy(w.pos).project(camera);
      const d = camera.position.distanceTo(w.pos);
      const R = (w.speed * w.t) / Math.max(d, 4) / (2 * Math.tan((camera.fov * Math.PI) / 360));
      const f = 1 - w.t / w.life;
      u[i].set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, R, p.z > 1 ? 0 : w.strength * f * f);
    }
  }

  render(scene, fxScene, camera, out = null) {
    const r = this.r, c = this.cam;
    camera.updateMatrixWorld();
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    c.uInvPV.value.copy(this.pv).invert();
    c.uCam.value.setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldDirection(c.uFwd.value);
    c.uNF.value.set(camera.near, camera.far);
    c.tDepth.value = this.rtScene.depthTexture;

    r.setRenderTarget(this.rtScene);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(scene, camera);

    const cur = this.rtCloud[this.frame & 1], prev = this.rtCloud[(this.frame + 1) & 1];
    const cu = this.mCloud.uniforms;
    cu.tHist.value = prev.textures[0];
    cu.uHist.value = this.hist ? 1 : 0;
    cu.uFrame.value = this.frame % 64;
    this.pass(this.mCloud, cur);
    this.prevPV.copy(this.pv);
    this.hist = true;

    const m = this.mComp.uniforms;
    m.tScene.value = this.rtScene.texture;
    m.tCloud.value = cur.textures[0];
    m.tInfo.value = cur.textures[1];
    this.pass(this.mComp, this.rtComp);

    // 太阳屏幕位置
    const s = this.v.copy(G.uSunDir.value).multiplyScalar(1000).add(c.uCam.value).project(camera);
    const front = c.uFwd.value.dot(G.uSunDir.value);
    const sx = s.x * 0.5 + 0.5, sy = s.y * 0.5 + 0.5;
    const ru = this.mRays.uniforms;
    ru.tScene.value = this.rtComp.texture;
    ru.tCloud.value = cur.textures[0];
    ru.uSun.value.set(sx, sy);
    ru.uOn.value = Math.max(0, Math.min(1, (front - 0.35) * 2.5)) * (0.16 + G.uCorona.value * 0.2);
    this.pass(this.mRays, this.rtRays);

    // 透明特效：与场景深度手动比较，天然支持软粒子
    r.setRenderTarget(this.rtComp);
    const ac = r.autoClear;
    r.autoClear = false;
    r.render(fxScene, camera);
    r.autoClear = ac;

    // 泛光
    const d = this.mDown.uniforms, up = this.mUp.uniforms, n = this.down.length;
    let src = this.rtComp;
    for (let i = 0; i < n; i++) {
      d.tMap.value = src.texture;
      d.uTx.value.set(1 / src.width, 1 / src.height);
      d.uFirst.value = i === 0 ? 1 : 0;
      this.pass(this.mDown, this.down[i]);
      src = this.down[i];
    }
    for (let i = n - 2; i >= 0; i--) {
      const s2 = i === n - 2 ? this.down[n - 1] : this.up[i + 1];
      up.tMap.value = s2.texture;
      up.tAdd.value = this.down[i].texture;
      up.uTx.value.set(1 / s2.width, 1 / s2.height);
      up.uK.value = 0.92;
      this.pass(this.mUp, this.up[i]);
    }
    const f = this.fx;
    f.tMap.value = this.rtComp.texture;
    f.tBloom.value = this.up[0].texture;
    f.tRays.value = this.rtRays.texture;
    r.getDrawingBufferSize(f.uRes.value);
    f.uSun.value.set(sx, sy);
    this.pass(this.mFinal, out);
    this.frame++;
  }
}
