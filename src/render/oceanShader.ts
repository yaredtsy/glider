import { Color, UniformsLib, UniformsUtils, Vector3, Vector4 } from 'three'
import { NUM_WAVES } from '../sim/waves'
import { SKY_GRADIENT_GLSL } from './skyShader'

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
uniform vec3 uDeepColor;
uniform vec3 uShallowColor;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyZenith;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uFoam;
uniform float uSunSpec;
varying vec2 vX0;
varying vec3 vWorldPos;
#include <fog_pars_fragment>

void main() {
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
    },
  ])
}
