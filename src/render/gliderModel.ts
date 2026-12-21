import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  Object3D,
  Quaternion,
  TorusGeometry,
  Vector3,
} from 'three'
import { config } from '../game/config'
import { computeRenderWingPose, diveBlend, diveEase, makeWingPose } from '../sim/gliderKinematics'
import type { RiderState } from '../sim/rider'
import { mats } from './materials'
import { COL, deckSlab, merge, topPlate, type Pt } from './plates'

const Y = new Vector3(0, 1, 0)
const SPINE_Y = 0.19
const STICK_ROOT_Z = -0.6
const STICK_ROOT_X = 0.05
const T = 0.02 // panel thickness
const BEVEL = 0.004
const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}

export interface GliderModel {
  /** glider frame: forward -Z, up +Y, origin at the rider's hips */
  root: Group
  /** the two wing-tip anchors (on the orange tip fins; render-side anchors for the under-water bubble trails) */
  tips: Object3D[]
  update(rider: RiderState): void
}

/** a thin parallelogram strip along an edge (x0,z0)-(x1,z1), `w0..w1` aft of it */
function strip(x0: number, z0: number, x1: number, z1: number, w0: number, w1: number): Pt[] {
  return [
    [x0, z0 + w0],
    [x1, z1 + w0],
    [x1, z1 + w1],
    [x0, z0 + w1],
  ]
}

/**
 * Builds one rigid panel (inner, outer or tip fin) as ONE merged mesh: the navy deck, an orange leading edge strip plus a white stripe,
 * dark grey trailing-edge flap segments, a few panel lines and a decal. Coordinates: x along the span from the hinge, z aft, relative
 * to the joint level.
 */
function panelGeometry(i: number): BufferGeometry {
  const W = config.glider.wing
  const L = [W.humerus, W.forearm, W.hand][i]
  const le0 = W.le[i], le1 = W.le[i + 1]
  const te0 = W.te[i], te1 = W.te[i + 1]
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t
  const lez = (x: number) => lerp(le0, le1, x / L)
  const tez = (x: number) => lerp(te0, te1, x / L)
  const parts: BufferGeometry[] = []
  const line = (x0: number, x1: number, f0: number, f1: number) => {
    // a panel line from chord fraction f0 at x0 to f1 at x1
    const z0 = lerp(lez(x0), tez(x0), f0)
    const z1 = lerp(lez(x1), tez(x1), f1)
    parts.push(deckSlab(strip(x0, z0, x1, z1, -0.004, 0.004), T + 0.0024, 0, COL.line))
  }
  if (i < 2) {
    parts.push(deckSlab([[0, le0], [L, le1], [L, te1], [0, te0]], T, BEVEL, COL.navy))
    const dz = T + 0.0024
    parts.push(deckSlab(strip(0, le0, L, le1, 0, 0.034), dz, 0, COL.orange))
    parts.push(deckSlab(strip(0, le0, L, le1, 0.046, 0.064), dz, 0, COL.white))
    // trailing-edge flap segments (dark grey), two per panel with a seam
    const fw = 0.1
    const xm = L * 0.5
    parts.push(deckSlab([[0.004, te0 - fw], [xm - 0.004, tez(xm) - fw], [xm - 0.004, tez(xm)], [0.004, te0]], dz, 0, COL.flap))
    parts.push(deckSlab([[xm + 0.004, tez(xm) - fw], [L - 0.004, te1 - fw], [L - 0.004, te1], [xm + 0.004, tez(xm)]], dz, 0, COL.flap))
    if (i === 1) parts.push(deckSlab(strip(0.004, te0 - fw - 0.03, L - 0.004, te1 - fw - 0.03, 0, 0.022), dz, 0, COL.orange))
    // panel lines: a spanwise seam and a chordwise one
    line(0.03, L - 0.03, 0.5, 0.5)
    parts.push(deckSlab([[L * 0.5 - 0.003, lez(L * 0.5) + 0.09], [L * 0.5 + 0.003, lez(L * 0.5) + 0.09], [L * 0.5 + 0.003, tez(L * 0.5) - fw - 0.04], [L * 0.5 - 0.003, tez(L * 0.5) - fw - 0.04]], dz, 0, COL.line))
    if (i === 0) {
      // decals: a white triangle and a small orange one near the root
      parts.push(deckSlab([[0.07, le0 + 0.2], [0.13, le0 + 0.2], [0.1, le0 + 0.14]], dz, 0, COL.white))
      parts.push(deckSlab([[0.16, te0 - 0.2], [0.22, te0 - 0.2], [0.19, te0 - 0.26]], dz, 0, COL.orange))
    }
  } else {
    // swept orange tip fin: a flag with its trailing point aft
    const [tx, tz] = W.tipPoint
    const outline: Pt[] = [[0, le0], [L, le1], [tx, tz], [0, te0]]
    parts.push(deckSlab(outline, T, BEVEL, COL.orange))
    const dz = T + 0.0024
    parts.push(deckSlab(strip(0.004, le0, L, le1, 0.0, 0.016), dz, 0, COL.white))
    parts.push(deckSlab([[0.06, te0 - 0.03], [0.13, te0 - 0.03], [0.1, te0 - 0.1]], dz, 0, COL.navyDark))
  }
  return merge(parts)
}

