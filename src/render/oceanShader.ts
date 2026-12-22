import { Color, UniformsLib, UniformsUtils, Vector3, Vector4 } from 'three'
import { NUM_WAVES } from '../sim/waves'
import { SKY_GRADIENT_GLSL } from './skyShader'
import { ceilingGlsl } from './underwaterShader'

/**
 * Gerstner wave GLSL, identical math to src/sim/waves.ts:
 *   θ = k·(D·x0) − ω t ; p = (x0 − Dx A sinθ, A cosθ, z0 − Dz A sinθ)
 * uWaveA[i] = (dx, dz, k, omega), uWaveB[i].x = amplitude (already * seaState)
 */
const WAVE_COMMON = /* glsl */ `
#define NUM_WAVES ${NUM_WAVES}
uniform float uTime;
uniform vec4 uWaveA[NUM_WAVES];
uniform vec4 uWaveB[NUM_WAVES];
`

export const oceanVertexShader = /* glsl */ `
${WAVE_COMMON}
varying vec2 vX0;
varying vec3 vWorldPos;
#include <fog_pars_vertex>

void main() {
  vec4 w0 = modelMatrix * vec4(position, 1.0);
  vec2 x0 = w0.xz;
  vec3 p = vec3(x0.x, 0.0, x0.y);
  for (int i = 0; i < NUM_WAVES; i++) {
    vec4 wa = uWaveA[i];
    float amp = uWaveB[i].x;
    float th = wa.z * dot(wa.xy, x0) - wa.w * uTime;
    float s = sin(th);
    p.xz -= wa.xy * amp * s;
    p.y += amp * cos(th);
  }
  vX0 = x0;
  vWorldPos = p;
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

export const oceanFragmentShader = /* glsl */ `
${WAVE_COMMON}
${SKY_GRADIENT_GLSL}
${ceilingGlsl}
uniform vec3 uDeepColor;
uniform vec3 uShallowColor;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyZenith;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uFoam;
uniform float uSunSpec;
uniform float uDetail;
uniform float uDetailScale;
uniform float uFlecks;
uniform float uSparkle;
uniform float uDetailOct;
varying vec2 vX0;
varying vec3 vWorldPos;
#include <fog_pars_fragment>

// hash that stays clean for large world coordinates (no sin of big arguments)
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
// value noise (x) and its derivative (yz)
vec3 noised(vec2 x) {
  vec2 p = floor(x);
  vec2 f = fract(x);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = hash12(p);
  float b = hash12(p + vec2(1.0, 0.0));
  float c = hash12(p + vec2(0.0, 1.0));
  float d = hash12(p + vec2(1.0, 1.0));
  float k = a - b - c + d;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * (vec2(b - a, c - a) + k * u.yx));
}

