import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Quaternion,
  RingGeometry,
  SphereGeometry,
  Vector3,
} from 'three'
import { world } from '../sim/world'
import { heightAt } from '../sim/waves'
import { MAX_BOLTS } from '../sim/shooting'

/*
 * Targets, bolts, hit bursts and the lock reticle (docs/MAPS_PLAN.md section 5).
 * Built from the current world state on mount (the scene is remounted on a map change) and disposed on unmount.
 * Basic materials, bright, not fogged and not tone-mapped: a target stays readable at 150 m in the foggiest map and under water.
 */
const mat = (color: string, extra: Partial<ConstructorParameters<typeof MeshBasicMaterial>[0]> = {}) =>
  new MeshBasicMaterial({ color, fog: false, toneMapped: false, ...extra })

const BURSTS = 6
const PARTS = 14
const BURST_LIFE = 0.8
const RETICLE_FRAC = 0.05 // reticle half size as a share of the view height
const _o = new Object3D()
const _m = new Matrix4()
const _q = new Quaternion()
const _v = new Vector3()
const _c = new Color()
const _up = new Vector3(0, 0, -1)
const _dir = new Vector3()
const ONE = new Vector3(1, 1, 1)

/** four corner brackets in the unit square [-1, 1], as thin strips (triangles) */
function bracketGeometry(arm = 0.38, t = 0.11): BufferGeometry {
  const pos: number[] = []
  const quad = (x0: number, y0: number, x1: number, y1: number) => pos.push(x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y0, 0, x1, y1, 0, x0, y1, 0)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const a = Math.min(sx, sx - sx * arm)
      const b = Math.max(sx, sx - sx * arm)
      quad(a, sy < 0 ? -1 : 1 - t, b, sy < 0 ? -1 + t : 1) // horizontal arm
      const c = Math.min(sy, sy - sy * arm)
      const d = Math.max(sy, sy - sy * arm)
      quad(sx < 0 ? -1 : 1 - t, c, sx < 0 ? -1 + t : 1, d) // vertical arm
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  return g
}

