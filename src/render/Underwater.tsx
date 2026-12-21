import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  ConeGeometry,
  Euler,
  CylinderGeometry,
  FogExp2,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three'
import { config } from '../game/config'
import { useQuality, type QualityLevel } from '../game/quality'
import { seabedHeightAt } from '../sim/seabed'
import { heightAt } from '../sim/waves'
import { world } from '../sim/world'
import { updateMotion } from './underwaterMotion'
import { getSunDirection } from './sun'
import { uwConfig, uwState } from './underwaterConfig'
import {
  createFloorUniforms,
  floorFragmentShader,
  floorVertexShader,
  moteFragmentShader,
  moteVertexShader,
} from './underwaterShader'

/** the app's camera near plane, and the one used right at the surface */
const NEAR_NORMAL = 0.2
const NEAR_SURFACE = 0.03
const LEVEL_INDEX: Record<QualityLevel, 0 | 1 | 2> = { low: 0, medium: 1, high: 2 }
const smooth01 = (x: number) => {
  const t = MathUtils.clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}

// ---------------------------------------------------------------------------------------------------------------------
// deterministic scatter
// ---------------------------------------------------------------------------------------------------------------------
/** integer hash of (cell x, cell z, salt) -> [0, 1); the same cell always yields the same objects */
function hash3(ix: number, iz: number, salt: number): number {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

const _m = new Matrix4()
const _q = new Quaternion()
const _qy = new Quaternion()
const _p = new Vector3()
const _s = new Vector3()
const _c = new Color()
const _e = new Euler()
const Y_AXIS = new Vector3(0, 1, 0)
const KELP = ['#2f6b3a', '#3b7d3c', '#4f8a3a', '#2a5e4a']
const CORAL = ['#d9653b', '#e0897a', '#b8559c', '#e2b34a', '#c94f66']
const ROCK = ['#5b6168', '#6c6a62', '#4d555c', '#74706a']

interface Scenery {
  group: Group
  rocks: InstancedMesh
  kelp: InstancedMesh
  coral: InstancedMesh
  radius: number
  cell: number
  cx: number
  cz: number
  dispose: () => void
}

function buildScenery(level: QualityLevel): Scenery {
  const sc = uwConfig.scenery
  const radius = sc.radius[LEVEL_INDEX[level]]
  const cells = (2 * radius + 1) ** 2
  const mat = new MeshLambertMaterial({ flatShading: true })
  const rockG = new IcosahedronGeometry(1, 0)
  const kelpG = new CylinderGeometry(0.05, 0.16, 1, 5, 1, true)
  kelpG.translate(0, 0.5, 0)
  const coralG = new ConeGeometry(0.5, 1, 6, 1)
  coralG.translate(0, 0.5, 0)
  const rocks = new InstancedMesh(rockG, mat, cells * 2)
  const kelp = new InstancedMesh(kelpG, mat, cells * 5)
  const coral = new InstancedMesh(coralG, mat, cells * 4)
  const group = new Group()
  for (const m of [rocks, kelp, coral]) {
    m.frustumCulled = false
    m.count = 0
    group.add(m)
  }
  return {
    group,
    rocks,
    kelp,
    coral,
    radius,
    cell: sc.cell,
    cx: NaN,
    cz: NaN,
    dispose() {
      rockG.dispose()
      kelpG.dispose()
      coralG.dispose()
      mat.dispose()
      rocks.dispose()
      kelp.dispose()
      coral.dispose()
    },
  }
}

/** Re-scatter the instance window around cell (cx, cz). Cheap: ~1500 matrix compositions. */
function fillScenery(s: Scenery, cx: number, cz: number) {
  let nr = 0
  let nk = 0
  let nc = 0
  const R = s.radius
  for (let iz = cz - R; iz <= cz + R; iz++) {
    for (let ix = cx - R; ix <= cx + R; ix++) {
      const wx = (ix + hash3(ix, iz, 1)) * s.cell
      const wz = (iz + hash3(ix, iz, 2)) * s.cell
      const kind = hash3(ix, iz, 3)
      // rocks: most cells, sometimes two (a big one and a small one next to it)
      if (kind < 0.7) {
        const n = hash3(ix, iz, 4) < 0.3 ? 2 : 1
        for (let k = 0; k < n; k++) {
          const sz = (k === 0 ? 0.9 : 0.4) + hash3(ix, iz, 5 + k) * (k === 0 ? 2.8 : 0.9)
          _p.set(wx + k * 1.7, 0, wz - k * 1.2)
          _p.y = seabedHeightAt(_p.x, _p.z) + sz * 0.25
          _s.set(sz * (0.8 + hash3(ix, iz, 8 + k) * 0.6), sz * (0.55 + hash3(ix, iz, 10 + k) * 0.35), sz * (0.8 + hash3(ix, iz, 12 + k) * 0.6))
          _q.setFromAxisAngle(Y_AXIS, hash3(ix, iz, 14 + k) * 6.28)
          _m.compose(_p, _q, _s)
          s.rocks.setMatrixAt(nr, _m)
          _c.set(ROCK[Math.floor(hash3(ix, iz, 16 + k) * ROCK.length)]).multiplyScalar(0.8 + 0.4 * hash3(ix, iz, 18 + k))
          s.rocks.setColorAt(nr, _c)
          nr++
        }
      }
      // kelp: a clump of 3-5 tapered stalks
      const kk = hash3(ix, iz, 20)
      if (kk < 0.5) {
        const n = 3 + Math.floor(hash3(ix, iz, 21) * 3)
        const kx = wx + (hash3(ix, iz, 22) - 0.5) * s.cell * 0.6
        const kz = wz + (hash3(ix, iz, 23) - 0.5) * s.cell * 0.6
        for (let k = 0; k < n; k++) {
          _p.set(kx + (hash3(ix, iz, 24 + k) - 0.5) * 2.4, 0, kz + (hash3(ix, iz, 30 + k) - 0.5) * 2.4)
          _p.y = seabedHeightAt(_p.x, _p.z) - 0.1
          const h = 3.5 + hash3(ix, iz, 36 + k) * 6
          _s.set(0.8 + hash3(ix, iz, 42 + k) * 0.6, h, 0.8 + hash3(ix, iz, 48 + k) * 0.6)
          _q.setFromEuler(_e.set((hash3(ix, iz, 54 + k) - 0.5) * 0.35, 0, (hash3(ix, iz, 60 + k) - 0.5) * 0.35))
          _m.compose(_p, _q, _s)
          s.kelp.setMatrixAt(nk, _m)
          _c.set(KELP[Math.floor(hash3(ix, iz, 66 + k) * KELP.length)])
          s.kelp.setColorAt(nk, _c)
          nk++
        }
      }
      // coral: 2-4 cones of one colour
      if (hash3(ix, iz, 70) < 0.4) {
        const n = 2 + Math.floor(hash3(ix, iz, 71) * 3)
        const px = wx + (hash3(ix, iz, 72) - 0.5) * s.cell * 0.7
        const pz = wz + (hash3(ix, iz, 73) - 0.5) * s.cell * 0.7
        const col = CORAL[Math.floor(hash3(ix, iz, 74) * CORAL.length)]
        for (let k = 0; k < n; k++) {
          _p.set(px + (hash3(ix, iz, 75 + k) - 0.5) * 2.2, 0, pz + (hash3(ix, iz, 80 + k) - 0.5) * 2.2)
          _p.y = seabedHeightAt(_p.x, _p.z) - 0.1
          const r = 0.7 + hash3(ix, iz, 85 + k) * 1.3
          _s.set(r, 0.9 + hash3(ix, iz, 90 + k) * 1.8, r)
          _qy.setFromAxisAngle(Y_AXIS, hash3(ix, iz, 95 + k) * 6.28)
          _m.compose(_p, _qy, _s)
          s.coral.setMatrixAt(nc, _m)
          _c.set(col).multiplyScalar(0.85 + 0.3 * hash3(ix, iz, 100 + k))
          s.coral.setColorAt(nc, _c)
          nc++
        }
      }
    }
  }
  for (const [m, n] of [[s.rocks, nr], [s.kelp, nk], [s.coral, nc]] as const) {
    m.count = n
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }
  s.cx = cx
  s.cz = cz
}

// ---------------------------------------------------------------------------------------------------------------------
// the component
// ---------------------------------------------------------------------------------------------------------------------
/** true while this module has overridden the scene fog (so it knows to restore it once) */
let uwApplied = false
const _above = new Color()
const _shallow = new Color()
const _deep = new Color()

/**
 * Everything dive mode adds to the world that is seen from under the surface. Mounted after the camera rig:
 *  - measures how deep the CAMERA is below the local surface and fades the under-water look in over `fadeM` metres
 *  - blends the scene fog (blue-green, darker and denser with depth) and the sky dome tint, and restores the exact
 *    above-water fog when the camera comes back up
 *  - draws the placeholder sea floor (sand grid following the camera, instanced rocks / kelp / coral) and drifting motes,
 *    all only while the camera is under water
 * The ocean's under-side (the bright rippled ceiling) lives in Ocean.tsx (same grid, swapped material).
 */
export function Underwater() {
  const scene = useThree((s) => s.scene)
  const level = useQuality((s) => s.level)
  const li = LEVEL_INDEX[level]

  const floor = useMemo(() => {
    const f = uwConfig.floor
    const segs = f.segments[li]
    const g = new PlaneGeometry(f.size, f.size, segs, segs)
    g.rotateX(-Math.PI / 2)
    const material = new ShaderMaterial({
      uniforms: createFloorUniforms(),
      vertexShader: floorVertexShader,
      fragmentShader: floorFragmentShader,
      fog: true,
    })
    const mesh = new Mesh(g, material)
    mesh.frustumCulled = false
    mesh.visible = false
    return { mesh, spacing: f.size / segs }
  }, [li])
  useEffect(
    () => () => {
      floor.mesh.geometry.dispose()
      ;(floor.mesh.material as ShaderMaterial).dispose()
    },
    [floor],
  )

  const scenery = useMemo(() => {
    const s = buildScenery(level)
    s.group.visible = false
    return s
  }, [level])
  useEffect(() => () => scenery.dispose(), [scenery])

  const motes = useMemo(() => {
    const n = uwConfig.particles.count[li]
    const g = new BufferGeometry()
    const seed = new Float32Array(n * 12)
    const corner = new Float32Array(n * 8)
    const index = new Uint32Array(n * 6)
    for (let i = 0; i < n; i++) {
      const sx = hash3(i, 1, 7)
      const sy = hash3(i, 2, 7)
      const sz = hash3(i, 3, 7)
      for (let v = 0; v < 4; v++) {
        seed.set([sx, sy, sz], (i * 4 + v) * 3)
        corner.set([v >> 1, (v & 1) * 2 - 1], (i * 4 + v) * 2)
      }
      const o = i * 4
      index.set([o, o + 1, o + 2, o + 1, o + 3, o + 2], i * 6)
    }
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 12), 3))
    g.setAttribute('aSeed', new BufferAttribute(seed, 3))
    g.setAttribute('aCorner', new BufferAttribute(corner, 2))
    g.setIndex(new BufferAttribute(index, 1))
    const m = uwConfig.motion
    const material = new ShaderMaterial({
      uniforms: {
        uCam: { value: new Vector3() },
        uVel: { value: new Vector3() },
        uRes: { value: new Vector2(800, 600) },
        uBox: { value: uwConfig.particles.box },
        uTime: { value: 0 },
        uPx: { value: 800 },
        uStreak: { value: 0 },
        uMaxLen: { value: m.streakMax },
        uWidth: { value: m.streakWidth },
        uColor: { value: new Color('#d6fbff') },
        uAmt: { value: 0 },
        uAlpha: { value: m.alphaLow },
      },
      vertexShader: moteVertexShader,
      fragmentShader: moteFragmentShader,
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
    })
    const pts = new Mesh(g, material)
    pts.frustumCulled = false
    pts.visible = false
    return pts
  }, [li])
  useEffect(
    () => () => {
      motes.geometry.dispose()
      ;(motes.material as ShaderMaterial).dispose()
    },
    [motes],
  )

  useFrame(({ camera, gl }, delta) => {
    const t = world.time
    const cp = camera.position
    const depth = heightAt(cp.x, cp.z, t) - cp.y
    const amount = smooth01(depth / uwConfig.fadeM)
    uwState.depth = depth
    uwState.amount = amount
    uwState.under = depth > 0
    updateMotion(camera as PerspectiveCamera, depth > 0 ? amount : 0, Math.min(0.1, delta))
    // a camera skimming the surface (either side) would clip the water in front of it with the 0.2 m near plane and see
    // straight through to the sea floor: pull the near plane in while it is within 0.8 m of the surface
    const near = Math.abs(depth) < 0.8 ? NEAR_SURFACE : NEAR_NORMAL
    const pc = camera as PerspectiveCamera
    if (pc.near !== near && pc.isPerspectiveCamera) {
      pc.near = near
      pc.updateProjectionMatrix()
    }
    ;(window as unknown as { __uw?: unknown }).__uw = uwState // diagnostics for the drive / shots scripts

    // ---- fog colour / density, and the colour the sky dome is tinted to
    const k = MathUtils.clamp(depth / uwConfig.deepM, 0, 1)
    _shallow.set(uwConfig.fogShallow)
    _deep.set(uwConfig.fogDeep)
    uwState.color.copy(_shallow).lerp(_deep, k)
    const fog = scene.fog as FogExp2 | null
    if (fog) {
      if (amount > 0) {
        _above.set(config.environment.fogColor)
        fog.color.copy(_above).lerp(uwState.color, amount)
        const uwDensity = uwConfig.densityShallow + (uwConfig.densityDeep - uwConfig.densityShallow) * k
        fog.density = config.environment.fogDensity + (uwDensity - config.environment.fogDensity) * amount
        uwApplied = true
      } else if (uwApplied) {
        // back above the water: restore the exact above-water fog (Environment re-writes the density every frame)
        fog.color.set(config.environment.fogColor)
        fog.density = config.environment.fogDensity
        uwApplied = false
      }
    }

    // ---- the sea floor, its scenery and the motes: only while the camera is under water
    const under = uwState.under
    // the GLSL sea floor and its rocks / kelp / coral only know the open sea; other maps draw their own ground (Terrain.tsx)
    const open = world.map.openSea
    floor.mesh.visible = under && open
    scenery.group.visible = under && open
    motes.visible = under
    if (!under) return
    const sp = floor.spacing
    floor.mesh.position.set(Math.round(cp.x / sp) * sp, 0, Math.round(cp.z / sp) * sp)
    const fu = (floor.mesh.material as ShaderMaterial).uniforms
    fu.uTime.value = t
    getSunDirection(fu.uSunDir.value as Vector3)
    const cx = Math.floor(cp.x / scenery.cell)
    const cz = Math.floor(cp.z / scenery.cell)
    if (open && (cx !== scenery.cx || cz !== scenery.cz)) fillScenery(scenery, cx, cz)
    const mu = (motes.material as ShaderMaterial).uniforms
    ;(mu.uCam.value as Vector3).copy(cp)
    mu.uTime.value = t
    mu.uAmt.value = amount
    ;(mu.uVel.value as Vector3).copy(uwState.vel)
    mu.uStreak.value = uwConfig.motion.streakTime
    mu.uAlpha.value = uwConfig.motion.alphaLow + (uwConfig.motion.alphaFull - uwConfig.motion.alphaLow) * uwState.fx01
    gl.getDrawingBufferSize(mu.uRes.value as Vector2)
    mu.uPx.value = gl.domElement.height / (2 * Math.tan((((camera as { fov?: number }).fov ?? 60) * Math.PI) / 360))
  })

  return (
    <>
      <primitive object={floor.mesh} />
      <primitive object={scenery.group} />
      <primitive object={motes} />
    </>
  )
}
