import { pickG } from './globals.js';

export const HASH = /* glsl */ `
float hash11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float hash12(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 hash22(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
vec3 hash33(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx);}
`;

/** 带周期的噪声，用来烘焙可无缝平铺的贴图 */
export const TILE_NOISE = /* glsl */ `
${HASH}
float gn(vec2 p, vec2 per){ vec2 i=floor(p),f=fract(p); vec2 u=f*f*f*(f*(f*6.-15.)+10.);
  #define GR(o) dot(hash22(mod(i+o,per)+.5)*2.-1., f-o)
  return mix(mix(GR(vec2(0,0)),GR(vec2(1,0)),u.x),mix(GR(vec2(0,1)),GR(vec2(1,1)),u.x),u.y)*1.4; }
float fbmT(vec2 p, vec2 per, int o){ float a=.5,s=0.; for(int i=0;i<o;i++){ s+=a*gn(p,per); p*=2.; per*=2.; a*=.5; } return s; }
vec2 voroT(vec2 p, vec2 per){ vec2 i=floor(p),f=fract(p); float a=8.,b=8.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y); vec2 r=o+hash22(mod(i+o,per)+7.)-f; float d=dot(r,r);
    if(d<a){b=a;a=d;}else if(d<b)b=d; } return sqrt(vec2(a,b)); }
float worT3(vec3 p, float per){ vec3 i=floor(p),f=fract(p); float a=1.;
  for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec3 o=vec3(x,y,z); vec3 r=o+hash33(mod(i+o,per)+3.)-f; a=min(a,dot(r,r)); } return 1.-sqrt(a); }
float gn3(vec3 p, float per){ vec3 i=floor(p),f=fract(p); vec3 u=f*f*f*(f*(f*6.-15.)+10.);
  #define G3(o) dot(hash33(mod(i+o,per)+11.)*2.-1., f-o)
  return mix(mix(mix(G3(vec3(0,0,0)),G3(vec3(1,0,0)),u.x),mix(G3(vec3(0,1,0)),G3(vec3(1,1,0)),u.x),u.y),
             mix(mix(G3(vec3(0,0,1)),G3(vec3(1,0,1)),u.x),mix(G3(vec3(0,1,1)),G3(vec3(1,1,1)),u.x),u.y),u.z); }
float fbmT3(vec3 p,float per,int o){ float a=.5,s=0.; for(int i=0;i<o;i++){ s+=a*gn3(p,per); p*=2.; per*=2.; a*=.5; } return s; }
`;

export const SKY_UNIFORMS = () =>
  pickG('uTime', 'uSunDir', 'uSunCol', 'uZenith', 'uHorizon', 'uGround', 'uGlow', 'uFogCol', 'uStars', 'uEclipse', 'uCorona', 'uSunDisk', 'uAurora', 'uCloudLit', 'uCloudDark', 'uFogDen');

export const SKY_GLSL = /* glsl */ `
uniform float uTime, uStars, uEclipse, uCorona, uSunDisk, uAurora, uFogDen;
uniform vec3 uSunDir, uSunCol, uZenith, uHorizon, uGround, uGlow, uFogCol, uCloudLit, uCloudDark;
${HASH}
/** 天空底色（无天体），也用作雾的颜色来源 */
vec3 skyBase(vec3 rd){
  float y = rd.y;
  float mu = max(dot(rd,uSunDir),0.);
  float h = exp(-max(y,0.)*4.2);
  float h2 = exp(-max(y,0.)*13.);
  vec3 c = mix(uZenith, uHorizon, h*.62);
  c = mix(c, uHorizon*1.12, h2*.6);
  c = mix(c, uGround, smoothstep(0.,-.35,y));
  c += uGlow*(pow(mu,5.)*.22*(.35+h) + pow(mu,40.)*.4 + pow(mu,300.)*.6);
  c += uHorizon*vec3(1.,.55,.6)*pow(1.-abs(y),10.)*.16*(1.-mu);
  return c;
}
vec3 fogColor(vec3 rd){
  float mu = max(dot(rd,uSunDir),0.);
  return mix(uFogCol, skyBase(normalize(vec3(rd.x,max(rd.y,.015),rd.z))), .5) + uGlow*(pow(mu,8.)*.3);
}
`;

