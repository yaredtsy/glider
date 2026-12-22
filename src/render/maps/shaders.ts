import { MeshStandardMaterial } from 'three'
import type { WebGLProgramParametersWithUniforms } from 'three'

/** Small GLSL helpers + material patches for the map scenery (no textures: everything is procedural and fades out with the pixel footprint). */
const HASH = /* glsl */ `
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
`

type Shader = WebGLProgramParametersWithUniforms

/**
 * Wall material for instanced unit boxes: facade windows with shutters, a darker ground floor with doors and a cornice,
 * from metric coordinates (the instance scale), so no extra geometry. style 0 = Venice, 1 = Nordic (white trim).
 * Needs an InstancedMesh (instanceMatrix + instance colour = wall colour).
 */
export function facadeMaterial(style: 0 | 1): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true })
  m.onBeforeCompile = (s: Shader) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFP;\nvarying vec3 vFN;\nvarying vec3 vFS;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 fsc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vFS = fsc; vFP = (position + 0.5) * fsc; vFN = normal;`,
      )
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vFP;\nvarying vec3 vFN;\nvarying vec3 vFS;\n${HASH}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 fn = abs(vFN);
        if (fn.y < 0.5) {
          bool xf = fn.x > 0.5;
          vec3 S = floor(vFS * 10.0 + 0.5) / 10.0;
          float len = xf ? S.z : S.x;
          float u = xf ? vFP.z : vFP.x;
          float H = S.y;
          float v = vFP.y;
          float cellW = ${style === 0 ? '3.4' : '3.2'};
          int nf = int(max(1.0, floor((H + 1.2) / 3.4 + 0.5)));
          float fh = H / float(nf);
          float fl = min(floor(v / fh), float(nf) - 1.0);
          float vr = (v - fl * fh) / fh;
          float nc = max(1.0, floor(len / cellW + 0.5));
          float cw = len / nc;
          float ci = min(floor(u / cw), nc - 1.0);
          float ur = (u - ci * cw) / cw;
          float r = h21(vec2(ci + fl * 7.1, len * 3.0 + H));
          float dx = abs(ur - 0.5);
          vec3 base = diffuseColor.rgb;
          base *= 0.9 + 0.2 * h21(vec2(S.x, S.z + S.y));
          base *= mix(0.8, 1.0, smoothstep(0.0, 2.5, v));
          vec3 col = base;
          ${
            style === 0
              ? `
          if (fl < 0.5) col = mix(base, vec3(0.45, 0.42, 0.38), 0.3) * 0.85;
          float win = step(dx, 0.16) * step(0.34, vr) * step(vr, 0.8);
          float shut = step(dx, 0.27) * step(0.16, dx) * step(0.34, vr) * step(vr, 0.8);
          float sill = step(dx, 0.21) * step(0.3, vr) * step(vr, 0.34);
          vec3 glass = mix(vec3(0.15, 0.21, 0.29), vec3(0.38, 0.5, 0.6), r);
          vec3 shc = r < 0.5 ? vec3(0.24, 0.4, 0.3) : vec3(0.4, 0.27, 0.18);
          bool door = fl < 0.5 && mod(ci, 3.0) < 0.5;
          if (door) {
            float d = step(dx, 0.19) * step(vr, 0.68);
            col = mix(col, vec3(0.2, 0.13, 0.09), d);
            col = mix(col, vec3(0.8, 0.76, 0.68), step(dx, 0.23) * step(0.19, dx) * step(vr, 0.72));
          } else {
            col = mix(col, vec3(0.78, 0.74, 0.66), sill);
            col = mix(col, shc, shut);
            col = mix(col, glass, win);
          }`
              : `
          float frame = step(dx, 0.21) * step(0.3, vr) * step(vr, 0.82);
          float gl = step(dx, 0.16) * step(0.36, vr) * step(vr, 0.76);
          float mull = max(step(dx, 0.02), step(abs(vr - 0.56), 0.03));
          vec3 glass = mix(vec3(0.14, 0.2, 0.27), vec3(0.4, 0.52, 0.62), r);
          bool door = fl < 0.5 && mod(ci, 3.0) < 0.5;
          if (door) {
            col = mix(col, vec3(0.93, 0.93, 0.9), step(dx, 0.2) * step(vr, 0.72));
            col = mix(col, vec3(0.3, 0.22, 0.17), step(dx, 0.15) * step(vr, 0.66));
          } else {
            col = mix(col, vec3(0.94, 0.94, 0.92), frame);
            col = mix(col, mix(glass, vec3(0.94, 0.94, 0.92), mull), gl);
          }
          col = mix(col, vec3(0.94, 0.94, 0.92), step(u, 0.3) + step(len - 0.3, u));
          col = mix(col, vec3(0.94, 0.94, 0.92), step(H - 0.45, v));
          col = mix(col, vec3(0.38, 0.38, 0.38), step(v, 0.55));`
          }
          float px = max(fwidth(u), fwidth(v));
          float fade = 1.0 - smoothstep(0.12, 0.5, px);
          col = mix(base, col, fade);
          ${style === 0 ? 'col = mix(col, base * 1.12 + 0.05, step(H - 0.5, v));' : ''}
          diffuseColor.rgb = col;
        }`,
      )
  }
  return m
}

