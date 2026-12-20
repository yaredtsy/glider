import { Color, UniformsLib, UniformsUtils, Vector3 } from 'three'
import { uwConfig } from './underwaterConfig'

/** Extra uniforms for the ocean's under-side; merged into the ocean's own (shared) uniform object. */
export function addCeilingUniforms(u: Record<string, { value: unknown }>) {
  u.uCeilBright = { value: new Color(uwConfig.ceilingBright) }
  u.uCeilDark = { value: new Color(uwConfig.ceilingDark) }
  u.uRipple = { value: 1 }
}

/**
 * The ocean seen from below: the surface material is double sided and its fragment shader switches to this for back faces
 * (`!gl_FrontFacing`), so there is no camera-depth test that could disagree with the rendered waves (the old material swap
 * let the camera see straight through the surface near it). A bright "Snell window" straight up that falls to a dark ring at
 * the critical angle, with a drifting caustic-like ripple pattern. Fogged like everything else under water.
 */
export const ceilingGlsl = /* glsl */ `
uniform vec3 uCeilBright;
uniform vec3 uCeilDark;
uniform float uRipple;
/** colour of the water surface seen from below, at world point wp whose x0 (undisplaced xz) is x0 */
vec3 ceilingShade(vec3 wp, vec2 x0, float time) {
  vec3 V = normalize(cameraPosition - wp);   // surface -> camera (points down)
  float up = clamp(-V.y, 0.0, 1.0);          // 1 = looking straight up at this patch
  float win = smoothstep(0.52, 0.78, up);    // Snell window: 48.6 degrees from the vertical
  float t = time * uRipple;
  vec2 p = x0 * 0.32;
  float a = sin(p.x * 1.7 + t * 0.9 + sin(p.y * 1.3 + t * 0.6) * 1.5);
  float b = sin(p.y * 1.9 - t * 0.7 + sin(p.x * 1.1 - t * 0.5) * 1.5);
  float r = pow(1.0 - abs(a * b), 3.0);
  float fine = 0.5 + 0.5 * sin(x0.x * 2.9 + t * 1.6 + sin(x0.y * 2.1 - t) * 2.0);
  return mix(uCeilDark * (0.75 + 0.5 * r), uCeilBright * (0.8 + 0.35 * r + 0.15 * fine), win);
}
`

// ------------------------------------------------------------------------------------------------------------------
// sea floor
// ------------------------------------------------------------------------------------------------------------------

/** GLSL port of src/sim/seabed.ts seabedHeightAt (keep the two in step). */
const SEABED_GLSL = /* glsl */ `
uniform float uBedDepth;
uniform float uBedRelief;
float bedH(vec2 q) {
  float h =
    0.5 * sin(q.x * 0.011 + 1.3) * cos(q.y * 0.009 - 0.4) +
    0.3 * sin((q.x * 0.6 + q.y * 0.8) * 0.027 + 2.1) +
    0.15 * sin((q.x * -0.7 + q.y * 0.7) * 0.061 + 0.7) +
    0.05 * sin(q.x * 0.19 + sin(q.y * 0.13) * 2.0);
  return -uBedDepth + uBedRelief * h;
}
`

export const floorVertexShader = /* glsl */ `
${SEABED_GLSL}
varying vec3 vW;
varying vec3 vN;
#include <fog_pars_vertex>
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec2 q = w.xz;
  float e = 0.75;
  float h = bedH(q);
  vN = normalize(vec3(bedH(q - vec2(e, 0.0)) - bedH(q + vec2(e, 0.0)), 2.0 * e, bedH(q - vec2(0.0, e)) - bedH(q + vec2(0.0, e))));
  vW = vec3(q.x, h, q.y);
  vec4 mvPosition = viewMatrix * vec4(vW, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

export const floorFragmentShader = /* glsl */ `
uniform vec3 uSand;
uniform vec3 uSandDark;
uniform vec3 uSunDir;
uniform float uTime;
varying vec3 vW;
varying vec3 vN;
#include <fog_pars_fragment>

void main() {
  vec3 N = normalize(vN);
  // sand ripples (cheap): fine sine ridges perpendicular to a slowly turning current, plus broad colour patches
  float rip = 0.5 + 0.5 * sin(dot(vW.xz, vec2(0.83, 0.56)) * 2.6 + sin(vW.x * 0.21 + vW.z * 0.17) * 3.0);
  float blotch = 0.5 + 0.5 * sin(vW.x * 0.045 + 1.0) * sin(vW.z * 0.052 - 0.5);
  vec3 col = mix(uSandDark, uSand, 0.35 + 0.4 * blotch + 0.25 * rip);
  float diff = 0.45 + 0.55 * max(dot(N, normalize(uSunDir)), 0.0);
  // caustics: the rippled surface focuses the sun into drifting bright lines on the bottom
  float a = sin(vW.x * 0.55 + uTime * 0.8 + sin(vW.z * 0.41 + uTime * 0.5) * 1.6);
  float b = sin(vW.z * 0.63 - uTime * 0.7 + sin(vW.x * 0.37 - uTime * 0.4) * 1.6);
  float c = pow(1.0 - abs(a * b), 4.0);
  col *= diff * (0.8 + 0.7 * c);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

export function createFloorUniforms() {
  return UniformsUtils.merge([
    UniformsLib.fog,
    {
      uBedDepth: { value: 32 },
      uBedRelief: { value: 7 },
      uSand: { value: new Color(uwConfig.floor.sand) },
      uSandDark: { value: new Color(uwConfig.floor.sandDark) },
      uSunDir: { value: new Vector3(0, 1, 0) },
      uTime: { value: 0 },
    },
  ])
}

// ------------------------------------------------------------------------------------------------------------------
// drifting motes (marine snow / bubbles) in a wrapped box around the camera
// ------------------------------------------------------------------------------------------------------------------

export const moteVertexShader = /* glsl */ `
attribute vec3 aSeed;
uniform vec3 uCam;
uniform float uBox;
uniform float uTime;
uniform float uPx;
varying float vA;
void main() {
  vec3 drift = vec3(0.15 * sin(uTime * 0.3 + aSeed.x * 20.0), 0.35 + 0.25 * aSeed.y, 0.12 * cos(uTime * 0.27 + aSeed.z * 20.0));
  vec3 rel = fract(aSeed - uCam / uBox + drift * uTime / uBox) - 0.5;
  vec3 wp = uCam + rel * uBox;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = max(-mv.z, 0.5);
  gl_PointSize = clamp((0.05 + 0.06 * aSeed.y) * uPx / d, 1.0, 7.0);
  // fade near the box faces (the wrap) and in the distance
  vec3 e = abs(rel) * 2.0;
  vA = (1.0 - smoothstep(0.7, 1.0, max(e.x, max(e.y, e.z)))) * (1.0 - smoothstep(0.6 * uBox, 0.5 * uBox * 1.7, d));
}
`

export const moteFragmentShader = /* glsl */ `
uniform vec3 uColor;
uniform float uAmt;
varying float vA;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float m = 1.0 - smoothstep(0.25, 0.5, length(c));
  gl_FragColor = vec4(uColor, m * vA * uAmt * 0.55);
}
`