export function Shooting() {
  const sh = world.shooter
  const res = useMemo(() => {
    const geos: BufferGeometry[] = []
    const mats: MeshBasicMaterial[] = []
    const g = <T extends BufferGeometry>(x: T) => (geos.push(x), x)
    const m = (c: string, e?: Partial<ConstructorParameters<typeof MeshBasicMaterial>[0]>) => {
      const x = mat(c, e)
      mats.push(x)
      return x
    }
    return {
      geos,
      mats,
      disc: g(new CircleGeometry(1, 28)),
      ring: g(new RingGeometry(0.72, 1, 32)),
      sphere: g(new SphereGeometry(1, 16, 12)),
      tether: g(new CylinderGeometry(0.05, 0.05, 1, 6)),
      bolt: g(new BoxGeometry(0.2, 0.2, 4)),
      spark: g(new SphereGeometry(1, 6, 4)),
      brackets: g(bracketGeometry()),
      red: m('#ff2a1f'),
      white: m('#ffffff'),
      cyan: m('#27e6ff'),
      orange: m('#ff9a1a'),
      float: m('#ff7a18'),
      tetherMat: m('#bfefff', { transparent: true, opacity: 0.7 }),
      boltMat: m('#fff0a0'),
      sparkMat: m('#ffffff'),
      ringMat: m('#ffffff', { transparent: true, depthWrite: false, side: DoubleSide }),
      lockMat: m('#ff3b2f', { depthTest: false, depthWrite: false, transparent: true, side: DoubleSide }),
      dotMat: m('#ffffff', { depthTest: false, depthWrite: false, transparent: true, opacity: 0.45, side: DoubleSide }),
    }
  }, [])
  useEffect(
    () => () => {
      for (const x of res.geos) x.dispose()
      for (const x of res.mats) x.dispose()
    },
    [res],
  )

  // ---- scene objects owned imperatively (the target count is only known from the world)
  const objs = useMemo(() => {
    const root = new Group()
    const air: Group[] = []
    const water: { grp: Group; tether: Mesh; float: Mesh; halo: Mesh; ring: Mesh }[] = []
    const byIndex: (Group | null)[] = []
    for (let i = 0; i < sh.targets.length; i++) {
      const t = sh.targets[i]
      const grp = new Group()
      if (t.kind === 'air') {
        // red / white bullseye, faces the camera
        const outer = new Mesh(res.disc, res.red)
        const mid = new Mesh(res.disc, res.white)
        const inner = new Mesh(res.disc, res.red)
        outer.scale.setScalar(t.r)
        mid.scale.setScalar(t.r * 0.66)
        inner.scale.setScalar(t.r * 0.33)
        mid.position.z = 0.02
        inner.position.z = 0.04
        grp.add(outer, mid, inner)
        air.push(grp)
      } else {
        // glowing sphere + orange ring, tether up to a float on the surface
        const core = new Mesh(res.sphere, res.cyan)
        core.scale.setScalar(t.r * 0.8)
        const ring = new Mesh(res.ring, res.orange)
        ring.scale.setScalar(t.r * 1.25)
        grp.add(core, ring)
        const tether = new Mesh(res.tether, res.tetherMat)
        const float = new Mesh(res.sphere, res.float)
        float.scale.setScalar(0.6)
        // a flat ring around the float: reads from 150 m, shows where to dive
        const halo = new Mesh(res.ring, res.float)
        halo.rotation.x = -Math.PI / 2
        halo.scale.setScalar(2.4)
        root.add(tether, float, halo)
        water.push({ grp, tether, float, halo, ring })
      }
      root.add(grp)
      byIndex.push(grp)
    }
    return { root, air, water, byIndex }
  }, [sh, res])

  const bolts = useMemo(() => {
    const mesh = new InstancedMesh(res.bolt, res.boltMat, MAX_BOLTS)
    mesh.frustumCulled = false
    mesh.count = 0
    return mesh
  }, [res])
  const sparks = useMemo(() => {
    const mesh = new InstancedMesh(res.spark, res.sparkMat, BURSTS * PARTS)
    mesh.frustumCulled = false
    mesh.count = 0
    for (let i = 0; i < BURSTS * PARTS; i++) mesh.setColorAt(i, _c.set('#ffffff'))
    return mesh
  }, [res])
  const rings = useMemo(() => {
    const mesh = new InstancedMesh(res.ring, res.ringMat, BURSTS)
    mesh.frustumCulled = false
    mesh.count = 0
    mesh.setColorAt(0, _c.set('#ffffff'))
    return mesh
  }, [res])
  const reticle = useMemo(() => {
    const lock = new Mesh(res.brackets, res.lockMat)
    const dot = new Mesh(res.disc, res.dotMat)
    for (const o of [lock, dot]) {
      o.renderOrder = 999
      o.frustumCulled = false
      o.visible = false
    }
    return { lock, dot }
  }, [res])

  // burst state (render side only): start time, origin, colour per slot
  const st = useMemo(() => {
    const dirs: Vector3[] = []
    let s = 12345
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
    for (let i = 0; i < PARTS; i++) dirs.push(new Vector3(rnd() * 2 - 1, rnd() * 1.6 - 0.3, rnd() * 2 - 1).normalize().multiplyScalar(4 + rnd() * 7))
    return {
      dirs,
      t0: new Float32Array(BURSTS).fill(-1e9),
      ox: new Float32Array(BURSTS),
      oy: new Float32Array(BURSTS),
      oz: new Float32Array(BURSTS),
      water: new Uint8Array(BURSTS),
      next: 0,
      clock: 0,
      seen: sh.hitSerial,
    }
  }, [sh])

  useFrame(({ camera, clock }, delta) => {
    // burst clock: frame time clamped like the sim's, so a slow frame rate slows the bursts too
    st.clock += Math.min(delta, 0.1)
    const now = st.clock
    const pulseT = clock.elapsedTime
    const time = world.time
    // ---- targets
    let wi = 0
    for (let i = 0; i < sh.targets.length; i++) {
      const t = sh.targets[i]
      const grp = objs.byIndex[i]!
      grp.visible = t.alive
      if (t.kind === 'water') {
        const w = objs.water[wi++]
        w.tether.visible = w.float.visible = w.halo.visible = t.alive
        if (!t.alive) continue
        grp.position.set(t.x, t.y, t.z)
        grp.quaternion.copy(camera.quaternion)
        const sy = heightAt(t.x, t.z, time)
        w.float.position.set(t.x, sy + 0.05, t.z)
        w.halo.position.set(t.x, sy + 0.12, t.z)
        const len = Math.max(0.1, sy - t.y - t.r * 0.6)
        w.tether.position.set(t.x, t.y + t.r * 0.6 + len / 2, t.z)
        w.tether.scale.set(1, len, 1)
        const pulse = 1 + 0.08 * Math.sin(pulseT * 4 + i)
        w.ring.scale.setScalar(t.r * 1.25 * pulse)
      } else if (t.alive) {
        grp.position.set(t.x, t.y, t.z)
        grp.quaternion.copy(camera.quaternion)
      }
    }
    // ---- bolts
    let n = 0
    for (let i = 0; i < MAX_BOLTS; i++) {
      if (!sh.bAlive[i]) continue
      _dir.set(sh.bvx[i], sh.bvy[i], sh.bvz[i])
      if (_dir.lengthSq() < 1e-6) continue
      _dir.normalize()
      _q.setFromUnitVectors(_up, _dir)
      _m.compose(_v.set(sh.bx[i], sh.by[i], sh.bz[i]), _q, ONE)
      bolts.setMatrixAt(n++, _m)
    }
    bolts.count = n
    bolts.instanceMatrix.needsUpdate = true
    // ---- hit bursts: a new serial = a new burst
    while (st.seen < sh.hitSerial) {
      const h = st.seen++ % 8
      const b = st.next++ % BURSTS
      st.t0[b] = now
      st.ox[b] = sh.hitX[h]
      st.oy[b] = sh.hitY[h]
      st.oz[b] = sh.hitZ[h]
      st.water[b] = sh.hitWater[h]
    }
    let sc = 0
    let rc = 0
    for (let b = 0; b < BURSTS; b++) {
      const age = now - st.t0[b]
      if (age < 0 || age > BURST_LIFE) continue
      const k = age / BURST_LIFE
      for (let i = 0; i < PARTS; i++) {
        const d = st.dirs[i]
        _o.position.set(st.ox[b] + d.x * age, st.oy[b] + d.y * age - 6 * age * age, st.oz[b] + d.z * age)
        _o.scale.setScalar(0.9 * (1 - k) + 0.06)
        _o.quaternion.identity()
        _o.updateMatrix()
        sparks.setMatrixAt(sc, _o.matrix)
        sparks.setColorAt(sc, _c.set(i % 3 === 0 ? '#ffffff' : st.water[b] ? '#3fe8ff' : '#ffb02e'))
        sc++
      }
      _o.position.set(st.ox[b], st.oy[b], st.oz[b])
      _o.quaternion.copy(camera.quaternion)
      _o.scale.setScalar(0.8 + 3.6 * Math.sqrt(k))
      _o.updateMatrix()
      rings.setMatrixAt(rc, _o.matrix)
      rings.setColorAt(rc, _c.set(st.water[b] ? '#7ff4ff' : '#ffd45a'))
      rc++
    }
    sparks.count = sc
    sparks.instanceMatrix.needsUpdate = true
    if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true
    rings.count = rc
    rings.instanceMatrix.needsUpdate = true
    if (rings.instanceColor) rings.instanceColor.needsUpdate = true
    // ---- reticle: brackets on the locked target, a faint dot on the aim line otherwise; constant screen size
    const fovK = 2 * Math.tan((((camera as { fov?: number }).fov ?? 60) * Math.PI) / 360)
    const show = world.game.state !== 'CRASHED'
    const l = sh.lock >= 0 ? sh.targets[sh.lock] : null
    reticle.lock.visible = show && !!l
    reticle.dot.visible = show && !l
    if (show && l) {
      reticle.lock.position.set(l.x, l.y, l.z)
      reticle.lock.quaternion.copy(camera.quaternion)
      reticle.lock.scale.setScalar(camera.position.distanceTo(reticle.lock.position) * fovK * RETICLE_FRAC)
    } else if (show) {
      reticle.dot.position.copy(sh.muzzle).addScaledVector(sh.aim, 90)
      reticle.dot.quaternion.copy(camera.quaternion)
      reticle.dot.scale.setScalar(camera.position.distanceTo(reticle.dot.position) * fovK * 0.006)
    }
  })

  return (
    <>
      <primitive object={objs.root} />
      <primitive object={bolts} />
      <primitive object={sparks} />
      <primitive object={rings} />
      <primitive object={reticle.lock} />
      <primitive object={reticle.dot} />
    </>
  )
}