void main() {
  // seen from below (dive mode): the bright rippled ceiling
  if (!gl_FrontFacing) {
    gl_FragColor = vec4(ceilingShade(vWorldPos, vX0, uTime), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
    return;
  }
  // Analytic normal + crest pinch (Jacobian) from the same wave params.
  float xx = 0.0, zz = 0.0, xz = 0.0, sx = 0.0, sz = 0.0, h = 0.0;
  for (int i = 0; i < NUM_WAVES; i++) {
    vec4 wa = uWaveA[i];
    float amp = uWaveB[i].x;
    float ka = wa.z * amp;
    float th = wa.z * dot(wa.xy, vX0) - wa.w * uTime;
    float c = cos(th) * ka;
    float s = sin(th) * ka;
    xx += wa.x * wa.x * c;
    zz += wa.y * wa.y * c;
    xz += wa.x * wa.y * c;
    sx += wa.x * s;
    sz += wa.y * s;
    h += amp * cos(th);
  }
  vec3 dPdx = vec3(1.0 - xx, -sx, -xz);
  vec3 dPdz = vec3(-xz, -sz, 1.0 - zz);
  vec3 N = normalize(cross(dPdz, dPdx));
  float jac = (1.0 - xx) * (1.0 - zz) - xz * xz;

  vec3 toCam = cameraPosition - vWorldPos;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 1e-4);
  // Flatten the normal with distance to avoid shimmering from tiny waves.
  N = normalize(mix(N, vec3(0.0, 1.0, 0.0), smoothstep(120.0, 600.0, dist)));

  // Fine procedural ripples (normal-map-like): three octaves of gradient noise anchored to the water (so they ride the
  // waves) and drifting slowly; they stream past the camera at speed. Finer octaves fade out with distance (no shimmer).
  vec2 dq = vX0 * uDetailScale;
  vec2 flow = vec2(0.45, 0.2) * uTime;
  vec3 n1 = noised(dq * 0.9 + flow);
  float f1 = 1.0 - smoothstep(60.0, 380.0, dist);
  vec2 slope = n1.yz * 0.10 * f1;
  // finer octaves only when the quality level asks for them and the pixel is close enough to see them
  float f2 = 1.0 - smoothstep(30.0, 180.0, dist);
  if (uDetailOct > 1.5 && f2 > 0.0) slope += noised(dq * 2.3 - flow * 1.3 + 17.0).yz * 0.07 * f2;
  float f3 = 1.0 - smoothstep(14.0, 80.0, dist);
  if (uDetailOct > 2.5 && f3 > 0.0) slope += noised(dq * 5.7 + flow * 0.7 + 41.0).yz * 0.05 * f3;
  slope *= uDetailScale * uDetail;
  N = normalize(N + vec3(-slope.x, 0.0, -slope.y));

  vec3 L = normalize(uSunDir);
  float ndv = max(dot(N, V), 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);

  // Body color: deep -> shallow-ish by wave height, lit by sun
  float hMix = smoothstep(-1.4, 1.6, h);
  vec3 body = mix(uDeepColor, uShallowColor, hMix);
  body *= 0.55 + 0.45 * max(dot(N, L), 0.0);
  // cheap subsurface glow through thin crests facing the sun
  float sss = pow(max(dot(V, -L), 0.0), 3.0) * smoothstep(0.0, 1.4, h) * 0.35;
  body += uShallowColor * sss;

  // Sky reflection
  vec3 R = reflect(-V, N);
  R.y = max(R.y, 0.02);
  vec3 sky = skyGradient(R, uSkyHorizon, uSkyZenith); // same gradient as the skydome
  vec3 col = mix(body, sky, fres);

  // Sun glints
  float rl = max(dot(R, L), 0.0);
  float spec = pow(rl, 900.0) * 12.0 + pow(rl, 80.0) * 0.6;
  col += uSunColor * spec * uSunSpec * (0.3 + 0.7 * fres + 0.2);

  // Crest foam / lightening where the surface pinches
  float pinch = 1.0 - jac;
  float foam = smoothstep(0.22, 0.5, pinch);
  foam *= 0.7 + 0.3 * sin(vX0.x * 1.9 + uTime * 0.8) * sin(vX0.y * 2.3 - uTime * 0.6);
  col = mix(col, vec3(0.95, 0.98, 1.0), clamp(foam * uFoam, 0.0, 1.0));

  // foam flecks: small bright specks that pop in and out, denser near crests; and sun sparkle glints
  float fl = 0.6 * noised(dq * 2.1 + 3.0).x + 0.4 * noised(dq * 5.3 - 9.0 + flow * 0.5).x;
  float pulse = 0.55 + 0.45 * sin(uTime * 1.4 + fl * 40.0);
  float fleck = smoothstep(0.66, 0.8, fl) * pulse * (0.35 + 1.6 * clamp(pinch, 0.0, 0.6));
  fleck *= 1.0 - smoothstep(50.0, 260.0, dist);
  col = mix(col, vec3(0.96, 0.99, 1.0), clamp(fleck * uFlecks, 0.0, 0.85));
  float tw = step(0.965, hash12(floor(vX0 * 5.0 * uDetailScale) + floor(uTime * 2.5) * 13.7));
  float glint = tw * pow(rl, 10.0) * 3.0 * uSparkle * (1.0 - smoothstep(40.0, 240.0, dist));
  col += uSunColor * glint;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

export function createOceanUniforms() {
  const wa: Vector4[] = []
  const wb: Vector4[] = []
  for (let i = 0; i < NUM_WAVES; i++) {
    wa.push(new Vector4())
    wb.push(new Vector4())
  }
  return UniformsUtils.merge([
    UniformsLib.fog,
    {
      uTime: { value: 0 },
      uWaveA: { value: wa },
      uWaveB: { value: wb },
      uDeepColor: { value: new Color('#0a4f78') },
      uShallowColor: { value: new Color('#1fb5b0') },
      uSkyHorizon: { value: new Color('#bcd9ea') },
      uSkyZenith: { value: new Color('#3d7cc9') },
      uSunDir: { value: new Vector3(0, 1, 0) },
      uSunColor: { value: new Color('#fff2d6') },
      uFoam: { value: 0.6 },
      uSunSpec: { value: 1 },
      uDetail: { value: 1 },
      uDetailScale: { value: 1 },
      uFlecks: { value: 0.7 },
      uSparkle: { value: 1 },
      uDetailOct: { value: 3 },
    },
  ])
}