/**
 * Builds the glider hierarchy: the navy armoured backpack with its two thruster pylons and the tow mount, the control sticks, and two wings
 * of three rigid panels each (inner on the humerus, outer on the forearm, orange tip fin on the hand). Built once.
 */
export function buildGlider(): GliderModel {
  const W = config.glider.wing
  const R = config.glider.render
  const root = new Group()
  root.name = 'glider'
  const hull = new Group() // pack, pylons, mount
  root.add(hull)

  // ---- backpack: a faceted navy spine armour that tapers toward the hips (forward = +f in the outlines)
  const packParts: BufferGeometry[] = []
  const layer = (pts: Pt[], y0: number, h: number, color = COL.navy) => {
    const g = topPlate(pts, h, 0.004, color)
    g.translate(0, y0, 0)
    packParts.push(g)
  }
  layer([[0.07, 0.62], [0.13, 0.46], [0.13, 0.12], [0.1, -0.08], [0.06, -0.3], [-0.06, -0.3], [-0.1, -0.08], [-0.13, 0.12], [-0.13, 0.46], [-0.07, 0.62]], SPINE_Y, 0.05)
  layer([[0.05, 0.5], [0.095, 0.38], [0.095, 0.02], [0.055, -0.2], [-0.055, -0.2], [-0.095, 0.02], [-0.095, 0.38], [-0.05, 0.5]], SPINE_Y + 0.05, 0.042, COL.navyLight)
  layer([[0.026, 0.42], [0.042, 0.3], [0.042, -0.04], [0.022, -0.16], [-0.022, -0.16], [-0.042, -0.04], [-0.042, 0.3], [-0.026, 0.42]], SPINE_Y + 0.092, 0.03)
  const packTop = SPINE_Y + 0.122
  // orange centre seam and two side seams on the pack
  packParts.push(topPlate([[0.006, 0.38], [-0.006, 0.38], [-0.006, -0.12], [0.006, -0.12]], 0.003, 0, COL.orange).translate(0, packTop, 0))
  for (const sx of [-1, 1]) {
    packParts.push(topPlate([[sx * 0.092, 0.34], [sx * 0.098, 0.34], [sx * 0.098, 0.02], [sx * 0.092, 0.02]], 0.003, 0, COL.orange).translate(0, SPINE_Y + 0.093, 0))
  }
  hull.add(new Mesh(merge(packParts), mats.panel))

  // thruster pylons running down the back with a dark nozzle (and a small orange glow) at the end
  const pylonGeo = new BoxGeometry(0.034, 0.038, 0.62)
  const nozzleGeo = new CylinderGeometry(0.024, 0.016, 0.08, 6).rotateX(Math.PI / 2) // wide end aft
  const glowGeo = new CylinderGeometry(0.014, 0.014, 0.004, 6).rotateX(Math.PI / 2)
  for (const sx of [-1, 1]) {
    const pylon = new Mesh(pylonGeo, mats.gunmetal)
    pylon.position.set(sx * 0.075, SPINE_Y + 0.07, 0.15)
    hull.add(pylon)
    const nozzle = new Mesh(nozzleGeo, mats.webbing)
    nozzle.position.set(sx * 0.075, SPINE_Y + 0.07, 0.5)
    hull.add(nozzle)
    const glow = new Mesh(glowGeo, mats.nozzleGlow)
    glow.position.set(sx * 0.075, SPINE_Y + 0.07, 0.542)
    hull.add(glow)
  }

  // ---- top cable mount (base + tower + orange ring), ring centre = config.rider.mountPoint
  const mp = config.rider.mountPoint
  const base = new Mesh(new BoxGeometry(0.1, 0.02, 0.14), mats.gunmetal)
  base.position.set(mp[0], packTop + 0.01, mp[2])
  hull.add(base)
  const blockBottom = packTop + 0.02
  const blockTop = mp[1] - 0.045
  const block = new Mesh(new BoxGeometry(0.05, Math.max(0.02, blockTop - blockBottom), 0.07), mats.gunmetal)
  block.position.set(mp[0], (blockBottom + blockTop) / 2, mp[2])
  hull.add(block)
  const ring = new Mesh(new TorusGeometry(0.035, 0.01, 6, 14), mats.orange)
  ring.position.set(mp[0], mp[1], mp[2])
  hull.add(ring)

  // ---- wings: three rigid panels per side, hinged on their chord-wise edges
  const span = [W.humerus, W.forearm, W.hand]
  const panelGeo = [0, 1, 2].map(panelGeometry)
  const blockGeo = new BoxGeometry(0.07, 0.014, 0.1)
  const pin = R.pin
  const tips: Object3D[] = []
  const sides: { shoulder: Group; elbow: Group; wrist: Group; blocks: Mesh[] }[] = []

  for (const s of [1, -1]) {
    const side = new Group()
    side.scale.x = s // left wing is the mirror image
    side.name = 'wing'
    root.add(side)

    const shoulder = new Group()
    shoulder.position.set(W.root[0], W.root[1], W.root[2])
    side.add(shoulder)
    const elbow = new Group()
    elbow.position.set(span[0], -pin[0], 0)
    shoulder.add(elbow)
    const wrist = new Group()
    wrist.position.set(span[1], pin[1], 0)
    elbow.add(wrist)

    const m0 = new Mesh(panelGeo[0], mats.panel)
    shoulder.add(m0)
    const m1 = new Mesh(panelGeo[1], mats.panel)
    m1.position.y = pin[0]
    elbow.add(m1)
    const m2 = new Mesh(panelGeo[2], mats.panel)
    m2.position.y = -pin[1]
    wrist.add(m2)

    // flat compact hinge blocks on the underside of each hinge, and the root block at the shoulder
    const rootBlock = new Mesh(blockGeo, mats.gunmetal)
    rootBlock.position.set(-0.01, -0.02, 0.3)
    rootBlock.scale.set(1.3, 1, 3)
    shoulder.add(rootBlock)
    const b1 = new Mesh(blockGeo, mats.gunmetal)
    b1.position.set(span[0], -0.02, 0.47)
    shoulder.add(b1)
    const b2 = new Mesh(blockGeo, mats.gunmetal)
    b2.position.set(span[1], pin[0] - 0.02, 0.64)
    b2.scale.set(1, 1, 0.9)
    elbow.add(b2)

    // wing-tip anchor on the tip fin, at the middle of its outer edge
    const tip = new Object3D()
    tip.position.set(span[2] * 0.98, -pin[1], (W.le[3] + W.tipPoint[1]) / 2)
    wrist.add(tip)
    tips.push(tip)
    sides.push({ shoulder, elbow, wrist, blocks: [rootBlock, b1, b2] })
  }

  // ---- control sticks: spine front -> grips, recomputed every frame
  const stickGeo = new CylinderGeometry(0.011, 0.011, 1, 6)
  const gripGeo = new CylinderGeometry(0.024, 0.024, 0.11, 8)
  const ballGeo = new BoxGeometry(0.04, 0.04, 0.04)
  const sticks = [-1, 1].map((s) => {
    const rod = new Mesh(stickGeo, mats.gunmetal)
    const grip = new Mesh(gripGeo, mats.orangeSmooth)
    const ball = new Mesh(ballGeo, mats.orange)
    ball.position.set(s * STICK_ROOT_X, SPINE_Y + 0.01, STICK_ROOT_Z)
    root.add(rod, grip, ball)
    return { rod, grip, ball, root: ball.position }
  })

  const pose = makeWingPose()
  const _d = new Vector3()
  const _q = new Quaternion()

  function update(rider: RiderState) {
    // a stowed wing that has to dive (boat under water, rider on the deck) unfolds first, so the panels never swing through the body
    const fold = rider.dive > 0 ? rider.fold + (1 - rider.fold) * smooth(rider.dive / 0.3) : rider.fold
    // unfolding: the slabs first slide apart (right one under the left one), then the panels swing open while the shoulders come back to the root
    const slideEnd = R.slideEnd
    const poseFold = Math.min(1, Math.max(0, (fold - slideEnd) / (1 - slideEnd)))
    computeRenderWingPose(poseFold, pose, rider.dive)
    const D = config.glider.dive
    const sb = rider.dive > 0 ? diveBlend(rider.dive, D.shoulder) : 0
    const out = smooth(fold / slideEnd)
    const back = smooth((fold - slideEnd) / (config.glider.fold.displayFold + 0.1 - slideEnd))
    const showBlocks = fold > 0.3 || rider.dive > 0
    sides.forEach((sd, si) => {
      sd.shoulder.quaternion.copy(pose.shoulder)
      sd.elbow.quaternion.copy(pose.elbow)
      sd.wrist.quaternion.copy(pose.wrist)
      for (const b of sd.blocks) b.visible = showBlocks
      const pk = R.packedShoulder[si]
      for (let a = 0; a < 3; a++) {
        let v: number
        if (a === 0) v = pk[0] + (R.slideX - pk[0]) * out + (W.root[0] - R.slideX) * back
        else v = pk[a] + (W.root[a] - pk[a]) * back
        sd.shoulder.position.setComponent(a, v + (D.slide[a] - v) * sb)
      }
    })
    const e = rider.dive > 0 ? diveEase(rider.dive) : 0
    for (let i = 0; i < 2; i++) {
      const grip = i === 0 ? rider.gripLeft : rider.gripRight
      const st = sticks[i]
      _d.subVectors(grip, st.root)
      const len = Math.max(1e-4, _d.length())
      _d.divideScalar(len)
      st.rod.position.copy(st.root).addScaledVector(_d, len / 2)
      st.rod.quaternion.setFromUnitVectors(Y, _d)
      st.rod.scale.y = len
      st.grip.position.copy(grip)
      st.grip.quaternion.copy(_q.setFromUnitVectors(Y, _d))
      // the sticks retract into the tucked hands as the dive builds
      const k = 1 - e
      st.rod.scale.x = st.rod.scale.z = k
      st.grip.scale.setScalar(k)
      st.ball.scale.setScalar(k)
      st.rod.visible = st.grip.visible = st.ball.visible = k > 0.02
    }
  }

  return { root, tips, update }
}
