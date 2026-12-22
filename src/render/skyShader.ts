import { Color, Vector2, Vector3 } from 'three'

/**
 * Shared sky colour function. The skydome, the baked environment map and the ocean's reflection all use this one
 * gradient (horizon colour = the fog colour), so they agree with each other.
 */
export const SKY_GRADIENT_GLSL = /* glsl */ `
vec3 skyGradient(vec3 d, vec3 horizon, vec3 zenith) {
  return mix(horizon, zenith, pow(clamp(d.y, 0.0, 1.0), 0.5));
}
`

export const skyVertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

/** Gradient + sun disc/glow + 3-octave fbm clouds on a plane + horizon haze. Output goes straight to the fog colour at the horizon. */
export const skyFragmentShader = /* glsl */ `
${SKY_GRADIENT_GLSL}
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uCloudColor;
uniform vec3 uCloudShade;
uniform float uTime;
uniform float uCoverage;
uniform float uCloudScale;
uniform float uCloudSoft;
uniform float uCloudOpacity;
uniform float uSunSize;
uniform float uSunGlow;
uniform float uHaze;
uniform float uOctaves;
uniform float uShadow;
uniform float uHazeHeight;
uniform vec2 uWind;
uniform vec3 uUnder;
uniform float uUnderAmt;
varying vec3 vDir;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 3; i++) {
    if (float(i) >= uOctaves) break;
    s += a * vnoise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return s / (1.0 - pow(0.5, uOctaves));
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = skyGradient(d, uHorizon, uZenith);
  float sd = max(dot(d, uSunDir), 0.0);

  // clouds: fbm on a plane above the camera, fading out toward the horizon
  if (h > 0.0) {
    vec2 p = d.xz / (h + 0.14) * uCloudScale + uWind * uTime;
    float n = fbm(p);
    float dens = smoothstep(1.0 - uCoverage, 1.0 - uCoverage + uCloudSoft, n);
    // cheap self shadowing: compare with the density a step toward the sun
    float lit = 0.72;
    if (uShadow > 0.5) {
      float n2 = fbm(p + uSunDir.xz * 0.12);
      lit = clamp(0.62 + (n - n2) * 3.5, 0.0, 1.0);
    }
    vec3 cc = mix(uCloudShade, uCloudColor, lit);
    cc += uSunColor * pow(sd, 12.0) * (1.0 - 0.6 * dens) * 0.35; // silver lining near the sun
    float fade = smoothstep(0.0, 0.22, h);
    col = mix(col, cc, dens * fade * uCloudOpacity);
  }

  // sun disc + glow (the clouds can partly cover the glow, not the disc)
  float disc = smoothstep(cos(uSunSize), cos(uSunSize * 0.75), sd);
  col += uSunColor * (pow(sd, 400.0) * 0.8 + pow(sd, 36.0) * 0.28 + pow(sd, 6.0) * 0.12) * uSunGlow;
  col += uSunColor * disc * 6.0;

  // horizon haze: blends into the ocean fog; everything at or below the horizon is the fog colour
  float haze = (1.0 - smoothstep(0.0, uHazeHeight, h)) * uHaze;
  col = mix(col, uHorizon, clamp(haze, 0.0, 1.0));
  col = mix(col, uHorizon, 1.0 - smoothstep(0.0, 0.02, h));

  // dive mode: seen from under water the whole dome becomes the fog colour, a little brighter toward the surface
  col = mix(col, mix(uUnder, uUnder * 1.8 + 0.04, smoothstep(0.35, 1.0, d.y)), uUnderAmt);

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`

export function createSkyUniforms() {
  return {
    uHorizon: { value: new Color('#bcd9ea') },
    uZenith: { value: new Color('#3f7fd0') },
    uSunDir: { value: new Vector3(0, 1, 0) },
    uSunColor: { value: new Color('#fff2d6') },
    uCloudColor: { value: new Color('#ffffff') },
    uCloudShade: { value: new Color('#9fb0c6') },
    uTime: { value: 0 },
    uCoverage: { value: 0.5 },
    uCloudScale: { value: 3 },
    uCloudSoft: { value: 0.35 },
    uCloudOpacity: { value: 0.9 },
    uSunSize: { value: 0.03 },
    uSunGlow: { value: 1 },
    uHaze: { value: 0.4 },
    uOctaves: { value: 3 },
    uShadow: { value: 1 },
    uHazeHeight: { value: 0.2 },
    uWind: { value: new Vector2(0.01, 0.004) },
    uUnder: { value: new Color('#1f9fb2') },
    uUnderAmt: { value: 0 },
  }
}
