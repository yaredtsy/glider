import {
  BoxGeometry,
  BufferAttribute,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  Quaternion,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
} from 'three'
import { config } from '../game/config'
import { computeWingPose, makeWingPose } from '../sim/gliderKinematics'
import type { RiderState } from '../sim/rider'
import { mats } from './materials'

const Y = new Vector3(0, 1, 0)
const SPINE_Y = 0.19
const WING_Z = -0.08 // chord reference line (glider frame z) the hinges sit on
const WING_Y = 0.2
const STICK_ROOT_Z = -0.58
const STICK_ROOT_X = 0.085

/** Flat faceted plate from an outline of [x, forward] points; thickness along +Y, centered on y = 0. */
function flatPlate(pts: [number, number][], depth: number, bevel: number, tint = 1): ExtrudeGeometry {
  const shape = new Shape()
  pts.forEach(([x, f], i) => (i === 0 ? shape.moveTo(x, f) : shape.lineTo(x, f)))
  const g = new ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1 })
  g.rotateX(-Math.PI / 2) // (x, f, d) -> (x, d, -f): forward = -Z, thickness = +Y
  g.translate(0, -depth / 2, 0)
  // lighter top faces, darker undersides, mid-tone bevels / edges
  const n = g.getAttribute('normal')
  const col = new Float32Array(n.count * 3)
  const top = new Color('#66727f').multiplyScalar(tint)
  const under = new Color('#3c4652')
  const side = new Color('#5b6777')
  for (let i = 0; i < n.count; i++) {
    const ny = n.getY(i)
    const c = ny > 0.5 ? top : ny < -0.5 ? under : side
    col[i * 3] = c.r
    col[i * 3 + 1] = c.g
    col[i * 3 + 2] = c.b
  }
  g.setAttribute('color', new BufferAttribute(col, 3))
  return g
}

/** Thin emissive strip along the edge a->b of a panel outline (inset toward the trailing side). */
function edgeStrip(a: [number, number], b: [number, number]): BufferGeometry {
  const dx = b[0] - a[0]
  const dz = -(b[1] - a[1])
  const len = Math.hypot(dx, dz)
  const g = new BoxGeometry(len, 0.036, 0.012)
  g.rotateY(Math.atan2(-dz, dx))
  const inset = 0.012
  g.translate((a[0] + b[0]) / 2 + (-dz / len) * inset, 0, -(a[1] + b[1]) / 2 + (dx / len) * inset)
  return g
}

const zRange = (pts: [number, number][]) => [-pts[0][1], -pts[pts.length - 1][1]] as const

export interface GliderModel {
  /** glider frame: forward -Z, up +Y, origin at the rider's hips */
  root: Group
  update(rider: RiderState): void
}

