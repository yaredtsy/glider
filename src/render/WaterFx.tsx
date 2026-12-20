import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Quaternion,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector3,
} from 'three'
import { config } from '../game/config'
import { currentPreset } from '../game/quality'
import { loop } from '../game/loop'
import { fx } from './fx'
import { world } from '../sim/world'
import { heightAt } from '../sim/waves'

// ---------------------------------------------------------------- wake (foam ribbons on the water)
const WAKE_N = 240
const WAKE_M = WAKE_N + 1 // + live slot at the stern
const WAKE_SPACING = 1.0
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
uniform float uBright;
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
  float centre = strip > 0.5 ? 1.0 : 0.0;
  // streaks: high frequency across the trail, low along it
  vec2 q = vec2(u * 6.0 + strip * 17.0, vData.y * 0.35);
  float n = 0.55 * vnoise(q) + 0.3 * vnoise(q * 2.3 + 7.0) + 0.15 * vnoise(vec2(u * 15.0, vData.y * 2.5) + strip * 5.0);
  float foam = smoothstep(0.3, 0.62, n);
  // the centre strip is churned white water: denser, with slow bright pulses along the trail
  foam = mix(foam, max(foam, 0.55 + 0.45 * vnoise(vec2(u * 9.0, vData.y * 0.9))), centre * 0.7);
  float camFade = smoothstep(2.5, 7.0, length(vWorld - cameraPosition));
  float a = vData.z * edge * foam * 0.8 * uBright * camFade;
  gl_FragColor = vec4(0.97, 0.99, 1.0, min(a, 0.92));
  #include <fog_fragment>
}
`

// ---------------------------------------------------------------- spray (instanced soft billboards, some stretched)
const SPRAY_N = 3200

/**
 * One quad per particle (instanced). The quad is a soft round puff; with stretch > 0 it is elongated along the
 * projected velocity (a streak). aParam = (size m, alpha, stretch, brightness).
 */
const sprayVert = /* glsl */ `
attribute vec3 aPos;
attribute vec3 aVel;
attribute vec4 aParam;
varying vec2 vUv;
varying float vA;
varying float vB;
void main() {
  vec4 mv = viewMatrix * vec4(aPos, 1.0);
  vec3 vv = mat3(viewMatrix) * aVel;
  float sp = length(vv);
  float sl = length(vv.xy);
  vec2 dir = sl > 1e-3 ? vv.xy / sl : vec2(0.0, 1.0);
  vec2 perp = vec2(-dir.y, dir.x);
  float size = aParam.x;
  float inPlane = sl / max(sp, 1e-3);
  float lenAlong = size * (1.0 + aParam.z * sp * 0.1 * inPlane);
  mv.xy += position.x * perp * size + position.y * dir * lenAlong;
  gl_Position = projectionMatrix * mv;
  vUv = position.xy;
  vA = aParam.y;
  vB = aParam.w;
}
`

const sprayFrag = /* glsl */ `
varying vec2 vUv;
varying float vA;
varying float vB;
void main() {
  float d = length(vUv);
  float f = clamp(1.0 - d, 0.0, 1.0);
  float a = f * sqrt(f) * vA;
  if (a < 0.004) discard;
  gl_FragColor = vec4(mix(vec3(0.8, 0.9, 0.97), vec3(1.0), vB), a);
}
`

const _p = new Vector3()
const _q = new Quaternion()
const _l = new Vector3()
const _v = new Vector3()
const _f = new Vector3() // hull forward, right, up in the world
const _r = new Vector3()
const _u = new Vector3()
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
const rnd = Math.random

/** kinds: 0 = ballistic spray, 1 = foam puff pinned to the water surface */
const KIND_SPRAY = 0
const KIND_FOAM = 1

/**
 * Wake (alpha-blended foam ribbons lying on the water: two Kelvin-angle arms + a turbulent centre strip) and a pooled
 * spray system (rooster tail, bow / chine sheets, slam and hard-turn bursts, glider skim spray). Visual only;
 * allocation-free per frame.
 */
export function WaterFx() {
  const wakeRef = useRef<Mesh>(null)
  const sprayRef = useRef<Mesh>(null)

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
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uBright: { value: 1 } }]),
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
    const geo = new InstancedBufferGeometry()
    geo.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3))
    geo.setIndex([0, 1, 2, 2, 1, 3])
    const pos = new InstancedBufferAttribute(new Float32Array(SPRAY_N * 3), 3).setUsage(DynamicDrawUsage)
    const vel = new InstancedBufferAttribute(new Float32Array(SPRAY_N * 3), 3).setUsage(DynamicDrawUsage)
    const param = new InstancedBufferAttribute(new Float32Array(SPRAY_N * 4), 4).setUsage(DynamicDrawUsage)
    geo.setAttribute('aPos', pos)
    geo.setAttribute('aVel', vel)
    geo.setAttribute('aParam', param)
    geo.instanceCount = SPRAY_N
    const mat = new ShaderMaterial({
      vertexShader: sprayVert,
      fragmentShader: sprayFrag,
      transparent: true,
      depthWrite: false,
    })
    return { geo, mat, pos, vel, param }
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
      wid: new Float32Array(WAKE_N),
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
      psize: new Float32Array(SPRAY_N), // initial size (m)
      pgrow: new Float32Array(SPRAY_N), // size multiplier gained over the life
      palpha: new Float32Array(SPRAY_N),
      pstretch: new Float32Array(SPRAY_N),
      pbright: new Float32Array(SPRAY_N),
      pdrag: new Float32Array(SPRAY_N),
      pkind: new Uint8Array(SPRAY_N),
      shead: 0,
      /** active pool size (quality level) */
      cap: SPRAY_N,
      // emitter accumulators
      accRooster: 0,
      accSheet: 0,
      accTurn: 0,
      accChurn: 0,
      accGlider: 0,
      accGliderFoam: 0,
      // slam detection
      airTime: 0,
      lastVy: 0,
    }),
    [],
  )

  /** spawn one particle (ring buffer); streaks have stretch > 0 */
  const emit = (
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    life: number, size: number, grow: number, alpha: number, stretch: number, bright: number, drag: number, kind: number,
  ) => {
    const cap = st.cap
    if (st.shead >= cap) st.shead = 0
    const i = st.shead
    st.shead = (st.shead + 1) % cap
    st.px[i] = x
    st.py[i] = y
    st.pz[i] = z
    st.vx[i] = vx
    st.vy[i] = vy
    st.vz[i] = vz
    st.page[i] = 0
    st.plife[i] = life
    st.psize[i] = size
    st.pgrow[i] = grow
    st.palpha[i] = alpha
    st.pstretch[i] = stretch
    st.pbright[i] = bright
    st.pdrag[i] = drag
    st.pkind[i] = kind
  }

  useFrame(({ camera }, rawDelta) => {
    const wm = wakeRef.current
    const sm = sprayRef.current
    if (!wm || !sm) return
    const delta = Math.min(rawDelta, 0.1)
    const fxc = config.waterFx
    const qp = currentPreset()
    // the spray pool and the emission follow the quality level (a smaller pool with the same rate would just recycle live particles)
    const cap = Math.max(256, Math.floor(SPRAY_N * qp.sprayScale))
    if (cap !== st.cap) {
      for (let i = cap; i < SPRAY_N; i++) {
        st.page[i] = 100
        spray.param.array[i * 4] = 0
        spray.param.array[i * 4 + 1] = 0
      }
      st.cap = cap
      spray.geo.instanceCount = cap
    }
    const amount = fxc.amount * qp.sprayScale
    const boat = world.towboat
    const body = boat.body
    const t = world.time
    st.now += delta

    const pos = _p.lerpVectors(body.prevPos, body.pos, loop.alpha)
    _q.slerpQuaternions(body.prevQuat, body.quat, loop.alpha)
    const speed = boat.speed
    const inWater = boat.submerged > 0.35
    const top = Math.max(10, config.towboat.speedHoldTarget)
    const sp01 = clamp01(speed / top)
    const intensity = Math.min(1, speed / 18)
    const wakeLife = fxc.wakeLife

    // hull heading (flattened) and stern position
    _v.set(0, 0, -1).applyQuaternion(_q)
    _f.copy(_v)
    const fl = Math.hypot(_v.x, _v.z)
    if (fl > 0.2) {
      st.hxLive = _v.x / fl
      st.hzLive = _v.z / fl
    }
    _r.set(1, 0, 0).applyQuaternion(_q)
    _u.set(0, 1, 0).applyQuaternion(_q)
    _l.set(0, 0, 1.7).applyQuaternion(_q)
    const sx = pos.x + _l.x
    const sz = pos.z + _l.z

    // ---- spawn wake samples along the path
    if (!st.haveLast) {
      st.lastX = sx
      st.lastZ = sz
      st.haveLast = true
    }
    const mdx = sx - st.lastX
    const mdz = sz - st.lastZ
    const moved = Math.hypot(mdx, mdz)
    const wideNow = 0.65 + 0.6 * sp01
    if (moved > 30) {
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
        st.wid[i] = wideNow
        st.born[i] = st.now
      }
    }
    st.lastX = sx
    st.lastZ = sz

    // ---- build ribbons (slot 0 = live stern, then newest -> oldest)
    const P = wake.pos.array as Float32Array
    const D = wake.data.array as Float32Array
    const livePow = inWater && speed > 1.5 ? intensity : 0
    const ww = fxc.wakeWidth
    wake.mat.uniforms.uBright.value = fxc.wakeBrightness
    for (let k = 0; k < WAKE_M; k++) {
      let x: number, z: number, hx: number, hz: number, odo: number, pw: number, age: number, wd: number
      if (k === 0) {
        x = sx
        z = sz
        hx = st.hxLive
        hz = st.hzLive
        odo = st.odometer
        pw = livePow
        age = 0
        wd = wideNow
      } else {
        const i = (st.head - k + WAKE_N * 2) % WAKE_N
        x = st.x[i]
        z = st.z[i]
        hx = st.hx[i]
        hz = st.hz[i]
        odo = st.odo[i]
        pw = st.pow[i]
        age = st.now - st.born[i]
        wd = st.wid[i]
      }
      const d = Math.max(0, st.odometer - odo)
      const life = Math.max(0, 1 - age / wakeLife)
      const a = pw * life * Math.sqrt(life) * smoothstep(0.3, 2.0, d) * (1 - smoothstep(150, WAKE_N * WAKE_SPACING - 8, d))
      const nx = -hz
      const nz = hx
      for (let s = 0; s < STRIPS; s++) {
        let lat = 0
        let hw: number
        let amp = a
        if (s < 2) {
          const sg = s === 0 ? -1 : 1
          lat = sg * (0.9 + d * KELVIN_TAN * (0.9 + 0.3 * wd))
          hw = (0.4 + 0.15 * d) * ww * wd
          amp = a * 0.95
        } else {
          hw = (1.0 + 0.1 * d) * ww * wd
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

    // ---- boat spray -------------------------------------------------------------------------------------------
    const plane = boat.planing
    const thr = clamp01(boat.throttle)
    const bvx = body.vel.x
    const bvz = body.vel.z
    const bvy = body.vel.y
    const power = fxc.roosterPower
    // (1) rooster tail: a high arcing plume thrown up and back from the stern jet
    if (inWater && amount > 0) {
      st.accRooster += fxc.roosterRate * amount * plane * (0.12 + 0.88 * Math.pow(sp01, 1.2)) * (0.3 + 0.7 * thr) * delta
      while (st.accRooster >= 1) {
        st.accRooster -= 1
        const streak = rnd() < 0.4
        const up = (4 + 9 * sp01) * power * (0.55 + 0.7 * rnd())
        const aft = (2.5 + 4 * sp01) * (0.5 + rnd())
        const lat = (rnd() - 0.5) * 2 * fxc.roosterSpread * (3 + 5 * sp01)
        const ox = (rnd() - 0.5) * 0.3
        // world velocity: keeps most of the boat's forward speed, so the arc falls in a long curve behind the hull
        emit(
          pos.x + _l.x + _r.x * ox,
          pos.y + _l.y + 0.05,
          pos.z + _l.z + _r.z * ox,
          bvx * 0.72 - _f.x * aft + _r.x * lat,
          up,
          bvz * 0.72 - _f.z * aft + _r.z * lat,
          streak ? 0.9 + rnd() * 0.9 : 1.1 + rnd() * 1.3,
          streak ? 0.1 + rnd() * 0.12 : 0.45 + rnd() * 0.5,
          streak ? 0.5 : 3.2,
          streak ? 0.8 : 0.5,
          streak ? 1 : 0,
          streak ? 1 : 0.6 + rnd() * 0.3,
          0.35,
          KIND_SPRAY,
        )
      }
    }
    // (2) bow / chine side sheets: wide curtains peeling off the hull sides
    if (inWater && amount > 0) {
      st.accSheet += fxc.sheetRate * amount * plane * (0.2 + 0.8 * sp01) * delta
      while (st.accSheet >= 1) {
        st.accSheet -= 1
        const side = rnd() < 0.5 ? -1 : 1
        const zz = -1.7 + 2.2 * Math.pow(rnd(), 1.6) // denser at the bow
        const streak = rnd() < 0.55
        const out = fxc.sheetOut * (0.5 + 0.9 * rnd()) * (0.4 + 0.6 * sp01)
        const up = (2.5 + 6 * rnd()) * (0.5 + 0.8 * sp01)
        _l.set(side * 0.58, -0.15, zz).applyQuaternion(_q)
        emit(
          pos.x + _l.x, pos.y + _l.y, pos.z + _l.z,
          bvx * 0.82 + _r.x * side * out,
          up,
          bvz * 0.82 + _r.z * side * out,
          streak ? 0.6 + rnd() * 0.6 : 0.7 + rnd() * 0.7,
          streak ? 0.09 + rnd() * 0.1 : 0.3 + rnd() * 0.35,
          streak ? 0.6 : 3.0,
          streak ? 0.75 : 0.55,
          streak ? 1 : 0,
          streak ? 1 : 0.5,
          0.4,
          KIND_SPRAY,
        )
      }
    }
    // (3) churned foam on the surface behind the stern (turbulent centre of the wake)
    if (inWater && amount > 0) {
      st.accChurn += 55 * amount * plane * (0.3 + 0.7 * sp01) * delta
      _l.set(0, 0, 2.4).applyQuaternion(_q)
      while (st.accChurn >= 1) {
        st.accChurn -= 1
        const wy = heightAt(pos.x + _l.x, pos.z + _l.z, t)
        emit(
          pos.x + _l.x + _r.x * (rnd() - 0.5) * 1.2, wy + 0.06, pos.z + _l.z + _r.z * (rnd() - 0.5) * 1.2,
          bvx * 0.05, 0, bvz * 0.05,
          1.6 + rnd() * 1.4, 0.9 + rnd() * 0.8, 2.2, 0.38, 0, 1, 1.5, KIND_FOAM,
        )
      }
    }
    // (4) hard turn: spray flung out from the outside of the turn
    {
      const yr = body.angVel.y
      const turn = clamp01(Math.max(Math.abs(boat.steer) * 1.0, Math.abs(yr) * 0.9)) * clamp01(speed / 14)
      if (inWater && amount > 0 && turn > 0.3) {
        const outside = Math.abs(yr) > 0.08 ? (yr > 0 ? 1 : -1) : boat.steer > 0 ? -1 : 1
        st.accTurn += fxc.turnRate * amount * ((turn - 0.3) / 0.7) * (0.3 + 0.7 * sp01) * delta
        while (st.accTurn >= 1) {
          st.accTurn -= 1
          const streak = rnd() < 0.5
          const zz = -1.2 + 2.4 * rnd()
          const out = (5 + 9 * rnd()) * (0.4 + 0.6 * sp01)
          _l.set(outside * 0.6, -0.2, zz).applyQuaternion(_q)
          emit(
            pos.x + _l.x, pos.y + _l.y, pos.z + _l.z,
            bvx * 0.7 + _r.x * outside * out,
            2 + 6 * rnd(),
            bvz * 0.7 + _r.z * outside * out,
            streak ? 0.7 + rnd() * 0.7 : 0.9 + rnd() * 0.8,
            streak ? 0.1 + rnd() * 0.12 : 0.4 + rnd() * 0.45,
            streak ? 0.6 : 3.2,
            streak ? 0.8 : 0.5,
            streak ? 1 : 0,
            streak ? 1 : 0.5,
            0.4,
            KIND_SPRAY,
          )
        }
      }
    }
    // (5) slam: the hull lands after a little airtime -> a ring of spray thrown out and up
    {
      const airborne = boat.submerged < 0.4
      if (airborne) {
        st.airTime += delta
        st.lastVy = bvy
      } else {
        if (st.airTime > 0.08 && amount > 0 && speed > 6) {
          const impact = Math.max(0, -st.lastVy)
          if (impact > 0.6) {
            const n = Math.min(380, Math.floor(fxc.slamBurst * amount * (0.5 + impact) * (0.5 + sp01)))
            const wy = heightAt(pos.x, pos.z, t)
            for (let k = 0; k < n; k++) {
              const ang = rnd() * Math.PI * 2
              const ca = Math.cos(ang)
              const sa = Math.sin(ang)
              const streak = rnd() < 0.45
              const out = (3 + 8 * rnd()) * (0.5 + 0.5 * Math.min(1, impact / 3))
              // elongated along the hull: the burst is mostly sideways with some forward / back throw
              emit(
                pos.x + _r.x * ca * 0.7 + _f.x * sa * 1.4, wy + 0.1, pos.z + _r.z * ca * 0.7 + _f.z * sa * 1.4,
                bvx * 0.6 + _r.x * ca * out + _f.x * sa * out * 0.5,
                (3 + 7 * rnd()) * (0.5 + 0.5 * Math.min(1, impact / 3)),
                bvz * 0.6 + _r.z * ca * out + _f.z * sa * out * 0.5,
                streak ? 0.8 + rnd() * 0.8 : 1.0 + rnd() * 1.2,
                streak ? 0.12 + rnd() * 0.14 : 0.6 + rnd() * 0.7,
                streak ? 0.5 : 3.0,
                streak ? 0.8 : 0.55,
                streak ? 1 : 0,
                streak ? 1 : 0.5,
                0.4,
                KIND_SPRAY,
              )
            }
          }
        }
        st.airTime = 0
      }
    }

    // ---- glider skimming the water: a small spray plume + a short foam trail
    const gd = world.tow.glider
    if (gd.active && gd.wet > 0.05 && !gd.crashed && amount > 0) {
      const gs = gd.wet * clamp01(gd.airspeed / 20) * fxc.gliderRate
      const gv = gd.body.vel
      st.accGlider += 170 * amount * gs * delta
      while (st.accGlider >= 1) {
        st.accGlider -= 1
        const side = rnd() < 0.5 ? -1 : 1
        const streak = rnd() < 0.5
        const gx = gd.body.pos.x + side * (0.1 + rnd() * 0.5)
        const gz = gd.body.pos.z + rnd() * 0.6
        emit(
          gx, heightAt(gx, gz, t) + 0.05, gz,
          gv.x * 0.6 + side * (1.5 + rnd() * 3),
          2 + rnd() * 4,
          gv.z * 0.6,
          streak ? 0.45 + rnd() * 0.5 : 0.6 + rnd() * 0.6,
          streak ? 0.06 + rnd() * 0.07 : 0.2 + rnd() * 0.25,
          streak ? 0.5 : 2.8,
          streak ? 0.75 : 0.5,
          streak ? 1 : 0,
          streak ? 1 : 0.4,
          0.4,
          KIND_SPRAY,
        )
      }
      st.accGliderFoam += 45 * amount * gs * delta
      while (st.accGliderFoam >= 1) {
        st.accGliderFoam -= 1
        const gx = gd.body.pos.x + (rnd() - 0.5) * 0.6
        const gz = gd.body.pos.z + (rnd() - 0.5) * 0.6
        emit(gx, heightAt(gx, gz, t) + 0.05, gz, gv.x * 0.03, 0, gv.z * 0.03, 1.3 + rnd() * 0.8, 0.4 + rnd() * 0.3, 2.4, 0.3, 0, 1, 1.2, KIND_FOAM)
      }
    }
    // ---- one-shot crash splash
    if (fx.burstCount > 0) {
      const n = fx.burstCount
      fx.burstCount = 0
      const wy = heightAt(fx.x, fx.z, t)
      for (let k = 0; k < n; k++) {
        const ang = rnd() * Math.PI * 2
        const r = rnd()
        const sp = 2 + r * 8
        const streak = rnd() < 0.4
        emit(
          fx.x + Math.cos(ang) * 0.3, wy + 0.1, fx.z + Math.sin(ang) * 0.3,
          fx.vx * 0.3 + Math.cos(ang) * sp, 3 + rnd() * 9 * (1 - 0.4 * r), fx.vz * 0.3 + Math.sin(ang) * sp,
          0.9 + rnd() * 1.4,
          streak ? 0.14 + rnd() * 0.15 : 0.9 + rnd() * 0.6,
          streak ? 0.5 : 3.0,
          streak ? 0.85 : 0.55,
          streak ? 1 : 0,
          streak ? 1 : 0.5,
          0.4,
          KIND_SPRAY,
        )
      }
    }

    // ---- integrate the pool and write the instance buffers
    const SP = spray.pos.array as Float32Array
    const SV = spray.vel.array as Float32Array
    const SA = spray.param.array as Float32Array
    const lowY = 0.5 + 2.4 * config.waves.seaState
    const live = st.cap
    for (let i = 0; i < live; i++) {
      st.page[i] += delta
      const u = st.page[i] / st.plife[i]
      if (u >= 1) {
        if (SA[i * 4] === 0 && SA[i * 4 + 1] === 0) continue // already hidden
        // hide: zero size / alpha (the quad degenerates)
        SA[i * 4] = 0
        SA[i * 4 + 1] = 0
        continue
      }
      const kd = Math.exp(-st.pdrag[i] * delta)
      if (st.pkind[i] === KIND_FOAM) {
        st.vx[i] *= kd
        st.vz[i] *= kd
        st.px[i] += st.vx[i] * delta
        st.pz[i] += st.vz[i] * delta
        st.py[i] = heightAt(st.px[i], st.pz[i], t) + 0.06
        // lying flat on the water: the billboard is a soft disc seen from above; fade it in/out quickly
        SV[i * 3] = 0
        SV[i * 3 + 1] = 0
        SV[i * 3 + 2] = 0
      } else {
        st.vy[i] -= 9.81 * 0.85 * delta
        st.vx[i] *= kd
        st.vy[i] *= kd
        st.vz[i] *= kd
        st.px[i] += st.vx[i] * delta
        st.py[i] += st.vy[i] * delta
        st.pz[i] += st.vz[i] * delta
        if (st.py[i] < lowY && st.py[i] < heightAt(st.px[i], st.pz[i], t)) {
          st.page[i] = 100
          SA[i * 4] = 0
          SA[i * 4 + 1] = 0
          continue
        }
        SV[i * 3] = st.vx[i]
        SV[i * 3 + 1] = st.vy[i]
        SV[i * 3 + 2] = st.vz[i]
      }
      SP[i * 3] = st.px[i]
      SP[i * 3 + 1] = st.py[i]
      SP[i * 3 + 2] = st.pz[i]
      const grow = 1 + st.pgrow[i] * Math.sqrt(u)
      SA[i * 4] = st.psize[i] * grow
      SA[i * 4 + 1] = st.palpha[i] * (1 - u) * (1 - u) * Math.min(1, u * 14)
      SA[i * 4 + 2] = st.pstretch[i]
      SA[i * 4 + 3] = st.pbright[i]
    }
    spray.pos.needsUpdate = true
    spray.vel.needsUpdate = true
    spray.param.needsUpdate = true
    void camera
  })

  return (
    <>
      <mesh ref={wakeRef} geometry={wake.geo} material={wake.mat} frustumCulled={false} renderOrder={2} />
      <mesh ref={sprayRef} geometry={spray.geo} material={spray.mat} frustumCulled={false} renderOrder={3} />
    </>
  )
}