/** 天体：太阳、日蚀日冕、星空、碎月、星环、极光、卷云 */
export const CELESTIAL_GLSL = /* glsl */ `
uniform sampler2D uWeather;
mat2 rot2(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float starLayer(vec3 d,float k){ vec3 p=d*k; vec3 i=floor(p); vec3 h=hash33(i); vec3 q=fract(p)-.5-(h-.5)*.6;
  float r=length(q); float m=step(.93,h.x); return m*smoothstep(.09,.0,r)*(0.4+1.6*h.y*h.y)*(0.75+.25*sin(uTime*(2.+h.z*4.)+h.x*50.)); }
vec3 celestial(vec3 rd, float T){
  vec3 c = skyBase(rd);
  float up = smoothstep(-.02,.12,rd.y);
  // 星空与星云
  if(uStars>.01){
    float neb = texture2D(uWeather, rd.xz/(1.2+abs(rd.y))*.35+.2).r;
    float band = exp(-pow(dot(rd,normalize(vec3(.3,.55,-.6))),2.)*9.);
    vec3 st = vec3(starLayer(rd,130.))*1.6 + vec3(.7,.85,1.2)*starLayer(rd.zxy,230.)*.9;
    st += band*(vec3(.24,.16,.5)*pow(neb,2.)*1.3 + vec3(.5,.2,.35)*pow(neb,5.)*1.4);
    c += st*uStars*up;
  }
  // 极光
  if(uAurora>.01 && rd.y>.02){
    vec3 a=vec3(0.);
    for(int i=0;i<9;i++){ float h=(.55+float(i)*.07)/ (rd.y+.12); vec2 p=rd.xz*h;
      float n=texture2D(uWeather,p*.10+vec2(uTime*.0016,uTime*.0009)).g; float r=exp(-abs(n-.5)*34.);
      a+=r*mix(vec3(.1,1.,.7),vec3(.85,.2,1.),float(i)/8.)*exp(-float(i)*.22); }
    c+=a*.17*uAurora*smoothstep(.02,.25,rd.y)*smoothstep(1.,.5,rd.y);
  }
  // 星环：横跨天穹的碎冰环
  vec3 rn = normalize(vec3(-.42,.62,.34));
  float rp = dot(rd,rn);
  float lat = asin(clamp(rp,-1.,1.));
  float ringBand = smoothstep(.0,.012,lat)*smoothstep(.155,.13,lat);
  float grain = texture2D(uWeather, vec2(lat*4.,.37)).r*.6 + texture2D(uWeather, vec2(lat*13.,.7)).g*.45+texture2D(uWeather, vec2(lat*47.,.2)).r*.22;
  float gap = smoothstep(.004,.009,abs(lat-.092))*smoothstep(.002,.005,abs(lat-.05));
  float dust = texture2D(uWeather, vec2(atan(rd.x,rd.z)*2.,lat*4.)).g;
  float ring = ringBand*gap*smoothstep(.25,1.05,grain)*(.45+.7*dust);
  c += (uCloudLit*.5+uGlow*.12)*ring*.8*smoothstep(-.03,.3,rd.y);
  // 碎月
  vec3 md = normalize(vec3(-.62,.40,-.52)); float mr=.115;
  vec3 mu_=normalize(cross(vec3(0,1,0),md)), mv=cross(md,mu_);
  vec2 q=vec2(dot(rd,mu_),dot(rd,mv))/mr;
  if(dot(rd,md)>0. && length(q)<4.){
    float n1=texture2D(uWeather,q*.11+.3).r, n2=texture2D(uWeather,q*.4+.1).g;
    float crack = q.x*.72+q.y*.5 - .5 + (n2-.5)*.5;           // 裂口：一侧崩离
    vec2 qs = crack>0. ? q-vec2(.16,.12) : q;
    float r=length(qs);
    float edge=smoothstep(1.,.985,r)*smoothstep(.0,.03,abs(crack)-.028);
    if(edge>0.){
      vec3 nn=vec3(qs,sqrt(max(1.-r*r,0.)));
      vec3 wn=normalize(mu_*nn.x+mv*nn.y-md*nn.z + (n2-.5)*.5*mu_ + (n1-.5)*.5*mv);
      float l=max(dot(wn,normalize(uSunDir+vec3(-.2,.75,.25))),0.);
      vec3 mc=mix(vec3(.62,.56,.6),vec3(1.,.93,.86),n2)*mix(.6,1.1,n1);
      vec3 lit=mc*l*(uCloudLit*.95+.02);
      c=mix(c, c*.55+lit*.95, edge*.95);
    }
    // 崩落的碎块
    vec2 g=(q-vec2(1.5,1.05))*rot2(-.62); vec2 cell=floor(g*vec2(3.4,5.)); vec2 h=hash22(cell+9.);
    vec2 fr=fract(g*vec2(3.4,5.))-.5-(h-.5)*.5; float sz=.04+.24*h.x*h.x*exp(-g.x*.6);
    float frag=smoothstep(sz,sz-.05,length(fr*vec2(.8,1.))*(1.+.35*sin(atan(fr.y,fr.x)*3.+h.y*9.)))*smoothstep(1.1,.2,abs(g.y))*step(-1.,g.x)*smoothstep(2.6,.6,g.x);
    c=mix(c,c*.6+uCloudLit*.5*(.5+.8*(fr.y+.3)),frag*.85);
  }
  // 太阳 / 日全食
  float cs=dot(rd,uSunDir); vec3 su=normalize(cross(vec3(0,1,0),uSunDir)), sv=cross(uSunDir,su);
  vec2 s=vec2(dot(rd,su),dot(rd,sv)); float sr=length(s); float R=mix(.028,.075,uCorona);
  if(cs>0.){
    float moon = smoothstep(R*1.02,R*.985,length(s-vec2(1.,.55)*R*2.3*(1.-uEclipse)));
    float disk = smoothstep(R,R*.93,sr);
    c += uSunCol*disk*6.*uSunDisk*(1.-moon);
    float a=atan(s.y,s.x);
    float fil=texture2D(uWeather,vec2(a*.35+.5,.1+sr*.4-uTime*.0012)).r*.6+texture2D(uWeather,vec2(a*1.1,.6+sr*1.2-uTime*.003)).g*.7;
    float cor=exp(-max(sr-R,0.)*13.)*pow(fil,2.6)*2.4 + exp(-abs(sr-R)*150.)*1.8;
    vec3 cc=mix(vec3(1.,.32,.22),vec3(.86,.88,1.),smoothstep(R*2.8,R,sr));
    c = mix(c, vec3(.006,.003,.009), moon*max(uCorona,uEclipse)*step(.001,uEclipse));
    c += cc*cor*uCorona*(1.-moon)*2.0;
    float bead=exp(-length(s-vec2(-.82,-.45)*R)*90.)*smoothstep(.75,.97,uEclipse)*(1.-smoothstep(.985,1.,uEclipse)); // 贝利珠
    c += vec3(1.,.9,.75)*bead*16.;
  }
  // 卷云
  if(rd.y>.01){
    vec2 p=rd.xz/(rd.y+.14); 
    float w1=texture2D(uWeather,p*vec2(.045,.13)*mat2(.8,.6,-.6,.8)+vec2(uTime*.0005,0.)).r;
    float w2=texture2D(uWeather,p*vec2(.16,.5)*mat2(.7,.7,-.7,.7)+vec2(uTime*.0009,0.)).g;
    float ci=smoothstep(.5,.95,w1*.72+w2*.42)*smoothstep(.02,.22,rd.y);
    float mu=max(cs,0.);
    ci*=1.-uEclipse*smoothstep(R*1.06,R*.96,sr)*step(0.,cs);
    c=mix(c, uCloudLit*(.75+1.1*pow(mu,6.))+uGlow*pow(mu,3.)*.35, ci*.55);
  }
  return c;
}`;