/** Builds the glider hierarchy. Geometry is built once; `update` only sets transforms. */
export function buildGlider(): GliderModel {
  const P = config.glider.panels
  const root = new Group()
  root.name = 'glider'

  // ---- spine plate with a raised ridge, cyan line, harness standoffs
  const spineOutline: [number, number][] = [
    [0.05, 0.62], [0.1, 0.42], [0.1, -0.05], [0.05, -0.28], [-0.05, -0.28], [-0.1, -0.05], [-0.1, 0.42], [-0.05, 0.62],
  ]
  const spine = new Mesh(flatPlate(spineOutline, 0.02, 0.004), mats.plate)
  spine.position.y = SPINE_Y
  root.add(spine)
  const spineTop = SPINE_Y + 0.01 + 0.004
  const ridgeOutline: [number, number][] = [
    [0.03, 0.5], [0.055, 0.35], [0.055, -0.05], [0.03, -0.2], [-0.03, -0.2], [-0.055, -0.05], [-0.055, 0.35], [-0.03, 0.5],
  ]
  const ridge = new Mesh(flatPlate(ridgeOutline, 0.022, 0.004, 1.25), mats.plate)
  ridge.position.y = spineTop + 0.011
  root.add(ridge)
  const ridgeTop = spineTop + 0.022 + 0.004
  const ridgeLine = new Mesh(new BoxGeometry(0.009, 0.004, 0.66), mats.cyan)
  ridgeLine.position.set(0, ridgeTop + 0.001, -0.15)
  root.add(ridgeLine)
  // faint cyan lines along the spine edges
  for (const s of [-1, 1]) {
    const e = new Mesh(new BoxGeometry(0.006, 0.006, 0.7), mats.cyan)
    e.position.set(s * 0.1, SPINE_Y, -0.1)
    root.add(e)
  }
  const standoff = new BoxGeometry(0.03, 0.07, 0.04)
  for (const sx of [-0.06, 0.06])
    for (const z of [-0.4, 0.02]) {
      const m = new Mesh(standoff, mats.gunmetal)
      m.position.set(sx, SPINE_Y - 0.045, z)
      root.add(m)
    }

  // ---- top cable mount (red block + ring), ring centre = config.rider.mountPoint
  const mp = config.rider.mountPoint
  const base = new Mesh(new BoxGeometry(0.12, 0.02, 0.14), mats.gunmetal)
  base.position.set(mp[0], ridgeTop + 0.01, mp[2])
  root.add(base)
  const blockBottom = ridgeTop + 0.02
  const blockTop = mp[1] - 0.045
  const block = new Mesh(new BoxGeometry(0.07, Math.max(0.02, blockTop - blockBottom), 0.09), mats.red)
  block.position.set(mp[0], (blockBottom + blockTop) / 2, mp[2])
  root.add(block)
  const ring = new Mesh(new TorusGeometry(0.035, 0.01, 8, 18), mats.red)
  ring.position.set(mp[0], mp[1], mp[2])
  root.add(ring)

  // ---- wings
  const gap = P.gap
  const innerGeo = flatPlate(P.inner, 0.022, 0.005)
  const midGeo = flatPlate(P.mid, 0.022, 0.005)
  const tipGeo = flatPlate(P.tip, 0.022, 0.005)
  const innerEdge = edgeStrip(P.inner[0], P.inner[1])
  const midEdge = edgeStrip(P.mid[0], P.mid[1])
  const tipEdge = edgeStrip(P.tip[0], P.tip[1])
  const bracketGeo = new BoxGeometry(0.03, 0.034, 1)
  const dotGeo = new CylinderGeometry(0.02, 0.02, 0.055, 12).rotateX(Math.PI / 2)
  const capGeo = new SphereGeometry(0.02, 8, 6)

  /** hinge hardware at the group origin, along the root edge: gunmetal bracket bar with red knuckles at both ends */
  function hardware(g: Group, rootEdge: readonly [number, number]) {
    const [z0, z1] = rootEdge
    const len = Math.abs(z1 - z0)
    const bar = new Mesh(bracketGeo, mats.gunmetal)
    bar.scale.z = len * 0.72
    bar.position.z = (z0 + z1) / 2
    g.add(bar)
    for (const z of [z0 + Math.sign(z1 - z0) * len * 0.12, z1 - Math.sign(z1 - z0) * len * 0.12]) {
      const d = new Mesh(dotGeo, mats.red)
      d.position.z = z
      g.add(d)
    }
    const c = new Mesh(capGeo, mats.red)
    c.position.z = (z0 + z1) / 2
    g.add(c)
  }

  function joint(parent: Group, x: number, panel: BufferGeometry, edge: BufferGeometry, pts: [number, number][]): Group {
    const g = new Group()
    g.rotation.order = 'ZYX'
    g.position.x = x
    const m = new Mesh(panel, mats.plate)
    m.position.x = gap / 2
    const e = new Mesh(edge, mats.cyan)
    e.position.x = gap / 2
    g.add(m, e)
    hardware(g, zRange(pts))
    parent.add(g)
    return g
  }

  const spanOf = (pts: [number, number][]) => Math.max(...pts.map((p) => p[0]))
  const sides: { shoulder: Group; mid: Group; tip: Group }[] = []
  for (const s of [1, -1]) {
    const side = new Group()
    side.position.set(0, WING_Y, WING_Z)
    side.scale.x = s // left wing is the mirror image
    root.add(side)
    const shoulder = joint(side, P.rootX, innerGeo, innerEdge, P.inner)
    const mid = joint(shoulder, gap / 2 + spanOf(P.inner) + gap / 2, midGeo, midEdge, P.mid)
    const tip = joint(mid, gap / 2 + spanOf(P.mid) + gap / 2, tipGeo, tipEdge, P.tip)
    sides.push({ shoulder, mid, tip })
  }

  // ---- control sticks: spine front -> grips, recomputed every frame
  const stickGeo = new CylinderGeometry(0.011, 0.011, 1, 8)
  const gripGeo = new CylinderGeometry(0.024, 0.024, 0.11, 10)
  const ballGeo = new SphereGeometry(0.026, 10, 8)
  const sticks = [-1, 1].map((s) => {
    const rod = new Mesh(stickGeo, mats.gunmetal)
    const grip = new Mesh(gripGeo, mats.redSmooth)
    const ball = new Mesh(ballGeo, mats.red)
    ball.position.set(s * STICK_ROOT_X, SPINE_Y + 0.01, STICK_ROOT_Z)
    root.add(rod, grip, ball)
    return { rod, grip, root: ball.position }
  })

  const pose = makeWingPose()
  const _d = new Vector3()
  const _q = new Quaternion()

  function aim(m: Mesh, from: Vector3, dir: Vector3, len: number, scaleY: boolean) {
    m.position.copy(from).addScaledVector(dir, len / 2)
    m.quaternion.setFromUnitVectors(Y, dir)
    if (scaleY) m.scale.y = len
  }

  function update(rider: RiderState) {
    computeWingPose(rider.fold, pose)
    for (const s of sides) {
      s.shoulder.rotation.set(0, -pose.shoulderSweep, pose.shoulder)
      s.mid.rotation.set(0, -pose.midSweep, pose.mid)
      s.tip.rotation.set(0, -pose.tipSweep, pose.tip)
    }
    for (let i = 0; i < 2; i++) {
      const grip = i === 0 ? rider.gripLeft : rider.gripRight
      const st = sticks[i]
      _d.subVectors(grip, st.root)
      const len = Math.max(1e-4, _d.length())
      _d.divideScalar(len)
      aim(st.rod, st.root, _d, len, true)
      // red handle straddles the grip point along the stick direction
      st.grip.position.copy(grip)
      st.grip.quaternion.copy(_q.setFromUnitVectors(Y, _d))
    }
  }

  return { root, update }
}
