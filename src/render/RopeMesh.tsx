import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  CylinderGeometry,
  Group,
  InstancedMesh,
  InterleavedBufferAttribute,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  TorusGeometry,
  Vector3,
} from 'three'
import { Line2 } from 'three/examples/jsm/lines/Line2.js'
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { config } from '../game/config'
import { loop } from '../game/loop'
import { world } from '../sim/world'
import { useBodyTransform } from './useBodyTransform'
import { uwState } from './underwaterConfig'

/** Catmull-Rom samples along the rope */
const SAMPLES = 96
/** the 3D tube only shows when the camera is closer than this (m) */
const TUBE_DIST = 15
const TUBE_SEGMENTS = 48
const LINE_PX = 2.5
const TUBE_RADIUS = 0.012

const GRAPHITE = [0.1, 0.105, 0.12]
const HOT = [1.0, 0.32, 0.12]
/** under water the line is a bright, wide, unfogged warm yellow so it reads against the blue-green (graphite vanishes there) */
const WET = [1.0, 0.86, 0.3]
const WET_PX = 5

const _up = new Vector3(0, 1, 0)
const _a = new Vector3()
const _b = new Vector3()
const _d = new Vector3()
const _q = new Quaternion()
const _eq = new Quaternion()
const _ep = new Vector3()
const _eo = new Vector3()

/**
 * Uniform Catmull-Rom through the n+1 particles `pts` (xyz), written to `out` (SAMPLES points).
 * Allocation-free.
 */
function sampleRope(pts: Float32Array, n: number, out: Float32Array) {
  const last = n
  for (let s = 0; s < SAMPLES; s++) {
    const u = (s / (SAMPLES - 1)) * last
    let i = Math.floor(u)
    if (i >= last) i = last - 1
    const t = u - i
    const t2 = t * t
    const t3 = t2 * t
    const i0 = Math.max(i - 1, 0) * 3
    const i1 = i * 3
    const i2 = (i + 1) * 3
    const i3 = Math.min(i + 2, last) * 3
    for (let k = 0; k < 3; k++) {
      const p0 = pts[i0 + k]
      const p1 = pts[i1 + k]
      const p2 = pts[i2 + k]
      const p3 = pts[i3 + k]
      out[s * 3 + k] =
        0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
    }
  }
}

/**
 * The tow line: a screen-space Line2 through the interpolated particles (smoothed with Catmull-Rom),
 * plus a thin 3D tube when the camera is near, a sheave at the winch and a carabiner at the far end.
 */
