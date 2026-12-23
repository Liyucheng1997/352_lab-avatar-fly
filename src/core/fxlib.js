import * as THREE from 'three';

/** 特效层没有深度缓冲，改为在着色器里与场景深度比较，顺带得到软粒子边缘 */
export const FX_DEPTH_U = { tSceneDepth: { value: null }, uFxRes: { value: new THREE.Vector2(1, 1) }, uFxNF: { value: new THREE.Vector2(1, 20000) } };
export const FX_DEPTH = /* glsl */ `
uniform sampler2D tSceneDepth; uniform vec2 uFxRes, uFxNF;
float softDepth(float z, float soft){ float d=texture2D(tSceneDepth,gl_FragCoord.xy/uFxRes).r; float sz=uFxNF.x*uFxNF.y/(uFxNF.y-d*(uFxNF.y-uFxNF.x)); if(d>=1.) sz=1e7; return clamp((sz-z)/soft,0.,1.); }
`;
