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
attribute vec2 aCorner;   // x: 0 head end / 1 tail end, y: -1 / +1 side
uniform vec3 uCam;
uniform vec3 uVel;        // velocity of the camera through the water
uniform vec2 uRes;
uniform float uBox;
uniform float uTime;
uniform float uPx;
uniform float uStreak;    // seconds of motion drawn as the streak
uniform float uMaxLen;    // m
uniform float uWidth;
varying float vA;
varying float vAlong;
varying float vAcross;
varying float vLen;
varying float vR;
void main() {
  vec3 drift = vec3(0.15 * sin(uTime * 0.3 + aSeed.x * 20.0), 0.35 + 0.25 * aSeed.y, 0.12 * cos(uTime * 0.27 + aSeed.z * 20.0));
  vec3 rel = fract(aSeed - uCam / uBox + drift * uTime / uBox) - 0.5;
  vec3 wp = uCam + rel * uBox;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  vA = 0.0;
  if (mv.z > -0.15) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  // the particle moves by -(camera velocity) + drift relative to the camera: its tail is where it was a moment ago
  vec3 tv = uVel - drift;
  float L = length(tv);
  vec3 wt = wp + tv / max(L, 1e-3) * min(L * uStreak, uMaxLen);
  vec4 vt = viewMatrix * vec4(wt, 1.0);
  vt.z = min(vt.z, -0.15);
  vec4 ch = projectionMatrix * mv;
  vec4 ct = projectionMatrix * vt;
  vec2 ph = ch.xy / ch.w * uRes * 0.5;
  vec2 pt = ct.xy / ct.w * uRes * 0.5;
  vec2 d = pt - ph;
  float len = length(d);
  vec2 dir = len > 1e-3 ? d / len : vec2(1.0, 0.0);
  float dist = -mv.z;
  float r = clamp((0.025 + 0.03 * aSeed.y) * uPx / dist, 0.5, 3.5) * uWidth;
  float e = aCorner.x * 2.0 - 1.0;
  vec2 pp = mix(ph, pt, aCorner.x) + dir * r * e + vec2(-dir.y, dir.x) * r * aCorner.y;
  float w = mix(ch.w, ct.w, aCorner.x);
  float z = mix(ch.z / ch.w, ct.z / ct.w, aCorner.x);
  gl_Position = vec4(pp / (uRes * 0.5) * w, z * w, w);
  vAlong = mix(-r, len + r, aCorner.x);
  vAcross = aCorner.y * r;
  vLen = len;
  vR = r;
  vec3 ed = abs(rel) * 2.0;
  vA = (1.0 - smoothstep(0.7, 1.0, max(ed.x, max(ed.y, ed.z)))) * (1.0 - smoothstep(0.6 * uBox, 0.5 * uBox * 1.7, dist));
}
`

export const moteFragmentShader = /* glsl */ `
uniform vec3 uColor;
uniform float uAmt;
uniform float uAlpha;
varying float vA;
varying float vAlong;
varying float vAcross;
varying float vLen;
varying float vR;
void main() {
  float dx = clamp(vAlong, 0.0, vLen);
  float dd = length(vec2(vAlong - dx, vAcross));
  float m = 1.0 - smoothstep(0.35 * vR, vR, dd);
  float tail = 1.0 - 0.85 * clamp(vAlong / max(vLen, 1.0), 0.0, 1.0);
  gl_FragColor = vec4(uColor, m * tail * vA * uAmt * uAlpha);
}
`

// ------------------------------------------------------------------------------------------------------------------
// bubbles / spray / glow: one pooled Points object; aData = (size m, alpha, kind 0 bubble | 1 spray | 2 glow)
// ------------------------------------------------------------------------------------------------------------------
export const bubbleVertexShader = /* glsl */ `
attribute vec3 aData;
uniform float uPx;
varying float vA;
varying float vKind;
void main() {
  vec4 mv = viewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = max(-mv.z, 0.3);
  gl_PointSize = clamp(aData.x * uPx / d, 1.0, 56.0);
  vA = aData.y * (1.0 - smoothstep(30.0, 60.0, d));
  vKind = aData.z;
}
`

export const bubbleFragmentShader = /* glsl */ `
varying float vA;
varying float vKind;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0 || vA < 0.003) discard;
  vec3 col;
  float a;
  if (vKind < 0.5) {
    // bubble: bright rim, faint body, a small highlight
    float rim = smoothstep(0.55, 0.9, r) * (1.0 - smoothstep(0.9, 1.0, r));
    float hi = 1.0 - smoothstep(0.0, 0.28, length(c - vec2(-0.15, -0.15)));
    a = (0.12 + 0.75 * rim + 0.5 * hi) * vA;
    col = vec3(0.86, 0.98, 1.0);
  } else if (vKind < 1.5) {
    a = (1.0 - smoothstep(0.35, 1.0, r)) * vA;
    col = vec3(0.97, 0.99, 1.0);
  } else {
    a = pow(1.0 - r, 2.0) * vA;
    col = vec3(0.35, 0.95, 1.0);
  }
  gl_FragColor = vec4(col, a);
}
`
