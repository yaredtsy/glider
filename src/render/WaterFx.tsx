import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Mesh,
  Points,
  Quaternion,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector2,
  Vector3,
} from 'three'
import { loop } from '../game/loop'
import { fx } from './fx'
import { world } from '../sim/world'
import { heightAt } from '../sim/waves'

// ---------------------------------------------------------------- wake (foam ribbons on the water)
const WAKE_N = 150
const WAKE_M = WAKE_N + 1 // + live slot at the stern
const WAKE_SPACING = 0.8
const WAKE_LIFE = 3.0
const KELVIN_TAN = Math.tan((19 * Math.PI) / 180)
const WAKE_LIFT = 0.05
const STRIPS = 3 // left arm, right arm, centre

const wakeVert = /* glsl */ `
attribute vec4 aData; // u, odometer, alpha, strip
varying vec4 vData;
varying vec3 vWorld;
#include <fog_pars_vertex>
void main() {
  vData = aData;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

const wakeFrag = /* glsl */ `
varying vec4 vData;
varying vec3 vWorld;
#include <fog_pars_fragment>
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  float u = vData.x;
  float strip = vData.w;
  float edge = smoothstep(0.0, 0.4, u) * smoothstep(1.0, 0.6, u);
  // streaks: high frequency across the trail, low along it
  vec2 q = vec2(u * 6.0 + strip * 17.0, vData.y * 0.35);
  float n = 0.55 * vnoise(q) + 0.3 * vnoise(q * 2.3 + 7.0) + 0.15 * vnoise(vec2(u * 15.0, vData.y * 2.5) + strip * 5.0);
  float foam = smoothstep(0.4, 0.78, n);
  float camFade = smoothstep(2.5, 7.0, length(vWorld - cameraPosition));
  float a = vData.z * edge * foam * 0.42 * camFade;
  gl_FragColor = vec4(0.96, 0.98, 1.0, a);
  #include <fog_fragment>
}
`

// ---------------------------------------------------------------- spray (soft round billboards)
const SPRAY_N = 480

const sprayVert = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
uniform float uScale;
varying float vAlpha;
void main() {
  vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / max(0.1, -mv.z);
}
`

const sprayFrag = /* glsl */ `
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float f = clamp(1.0 - d, 0.0, 1.0);
  float a = f * f * vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(0.9, 0.96, 1.0, a);
}
`

const _p = new Vector3()
const _q = new Quaternion()
const _l = new Vector3()
const _v = new Vector3()
const _size = new Vector2()
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * Cheap wake (alpha-blended foam ribbons lying on the water: two Kelvin-angle arms + a turbulent centre strip)
 * and bow/side spray (pooled soft billboard points). Visual only; allocation-free per frame.
 */
