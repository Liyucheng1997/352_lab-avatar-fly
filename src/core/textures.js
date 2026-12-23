import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { TILE_NOISE } from './glsl.js';

const VS = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;

function bake2D(renderer, size, body, opts = {}) {
  const rt = new THREE.WebGLRenderTarget(size, size, {
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    generateMipmaps: true, depthBuffer: false, anisotropy: 8, ...opts,
  });
  const m = new THREE.ShaderMaterial({
    vertexShader: VS, fragmentShader: `varying vec2 vUv;\n${TILE_NOISE}\n${body}`, depthTest: false, depthWrite: false,
  });
  const q = new FullScreenQuad(m);
  renderer.setRenderTarget(rt);
  q.render(renderer);
  renderer.setRenderTarget(null);
  m.dispose(); q.dispose();
  return rt.texture;
}
const nrm = (str) => `
void main(){ float e=1./1024.; float h=H(vUv), hx=H(vUv+vec2(e,0.)), hy=H(vUv+vec2(0.,e));
  vec3 n=normalize(vec3((h-hx)*${str},(h-hy)*${str},1.));
  gl_FragColor=vec4(n.xy*.5+.5, clamp(h,0.,1.), clamp(V(vUv),0.,1.)); }`;

/** 在 GPU 上烘焙全部贴图：岩石、草苔、鳞羽、天气图、3D 云噪声 */
export function bakeTextures(renderer) {
  const T = {};
  T.rock = bake2D(renderer, 1024, `
    float H(vec2 u){ vec2 w=u+.03*vec2(fbmT(u*4.,vec2(4.),3),fbmT(u*4.+2.,vec2(4.),3));
      float f=fbmT(u*4.,vec2(4.),7)*.5+.5; vec2 q2=w*vec2(1.,2.); vec2 v=voroT(q2*vec2(5.,3.)+.25*vec2(fbmT(u*10.,vec2(10.),3)),vec2(5.,6.)); float cr=smoothstep(.0,.10,v.y-v.x);
      float cr2=smoothstep(.02,.16,abs(fbmT(u*vec2(6.,14.),vec2(6.,14.),5)));
      float r=1.-abs(fbmT(u*8.,vec2(8.),6))*2.6; float st=fbmT(u*vec2(3.,26.),vec2(3.,26.),4)*.5+.5; return clamp(f*.42+r*.2+st*.22+cr*.07+cr2*.12,0.,1.); }
    float V(vec2 u){ return fbmT(u*3.+5.,vec2(3.),5)*.9+.5; } ${nrm('9.')}`);
  T.moss = bake2D(renderer, 1024, `
    float H(vec2 u){ float f=fbmT(u*vec2(64.),vec2(64.),3)*.5+.5; float t=1.-voroT(u*36.,vec2(36.)).x; float b=fbmT(u*7.,vec2(7.),4)*.5+.5; return clamp(f*.4+t*.4+b*.2,0.,1.); }
    float V(vec2 u){ return fbmT(u*4.+9.,vec2(4.),6)*.9+.5; } ${nrm('6.')}`);
  T.scale = bake2D(renderer, 1024, `
    float sc(vec2 p,vec2 per){ float h=0.; for(int k=0;k<2;k++){ vec2 q=p+vec2(k==0?0.:.5, k==0?0.:.5); vec2 i=floor(q); vec2 f=fract(q)-vec2(.5,.62);
        float d=length(f*vec2(1.,.78)); float s=smoothstep(.56,.36,d)*(1.-.55*fract(q).y)*(.8+.2*hash12(mod(i,per))); h=max(h,s);} return h; }
    float H(vec2 u){ return sc(u*vec2(26.,30.),vec2(26.,30.))*.85+(fbmT(u*50.,vec2(50.),3)*.5+.5)*.15; }
    float V(vec2 u){ return fbmT(u*5.,vec2(5.),5)*.9+.5; } ${nrm('5.')}`);
  T.weather = bake2D(renderer, 1024, `
    void main(){ float a=fbmT(vUv*4.,vec2(4.),7)*1.05+.5; float b=fbmT(vUv*9.+3.,vec2(9.),6)*1.05+.5;
      vec2 v=voroT(vUv*12.,vec2(12.)); gl_FragColor=vec4(clamp(a,0.,1.),clamp(b,0.,1.),1.-v.x,hash12(vUv*1024.)); }`);

  // 3D 云噪声
  const N = 96;
  const rt3 = new THREE.WebGL3DRenderTarget(N, N, N, { depthBuffer: false });
  rt3.texture.minFilter = rt3.texture.magFilter = THREE.LinearFilter;
  rt3.texture.wrapS = rt3.texture.wrapT = rt3.texture.wrapR = THREE.RepeatWrapping;
  const m = new THREE.ShaderMaterial({
    vertexShader: VS, depthTest: false, depthWrite: false, uniforms: { uZ: { value: 0 } },
    fragmentShader: `varying vec2 vUv; uniform float uZ; ${TILE_NOISE}
    void main(){ vec3 p=vec3(vUv,uZ);
      float pe=fbmT3(p*4.,4.,5)*1.1+.5; float w=worT3(p*5.,5.)*.6+worT3(p*10.,10.)*.28+worT3(p*20.,20.)*.12;
      float r=clamp((pe-(1.-w)*.55)/(1.-(1.-w)*.55)*.9+w*.28,0.,1.);
      float d=worT3(p*10.,10.)*.55+worT3(p*20.,20.)*.3+worT3(p*40.,40.)*.15;
      gl_FragColor=vec4(r,d,pe,1.); }`,
  });
  const q = new FullScreenQuad(m);
  for (let i = 0; i < N; i++) {
    m.uniforms.uZ.value = (i + 0.5) / N;
    renderer.setRenderTarget(rt3, i);
    q.render(renderer);
  }
  renderer.setRenderTarget(null);
  m.dispose(); q.dispose();
  T.noise3 = rt3.texture;
  return T;
}
