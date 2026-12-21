import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedMesh,
  LatheGeometry,
  MeshStandardMaterial,
  PlaneGeometry,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector2,
} from 'three'
import { config } from '../game/config'
import { currentPreset } from '../game/quality'
import { heightAt } from '../sim/waves'
import { world } from '../sim/world'

/**
 * Speed cues: cheap instanced scenery wrapped around the camera (a repeating jittered lattice), so something is always
 * passing close by. Marker buoys, foam patches lying on the water and seabirds circling low. Visual only, no physics,
 * allocation-free per frame. Objects shrink to nothing at the edge of their window, so the wrap never pops.
 */
const MAX_BUOYS = 160
const MAX_FOAM = 220
const MAX_BIRDS = 64
const BUOY_COLORS = ['#ff7a1a', '#ffd23a', '#f2f2ee', '#ff3b30']

function mulberry32(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** lattice base positions in [0, 1)^2 (jittered grid) for n objects */
function lattice(n: number, rnd: () => number) {
  const g = Math.max(1, Math.ceil(Math.sqrt(n)))
  const out = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) {
    out[i * 2] = ((i % g) + 0.15 + 0.7 * rnd()) / g
    out[i * 2 + 1] = (Math.floor(i / g) + 0.15 + 0.7 * rnd()) / g
  }
  return out
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** wrap base (0..1 of the window) around the focus: returns the world coordinate nearest to the focus */
const wrap = (base01: number, W: number, focus: number) => {
  const b = base01 * W
  return b + W * Math.round((focus - b) / W)
}

/** 0..1 scale: 1 inside the window, shrinking to 0 over the outer 18 % */
const edge = (dx: number, dz: number, W: number) => 1 - smooth(0.32 * W, 0.5 * W, Math.max(Math.abs(dx), Math.abs(dz)))

const foamVert = /* glsl */ `
attribute float aSeed;
varying vec2 vUv;
varying float vSeed;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vSeed = aSeed;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`
const foamFrag = /* glsl */ `
varying vec2 vUv;
varying float vSeed;
#include <fog_pars_fragment>
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 p = vUv - 0.5;
  float r = length(p) * 2.0;
  float n = 0.6 * vnoise(p * 7.0 + vSeed * 91.0) + 0.4 * vnoise(p * 19.0 - vSeed * 33.0);
  float blob = smoothstep(1.0, 0.35, r + (n - 0.5) * 0.8);
  float flecks = smoothstep(0.45, 0.75, vnoise(p * 34.0 + vSeed * 13.0));
  float a = blob * (0.28 + 0.42 * flecks);
  if (a < 0.01) discard;
  gl_FragColor = vec4(0.95, 0.98, 1.0, a);
  #include <fog_fragment>
}
`
const birdVert = /* glsl */ `
attribute float aSeed;
uniform float uTime;
varying float vTip;
#include <fog_pars_vertex>
void main() {
  vec3 p = position;
  float flap = sin(uTime * (9.0 + aSeed * 4.0) + aSeed * 40.0);
  // wings beat up and down, tips more than roots; a slow glide phase flattens them now and then
  float glide = 0.5 + 0.5 * sin(uTime * 0.7 + aSeed * 17.0);
  p.y += flap * abs(p.x) * 0.55 * (1.0 - 0.8 * glide * glide);
  vTip = abs(p.x);
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`
const birdFrag = /* glsl */ `
varying float vTip;
#include <fog_pars_fragment>
void main() {
  gl_FragColor = vec4(mix(vec3(0.97, 0.97, 0.95), vec3(0.2, 0.22, 0.26), smoothstep(0.55, 0.95, vTip)), 1.0);
  #include <fog_fragment>
}
`

const _col = new Color()


export function Drifters() {
  const buoyRef = useRef<InstancedMesh>(null)
  const foamRef = useRef<InstancedMesh>(null)
  const birdRef = useRef<InstancedMesh>(null)

  const data = useMemo(() => {
    const rnd = mulberry32(777)
    const buoyBase = lattice(MAX_BUOYS, rnd)
    const foamBase = lattice(MAX_FOAM, rnd)
    const birdBase = lattice(MAX_BIRDS, rnd)
    const buoySeed = new Float32Array(MAX_BUOYS).map(() => rnd())
    const foamSeed = new Float32Array(MAX_FOAM).map(() => rnd())
    const birdSeed = new Float32Array(MAX_BIRDS).map(() => rnd())

    // buoy: a lathe profile (hull + cone top), per-instance colour
    const prof: Vector2[] = [
      [0, -0.4],
      [0.33, -0.4],
      [0.37, -0.05],
      [0.33, 0.2],
      [0.2, 0.45],
      [0.07, 0.75],
      [0, 0.85],
    ].map(([x, y]) => new Vector2(x, y))
    const buoyGeo = new LatheGeometry(prof, 12)
    const buoyMat = new MeshStandardMaterial({ roughness: 0.55, metalness: 0 })

    const foamGeo = new PlaneGeometry(1, 1)
    foamGeo.rotateX(-Math.PI / 2)
    foamGeo.setAttribute('aSeed', new InstancedBufferAttribute(foamSeed, 1))
    const foamMat = new ShaderMaterial({
      uniforms: UniformsUtils.merge([UniformsLib.fog]),
      vertexShader: foamVert,
      fragmentShader: foamFrag,
      transparent: true,
      depthWrite: false,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })

    // bird: body + two wing triangles, forward = -Z
    const v = new Float32Array([
      0, 0, -0.4, -0.07, 0, 0.18, 0.07, 0, 0.18,
      0, 0, -0.1, -1.0, 0, 0.16, 0, 0, 0.26,
      0, 0, -0.1, 0, 0, 0.26, 1.0, 0, 0.16,
    ])
    const birdGeo = new BufferGeometry()
    birdGeo.setAttribute('position', new BufferAttribute(v, 3))
    birdGeo.setAttribute('aSeed', new InstancedBufferAttribute(birdSeed, 1))
    const birdMat = new ShaderMaterial({
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uTime: { value: 0 } }]),
      vertexShader: birdVert,
      fragmentShader: birdFrag,
      side: DoubleSide,
      fog: true,
    })
    return { buoyBase, foamBase, birdBase, buoySeed, foamSeed, birdSeed, buoyGeo, buoyMat, foamGeo, foamMat, birdGeo, birdMat }
  }, [])

  useEffect(() => {
    const m = buoyRef.current
    if (m) {
      for (let i = 0; i < MAX_BUOYS; i++) m.setColorAt(i, _col.set(BUOY_COLORS[Math.floor(data.buoySeed[i] * BUOY_COLORS.length) % BUOY_COLORS.length]))
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    }
    return () => {
      data.buoyGeo.dispose()
      data.buoyMat.dispose()
      data.foamGeo.dispose()
      data.foamMat.dispose()
      data.birdGeo.dispose()
      data.birdMat.dispose()
    }
  }, [data])

  useFrame(({ camera }) => {
    const bm = buoyRef.current
    const fm = foamRef.current
    const rm = birdRef.current
    if (!bm || !fm || !rm) return
    const c = config.speedFx
    const dq = currentPreset().drifterScale
    const on = c.drifters
    bm.visible = fm.visible = rm.visible = on
    if (!on) return
    const t = world.time
    const fx = camera.position.x
    const fz = camera.position.z
    const sea = config.waves.seaState
    // marker buoys and foam patches are open-sea only (the water of a channel map is calm and walled in)
    const open = world.map.openSea


    // ---- marker buoys (bob on the waves)
    {
      const n = Math.min(MAX_BUOYS, Math.max(0, Math.floor(c.markerBuoys * dq) * (open ? 1 : 0)))
      const W = Math.max(120, c.range * 0.78)
      const A = bm.instanceMatrix.array as Float32Array
      for (let i = 0; i < n; i++) {
        const x = wrap(data.buoyBase[i * 2], W, fx)
        const z = wrap(data.buoyBase[i * 2 + 1], W, fz)
        const s = edge(x - fx, z - fz, W) * (0.9 + 0.5 * data.buoySeed[i])
        const y = heightAt(x, z, t) + 0.12
        const o = i * 16
        A[o] = s; A[o + 1] = 0; A[o + 2] = 0; A[o + 3] = 0
        A[o + 4] = 0; A[o + 5] = s; A[o + 6] = 0; A[o + 7] = 0
        A[o + 8] = 0; A[o + 9] = 0; A[o + 10] = s; A[o + 11] = 0
        A[o + 12] = x; A[o + 13] = y; A[o + 14] = z; A[o + 15] = 1
      }
      bm.count = n
      bm.instanceMatrix.needsUpdate = true
    }

    // ---- foam patches (flat, on the surface)
    {
      const n = Math.min(MAX_FOAM, Math.max(0, Math.floor(c.foamPatches * dq) * (open ? 1 : 0)))
      const W = Math.max(100, c.range * 0.62)
      const A = fm.instanceMatrix.array as Float32Array
      for (let i = 0; i < n; i++) {
        const x = wrap(data.foamBase[i * 2], W, fx)
        const z = wrap(data.foamBase[i * 2 + 1], W, fz)
        const sd = data.foamSeed[i]
        const e = edge(x - fx, z - fz, W)
        const sx = e * (3 + 7 * sd)
        const sz = e * (2.5 + 5 * (1 - sd))
        const a = sd * 6.2832
        const cs = Math.cos(a)
        const sn = Math.sin(a)
        const y = heightAt(x, z, t) + 0.08 + 0.25 * sea
        const o = i * 16
        A[o] = cs * sx; A[o + 1] = 0; A[o + 2] = -sn * sx; A[o + 3] = 0
        A[o + 4] = 0; A[o + 5] = 1; A[o + 6] = 0; A[o + 7] = 0
        A[o + 8] = sn * sz; A[o + 9] = 0; A[o + 10] = cs * sz; A[o + 11] = 0
        A[o + 12] = x; A[o + 13] = y; A[o + 14] = z; A[o + 15] = 1
      }
      fm.count = n
      fm.instanceMatrix.needsUpdate = true
    }

    // ---- seabirds circling low over the water
    {
      const n = Math.min(MAX_BIRDS, Math.max(0, Math.floor(c.seabirds * dq)))
      const W = Math.max(160, c.range * 1.3)
      const A = rm.instanceMatrix.array as Float32Array
      for (let i = 0; i < n; i++) {
        const sd = data.birdSeed[i]
        const r = 14 + 34 * sd
        const speed = 9 + 6 * ((sd * 7.31) % 1)
        const dir = sd > 0.5 ? 1 : -1
        const th = sd * 40 + (dir * speed * t) / r
        const cx = wrap(data.birdBase[i * 2], W, fx)
        const cz = wrap(data.birdBase[i * 2 + 1], W, fz)
        const x = cx + Math.cos(th) * r
        const z = cz + Math.sin(th) * r
        const y = 4 + 11 * ((sd * 3.7) % 1) + 1.2 * Math.sin(t * 0.8 + sd * 20)
        // velocity direction (derivative of the circle)
        const dx = -Math.sin(th) * dir
        const dz = Math.cos(th) * dir
        const s = edge(cx - fx, cz - fz, W) * (0.8 + 0.5 * sd)
        const cs = -dz
        const sn = -dx
        const o = i * 16
        A[o] = cs * s; A[o + 1] = 0; A[o + 2] = -sn * s; A[o + 3] = 0
        A[o + 4] = 0; A[o + 5] = s; A[o + 6] = 0; A[o + 7] = 0
        A[o + 8] = sn * s; A[o + 9] = 0; A[o + 10] = cs * s; A[o + 11] = 0
        A[o + 12] = x; A[o + 13] = y; A[o + 14] = z; A[o + 15] = 1
      }
      rm.count = n
      rm.instanceMatrix.needsUpdate = true
      data.birdMat.uniforms.uTime.value = t
    }
  })

  return (
    <>
      <instancedMesh ref={buoyRef} args={[data.buoyGeo, data.buoyMat, MAX_BUOYS]} frustumCulled={false} />
      <instancedMesh ref={foamRef} args={[data.foamGeo, data.foamMat, MAX_FOAM]} frustumCulled={false} renderOrder={1} />
      <instancedMesh ref={birdRef} args={[data.birdGeo, data.birdMat, MAX_BIRDS]} frustumCulled={false} />
    </>
  )
}