export function WaterFx() {
  const wakeRef = useRef<Mesh>(null)
  const sprayRef = useRef<Points>(null)

  const wake = useMemo(() => {
    const verts = STRIPS * WAKE_M * 2
    const geo = new BufferGeometry()
    const pos = new BufferAttribute(new Float32Array(verts * 3), 3).setUsage(DynamicDrawUsage)
    const data = new BufferAttribute(new Float32Array(verts * 4), 4).setUsage(DynamicDrawUsage)
    geo.setAttribute('position', pos)
    geo.setAttribute('aData', data)
    const idx: number[] = []
    for (let s = 0; s < STRIPS; s++) {
      for (let k = 0; k < WAKE_M - 1; k++) {
        const a = s * WAKE_M * 2 + k * 2
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      }
    }
    geo.setIndex(idx)
    const mat = new ShaderMaterial({
      uniforms: UniformsUtils.merge([UniformsLib.fog]),
      vertexShader: wakeVert,
      fragmentShader: wakeFrag,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
    return { geo, mat, pos, data }
  }, [])

  const spray = useMemo(() => {
    const geo = new BufferGeometry()
    const pos = new BufferAttribute(new Float32Array(SPRAY_N * 3), 3).setUsage(DynamicDrawUsage)
    const size = new BufferAttribute(new Float32Array(SPRAY_N), 1).setUsage(DynamicDrawUsage)
    const alpha = new BufferAttribute(new Float32Array(SPRAY_N), 1).setUsage(DynamicDrawUsage)
    geo.setAttribute('position', pos)
    geo.setAttribute('aSize', size)
    geo.setAttribute('aAlpha', alpha)
    const mat = new ShaderMaterial({
      uniforms: { uScale: { value: 800 } },
      vertexShader: sprayVert,
      fragmentShader: sprayFrag,
      transparent: true,
      depthWrite: false,
    })
    return { geo, mat, pos, size, alpha }
  }, [])

  useEffect(
    () => () => {
      wake.geo.dispose()
      wake.mat.dispose()
      spray.geo.dispose()
      spray.mat.dispose()
    },
    [wake, spray],
  )

  const st = useMemo(
    () => ({
      // wake ring buffer
      x: new Float32Array(WAKE_N),
      z: new Float32Array(WAKE_N),
      hx: new Float32Array(WAKE_N),
      hz: new Float32Array(WAKE_N),
      odo: new Float32Array(WAKE_N),
      pow: new Float32Array(WAKE_N),
      born: new Float32Array(WAKE_N).fill(-1000),
      head: 0,
      now: 0,
      odometer: 0,
      lastSpawnOdo: 0,
      lastX: 0,
      lastZ: 0,
      haveLast: false,
      hxLive: 0,
      hzLive: -1,
      // spray pool
      px: new Float32Array(SPRAY_N),
      py: new Float32Array(SPRAY_N),
      pz: new Float32Array(SPRAY_N),
      vx: new Float32Array(SPRAY_N),
      vy: new Float32Array(SPRAY_N),
      vz: new Float32Array(SPRAY_N),
      page: new Float32Array(SPRAY_N).fill(10),
      plife: new Float32Array(SPRAY_N).fill(1),
      pscale: new Float32Array(SPRAY_N).fill(1),
      glideAcc: 0,
      shead: 0,
      sprayAcc: 0,
    }),
    [],
  )

  useFrame(({ camera, gl }, rawDelta) => {
    const wm = wakeRef.current
    const sm = sprayRef.current
    if (!wm || !sm) return
    const delta = Math.min(rawDelta, 0.1)
    const boat = world.towboat
    const body = boat.body
    const t = world.time
    st.now += delta

    const pos = _p.lerpVectors(body.prevPos, body.pos, loop.alpha)
    _q.slerpQuaternions(body.prevQuat, body.quat, loop.alpha)
    const speed = boat.speed
    const inWater = boat.submerged > 0.35
    const intensity = Math.min(1, speed / 18)

    // hull heading (flattened) and stern position
    _v.set(0, 0, -1).applyQuaternion(_q)
    const fl = Math.hypot(_v.x, _v.z)
    if (fl > 0.2) {
      st.hxLive = _v.x / fl
      st.hzLive = _v.z / fl
    }
    _l.set(0, 0, 1.7).applyQuaternion(_q)
    const sx = pos.x + _l.x
    const sz = pos.z + _l.z

    // ---- spawn samples along the path
    if (!st.haveLast) {
      st.lastX = sx
      st.lastZ = sz
      st.haveLast = true
    }
    const mdx = sx - st.lastX
    const mdz = sz - st.lastZ
    const moved = Math.hypot(mdx, mdz)
    if (moved > 20) {
      st.born.fill(-1000) // teleport / reset
      st.odometer = 0
      st.lastSpawnOdo = 0
    } else {
      st.odometer += moved
      let guard = 0
      while (st.odometer - st.lastSpawnOdo >= WAKE_SPACING && guard++ < 6) {
        st.lastSpawnOdo += WAKE_SPACING
        const f = moved > 1e-4 ? Math.max(0, 1 - (st.odometer - st.lastSpawnOdo) / moved) : 1
        const i = st.head
        st.head = (st.head + 1) % WAKE_N
        st.x[i] = st.lastX + mdx * f
        st.z[i] = st.lastZ + mdz * f
        st.hx[i] = st.hxLive
        st.hz[i] = st.hzLive
        st.odo[i] = st.lastSpawnOdo
        st.pow[i] = inWater && speed > 1.5 ? intensity : 0
        st.born[i] = st.now
      }
    }
    st.lastX = sx
    st.lastZ = sz

    // ---- build ribbons (slot 0 = live stern, then newest -> oldest)
    const P = wake.pos.array as Float32Array
    const D = wake.data.array as Float32Array
    const livePow = inWater && speed > 1.5 ? intensity : 0
    for (let k = 0; k < WAKE_M; k++) {
      let x: number, z: number, hx: number, hz: number, odo: number, pw: number, age: number
      if (k === 0) {
        x = sx
        z = sz
        hx = st.hxLive
        hz = st.hzLive
        odo = st.odometer
        pw = livePow
        age = 0
      } else {
        const i = (st.head - k + WAKE_N * 2) % WAKE_N
        x = st.x[i]
        z = st.z[i]
        hx = st.hx[i]
        hz = st.hz[i]
        odo = st.odo[i]
        pw = st.pow[i]
        age = st.now - st.born[i]
      }
      const d = Math.max(0, st.odometer - odo)
      const life = Math.max(0, 1 - age / WAKE_LIFE)
      const a = pw * life * Math.sqrt(life) * smoothstep(0.3, 2.0, d) * (1 - smoothstep(12, 48, d))
      const nx = -hz
      const nz = hx
      for (let s = 0; s < STRIPS; s++) {
        let lat = 0
        let hw: number
        let amp = a
        if (s < 2) {
          const sg = s === 0 ? -1 : 1
          lat = sg * (0.5 + d * KELVIN_TAN)
          hw = 0.18 + 0.1 * d
          amp = a * 0.85
        } else {
          hw = 0.3 + 0.06 * d
        }
        const cx = x + nx * lat
        const cz = z + nz * lat
        for (let e = 0; e < 2; e++) {
          const o = e === 0 ? -hw : hw
          const vx = cx + nx * o
          const vz = cz + nz * o
          const vi = s * WAKE_M * 2 + k * 2 + e
          P[vi * 3] = vx
          P[vi * 3 + 1] = heightAt(vx, vz, t) + WAKE_LIFT
          P[vi * 3 + 2] = vz
          D[vi * 4] = e
          D[vi * 4 + 1] = odo
          D[vi * 4 + 2] = amp
          D[vi * 4 + 3] = s === 2 ? 1 : 0
        }
      }
    }
    wake.pos.needsUpdate = true
    wake.data.needsUpdate = true

    // ---- spray emission: planing bow wash and hard turns
    const lateral = Math.abs(boat.steer) * Math.min(1, speed / 14)
    const rate = inWater ? (boat.planing * 55 + lateral * 70) * (0.3 + 0.7 * intensity) : 0
    st.sprayAcc += rate * delta
    while (st.sprayAcc >= 1) {
      st.sprayAcc -= 1
      const i = st.shead
      st.shead = (st.shead + 1) % SPRAY_N
      const side = Math.random() < 0.5 ? -1 : 1
      _l.set(side * 0.5, -0.05, -1.0 + Math.random() * 0.5).applyQuaternion(_q)
      st.px[i] = pos.x + _l.x
      st.py[i] = pos.y + _l.y
      st.pz[i] = pos.z + _l.z
      _v.set(side * (1.5 + Math.random() * 2.5), 1.5 + Math.random() * 2.5 * (0.5 + intensity), 0.5 * Math.random()).applyQuaternion(_q)
      st.vx[i] = body.vel.x * 0.6 + _v.x
      st.vy[i] = _v.y
      st.vz[i] = body.vel.z * 0.6 + _v.z
      st.page[i] = 0
      st.plife[i] = 0.6 + Math.random() * 0.4
      st.pscale[i] = 1
    }
    // ---- glider skimming the water: a thin sheet of spray behind the body
    const gd = world.tow.glider
    if (gd.active && gd.wet > 0.05 && !gd.crashed) {
      st.glideAcc += gd.wet * Math.min(1, gd.airspeed / 14) * 70 * delta
      while (st.glideAcc >= 1) {
        st.glideAcc -= 1
        const i = st.shead
        st.shead = (st.shead + 1) % SPRAY_N
        const side = Math.random() < 0.5 ? -1 : 1
        st.px[i] = gd.body.pos.x + side * (0.1 + Math.random() * 0.5)
        st.py[i] = heightAt(gd.body.pos.x, gd.body.pos.z, t) + 0.05
        st.pz[i] = gd.body.pos.z + Math.random() * 0.6
        st.vx[i] = gd.body.vel.x * 0.35 + side * (1 + Math.random() * 2)
        st.vy[i] = 1 + Math.random() * 2
        st.vz[i] = gd.body.vel.z * 0.35
        st.page[i] = 0
        st.plife[i] = 0.4 + Math.random() * 0.4
        st.pscale[i] = 0.8
      }
    }
    // ---- one-shot crash splash
    if (fx.burstCount > 0) {
      const n = fx.burstCount
      fx.burstCount = 0
      const wy = heightAt(fx.x, fx.z, t)
      for (let k = 0; k < n; k++) {
        const i = st.shead
        st.shead = (st.shead + 1) % SPRAY_N
        const ang = Math.random() * Math.PI * 2
        const r = Math.random()
        const sp = 2 + r * 7
        st.px[i] = fx.x + Math.cos(ang) * 0.3
        st.py[i] = wy + 0.1
        st.pz[i] = fx.z + Math.sin(ang) * 0.3
        st.vx[i] = fx.vx * 0.3 + Math.cos(ang) * sp
        st.vy[i] = 3 + Math.random() * 8 * (1 - 0.4 * r)
        st.vz[i] = fx.vz * 0.3 + Math.sin(ang) * sp
        st.page[i] = 0
        st.plife[i] = 0.8 + Math.random() * 1.2
        st.pscale[i] = 2.4
      }
    }
    const SP = spray.pos.array as Float32Array
    const SS = spray.size.array as Float32Array
    const SA = spray.alpha.array as Float32Array
    for (let i = 0; i < SPRAY_N; i++) {
      st.page[i] += delta
      const u = st.page[i] / st.plife[i]
      if (u >= 1) {
        SP[i * 3 + 1] = -100
        SS[i] = 0
        SA[i] = 0
        continue
      }
      st.vy[i] -= 9.81 * delta
      st.px[i] += st.vx[i] * delta
      st.py[i] += st.vy[i] * delta
      st.pz[i] += st.vz[i] * delta
      if (st.py[i] < heightAt(st.px[i], st.pz[i], t)) st.page[i] = 100
      SP[i * 3] = st.px[i]
      SP[i * 3 + 1] = st.py[i]
      SP[i * 3 + 2] = st.pz[i]
      SS[i] = (0.12 + 0.55 * Math.sqrt(u)) * st.pscale[i] // grows
      SA[i] = 0.5 * (1 - u) * (1 - u) * Math.min(1, u * 12) // fades, soft pop-in
    }
    spray.pos.needsUpdate = true
    spray.size.needsUpdate = true
    spray.alpha.needsUpdate = true
    gl.getDrawingBufferSize(_size)
    const fov = ((camera as { fov?: number }).fov ?? 60) * (Math.PI / 180)
    spray.mat.uniforms.uScale.value = _size.y / (2 * Math.tan(fov / 2))
  })

  return (
    <>
      <mesh ref={wakeRef} geometry={wake.geo} material={wake.mat} frustumCulled={false} renderOrder={2} />
      <points ref={sprayRef} geometry={spray.geo} material={spray.mat} frustumCulled={false} renderOrder={3} />
    </>
  )
}