export function RopeMesh() {
  const boatGroup = useRef<Group>(null)
  const tube = useRef<InstancedMesh>(null)
  const clip = useRef<Group>(null)
  useBodyTransform(boatGroup, world.towboat.body)

  const rig = useMemo(() => {
    const n = world.tow.rope.n
    const geo = new LineGeometry()
    geo.setPositions(new Float32Array(SAMPLES * 3))
    const mat = new LineMaterial({ color: 0x1a1b1f, linewidth: LINE_PX, worldUnits: false, depthWrite: true })
    const line = new Line2(geo, mat)
    line.frustumCulled = false
    line.renderOrder = 2
    return {
      line,
      mat,
      geo,
      pts: new Float32Array((n + 1) * 3),
      samples: new Float32Array(SAMPLES * 3),
      n,
      dummy: new Object3D(),
    }
  }, [])

  const tubeGeo = useMemo(() => new CylinderGeometry(TUBE_RADIUS, TUBE_RADIUS, 1, 6, 1, true), [])
  const tubeMat = useMemo(() => new MeshStandardMaterial({ color: '#202226', roughness: 0.7, metalness: 0.15 }), [])
  const metal = useMemo(() => new MeshStandardMaterial({ color: '#b4bac2', roughness: 0.3, metalness: 0.85 }), [])
  const clipGeo = useMemo(() => new TorusGeometry(0.05, 0.008, 6, 14), [])
  const sheaveGeo = useMemo(() => new CylinderGeometry(0.06, 0.06, 0.028, 18), [])
  const sheaveGroove = useMemo(() => new TorusGeometry(0.06, 0.008, 6, 18), [])

  useEffect(
    () => () => {
      rig.geo.dispose()
      rig.mat.dispose()
      tubeGeo.dispose()
      tubeMat.dispose()
      metal.dispose()
      clipGeo.dispose()
      sheaveGeo.dispose()
      sheaveGroove.dispose()
    },
    [rig, tubeGeo, tubeMat, metal, clipGeo, sheaveGeo, sheaveGroove],
  )

  useFrame(({ camera, size }) => {
    const rope = world.tow.rope
    const a = loop.alpha
    const { pts, samples, n } = rig
    // interpolated particle positions (previous -> current step)
    const prev = rope.prev
    const cur = rope.cur
    for (let i = 0; i < pts.length; i++) pts[i] = prev[i] + (cur[i] - prev[i]) * a
    // pin the two ends exactly to the interpolated winch exit and glider cable mount (the rope particles are
    // interpolated per particle, the bodies by pose, which would otherwise leave a small gap during fast turns)
    const boat = world.towboat.body
    _ep.lerpVectors(boat.prevPos, boat.pos, a)
    _eq.slerpQuaternions(boat.prevQuat, boat.quat, a)
    _eo.copy(world.towboat.winchPoint).applyQuaternion(_eq).add(_ep)
    pts[0] = _eo.x
    pts[1] = _eo.y
    pts[2] = _eo.z
    const gl = world.tow.glider
    if (world.tow.mode === 'glider' && gl.active && !gl.kinematic) {
      _ep.lerpVectors(gl.body.prevPos, gl.body.pos, a)
      _eq.slerpQuaternions(gl.body.prevQuat, gl.body.quat, a)
      gl.mountOffset(_eo).applyQuaternion(_eq).add(_ep)
      const e = 3 * n
      pts[e] = _eo.x
      pts[e + 1] = _eo.y
      pts[e + 2] = _eo.z
    }
    sampleRope(pts, n, samples)

    // write the instanced segment buffer in place (no allocation)
    const attr = rig.geo.attributes.instanceStart as InterleavedBufferAttribute
    const buf = attr.data.array as Float32Array
    for (let s = 0; s < SAMPLES - 1; s++) {
      const o = s * 6
      const p = s * 3
      buf[o] = samples[p]
      buf[o + 1] = samples[p + 1]
      buf[o + 2] = samples[p + 2]
      buf[o + 3] = samples[p + 3]
      buf[o + 4] = samples[p + 4]
      buf[o + 5] = samples[p + 5]
    }
    attr.data.needsUpdate = true

    // colour: graphite -> orange-red as the tension approaches the cap
    const f = Math.min(1, Math.max(0, (Math.max(rope.tensionA, rope.tensionB) / config.rope.maxTension - 0.35) / 0.6))
    const w = uwState.amount
    rig.mat.color.setRGB(
      (GRAPHITE[0] + (HOT[0] - GRAPHITE[0]) * f) * (1 - w) + WET[0] * w,
      (GRAPHITE[1] + (HOT[1] - GRAPHITE[1]) * f) * (1 - w) + WET[1] * w,
      (GRAPHITE[2] + (HOT[2] - GRAPHITE[2]) * f) * (1 - w) + WET[2] * w,
    )
    rig.mat.linewidth = LINE_PX + (WET_PX - LINE_PX) * w
    rig.mat.resolution.set(size.width, size.height)

    // thin 3D tube when the camera is close to any part of the rope
    const tm = tube.current
    if (tm) {
      let near = false
      const cp = camera.position
      const lim = TUBE_DIST * TUBE_DIST
      for (let s = 0; s < SAMPLES; s += 3) {
        const dx = samples[s * 3] - cp.x
        const dy = samples[s * 3 + 1] - cp.y
        const dz = samples[s * 3 + 2] - cp.z
        if (dx * dx + dy * dy + dz * dz < lim) {
          near = true
          break
        }
      }
      tm.visible = near
      if (near) {
        const step = (SAMPLES - 1) / TUBE_SEGMENTS
        const d = rig.dummy
        for (let i = 0; i < TUBE_SEGMENTS; i++) {
          const i0 = Math.round(i * step) * 3
          const i1 = Math.round((i + 1) * step) * 3
          _a.set(samples[i0], samples[i0 + 1], samples[i0 + 2])
          _b.set(samples[i1], samples[i1 + 1], samples[i1 + 2])
          _d.subVectors(_b, _a)
          const len = _d.length()
          d.position.addVectors(_a, _b).multiplyScalar(0.5)
          if (len > 1e-6) d.quaternion.copy(_q.setFromUnitVectors(_up, _d.multiplyScalar(1 / len)))
          d.scale.set(1, len * 1.02, 1)
          d.updateMatrix()
          tm.setMatrixAt(i, d.matrix)
        }
        tm.instanceMatrix.needsUpdate = true
      }
    }

    // carabiner at the far end, aligned along the last stretch of rope
    const cg = clip.current
    if (cg) {
      const e = (SAMPLES - 1) * 3
      cg.position.set(samples[e], samples[e + 1], samples[e + 2])
      const p = (SAMPLES - 4) * 3
      _d.set(samples[p] - samples[e], samples[p + 1] - samples[e + 1], samples[p + 2] - samples[e + 2])
      if (_d.lengthSq() > 1e-10) cg.quaternion.setFromUnitVectors(_up, _d.normalize())
    }
  })

  const wp = world.towboat.winchPoint
  return (
    <>
      <primitive object={rig.line} />
      <instancedMesh ref={tube} args={[tubeGeo, tubeMat, TUBE_SEGMENTS]} frustumCulled={false} visible={false} />
      {/* carabiner at the far end (mount while docked, kite bridle otherwise) */}
      <group ref={clip}>
        <mesh geometry={clipGeo} material={metal} position={[0, 0.045, 0]} scale={[0.55, 1, 1]} rotation={[0, Math.PI / 2, 0]} />
        <mesh position={[0, 0.005, 0]} material={metal}>
          <boxGeometry args={[0.02, 0.025, 0.02]} />
        </mesh>
      </group>
      {/* cable-guide sheave at the winch exit (follows the boat) */}
      <group ref={boatGroup}>
        <group position={[wp.x, wp.y + 0.04, wp.z + 0.1]}>
          <mesh geometry={sheaveGeo} material={metal} rotation={[0, 0, Math.PI / 2]} />
          <mesh geometry={sheaveGroove} material={metal} rotation={[0, Math.PI / 2, 0]} />
        </group>
      </group>
    </>
  )
}