/** roof material for instanced hip / gable roofs: faint tile rows along the slope (world height), faded with the pixel footprint */
export function roofMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true, vertexColors: true })
  m.onBeforeCompile = (s: Shader) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vWy;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWy = (modelMatrix * instanceMatrix * vec4(position, 1.0)).y;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vWy;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float rows = vWy * 2.6;
        float tile = smoothstep(0.0, 0.2, fract(rows)) * 0.2 + 0.8;
        diffuseColor.rgb *= mix(1.0, tile, 1.0 - smoothstep(0.25, 0.8, fwidth(rows)));`,
      )
  }
  return m
}

/** extra fragment code for the terrain material of each map (world position in vWP, flat normal from derivatives) */
export function patchTerrain(m: MeshStandardMaterial, id: string): void {
  if (id !== 'venice' && id !== 'fjord') return
  m.onBeforeCompile = (s: Shader) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nvarying vec3 vSN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvSN = normal;')
    const body =
      id === 'venice'
        ? /* glsl */ `
        float land = smoothstep(0.7, 1.1, vWP.y);
        if (land > 0.0) {
          vec2 q = vWP.xz / 1.2;
          float row = floor(q.y);
          vec2 qq = vec2(q.x + row * 0.5, q.y);
          vec2 cl = fract(qq);
          float mortar = step(0.93, max(cl.x, cl.y));
          float tone = 0.9 + 0.2 * h21(floor(qq));
          float fine = 1.0 - smoothstep(0.25, 0.7, max(fwidth(q.x), fwidth(q.y)));
          vec3 pav = diffuseColor.rgb * tone * (1.0 - 0.14 * mortar);
          // the piazza: a big light / dark checker with an inlay line
          bool pz = vWP.x > -150.0 && vWP.x < -22.0 && vWP.z < 20.0 && vWP.z > -210.0;
          if (pz) {
            vec2 b = vWP.xz / 5.0;
            float chk = mod(floor(b.x) + floor(b.y), 2.0);
            vec2 fb = fract(b);
            float inlay = step(0.95, max(fb.x, fb.y));
            pav = mix(vec3(0.86, 0.8, 0.7), vec3(0.62, 0.57, 0.5), chk) * tone * (1.0 - 0.1 * inlay);
            pav = mix(diffuseColor.rgb * mix(1.0, 0.85, chk), pav, fine);
          } else {
            pav = mix(diffuseColor.rgb, pav, fine);
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, pav, land);
        }`
        : /* glsl */ `
        float y = vWP.y;
        float steep = smoothstep(0.45, 0.8, 1.0 - abs(normalize(vSN).y));
        float nz = vnoise(vWP.xz * 0.02) * 0.6 + vnoise(vWP.xz * 0.07) * 0.4;
        float sv = y * 0.09 + 1.6 * vnoise(vWP.xz * 0.012) + 0.7 * vnoise(vec2(vWP.x + vWP.z, vWP.y * 0.4) * 0.03);
        float band = fract(sv);
        float sid = floor(sv);
        float sw = smoothstep(0.0, 0.12, band) * (1.0 - smoothstep(0.55, 0.68, band));
        vec3 rock = mix(vec3(0.42, 0.44, 0.47), vec3(0.32, 0.34, 0.37), h21(vec2(sid, 3.0)));
        rock = mix(rock, vec3(0.5, 0.48, 0.45), sw * 0.3);
        rock = mix(vec3(0.38, 0.4, 0.43), rock, 1.0 - smoothstep(0.25, 0.8, fwidth(sv)));
        rock *= (0.8 + 0.3 * nz) * (0.82 + 0.3 * vnoise(vec2((vWP.x + vWP.z) * 0.12, y * 0.012)));
        vec3 moss = mix(vec3(0.15, 0.27, 0.13), vec3(0.23, 0.36, 0.17), nz);
        float lowMask = 1.0 - smoothstep(10.0, 45.0, y + 18.0 * (nz - 0.5));
        // the colours above are picked by eye (sRGB-like): bring them to linear so the fog does not wash the cliffs out
        rock = pow(rock, vec3(1.8));
        moss = pow(moss, vec3(1.45));
        vec3 snow = vec3(0.86, 0.9, 0.95);
        float snowMask = smoothstep(60.0, 130.0, y + 40.0 * (nz - 0.5)) * (1.0 - 0.9 * steep);
        snowMask = max(snowMask, smoothstep(190.0, 240.0, y) * (1.0 - 0.55 * steep));
        vec3 c = mix(moss, rock, max(steep, 0.2 + 0.8 * smoothstep(40.0, 120.0, y)));
        c = mix(c, moss, lowMask * (1.0 - steep) * 0.9);
        c = mix(c, snow, snowMask);
        float above = smoothstep(-0.6, 1.2, y);
        diffuseColor.rgb = mix(diffuseColor.rgb, c * (0.9 + 0.2 * h21(floor(vWP.xz / 8.0))), above);`
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWP;\nvarying vec3 vSN;\n${HASH}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${body}`)
    // fjord: smooth normals with a share of the flat facet normal (fully flat shading leaves dark spikes at the waterline,
    // where a triangle runs from the cliff down to the bed)
    if (id === 'fjord')
      s.fragmentShader = s.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec3 facet = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
        normal = normalize(mix(normal, facet, 0.4 * smoothstep(6.0, 30.0, vWP.y)));`,
      )
  }
}

/** grey rock with horizontal strata by world height and a mossy foot (for the fjord's rock arch); flat shaded, plain meshes */
export function rockMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true })
  m.onBeforeCompile = (s: Shader) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWP;\n${HASH}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float sv = vWP.y * 0.2 + 1.5 * vnoise(vWP.xz * 0.05);
        float sid = floor(sv);
        vec3 rk = mix(vec3(0.44, 0.45, 0.47), vec3(0.3, 0.31, 0.34), h21(vec2(sid, 5.0)));
        rk = mix(vec3(0.4, 0.41, 0.43), rk, 1.0 - smoothstep(0.25, 0.8, fwidth(sv)));
        rk *= 0.85 + 0.3 * vnoise(vWP.xz * 0.3 + vWP.y * 0.2);
        rk = mix(rk, vec3(0.24, 0.36, 0.22), (1.0 - smoothstep(1.0, 9.0, vWP.y)) * step(-1.0, vWP.y) * 0.8);
        diffuseColor.rgb = pow(rk, vec3(1.7));`,
      )
  }
  return m
}
