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

/** a hexagonal bolt head, flat colour */
function bolt(x: number, z: number, r: number, h: number, color = COL.line): BufferGeometry {
  const pts: Pt[] = []
  for (let k = 0; k < 6; k++) pts.push([x + r * Math.cos((k * Math.PI) / 3), z + r * Math.sin((k * Math.PI) / 3)])
  return deckSlab(pts, h, 0, color)
}

/**
 * Builds one rigid panel (inner, outer or tip fin) as TWO merged meshes: the navy deck with the orange leading edge, a white stripe, panel lines,
 * bolts and decals, and the separate trailing-edge flap surfaces (a small gap and a step below the deck, like the reference back view).
 * Coordinates: x along the span from the hinge, z aft, relative to the joint level.
 */
function panelGeometry(i: number): { base: BufferGeometry; flap: BufferGeometry | null } {
  const W = config.glider.wing
  const L = [W.humerus, W.forearm, W.hand][i]
  const le0 = W.le[i], le1 = W.le[i + 1]
  const te0 = W.te[i], te1 = W.te[i + 1]
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t
  const lez = (x: number) => lerp(le0, le1, x / L)
  const tez = (x: number) => lerp(te0, te1, x / L)
  const parts: BufferGeometry[] = []
  const dz = T + 0.0024
  if (i < 2) {
    const fw = 0.12 // flap chord
    const gap = 0.008
    const bz0 = te0 - fw - gap, bz1 = te1 - fw - gap // deck trailing edge
    parts.push(deckSlab([[0, le0], [L, le1], [L, bz1], [0, bz0]], T, BEVEL, COL.navy))
    parts.push(deckSlab(strip(0, le0, L, le1, 0, 0.034), dz, 0, COL.orange))
    parts.push(deckSlab(strip(0, le0, L, le1, 0.046, 0.064), dz, 0, COL.white))
    // panel lines: a spanwise seam, a chordwise one and a short diagonal
    const zc = (x: number, f: number) => lerp(lez(x), bz0 + (bz1 - bz0) * (x / L), f)
    parts.push(deckSlab(strip(0.03, zc(0.03, 0.55), L - 0.03, zc(L - 0.03, 0.55), -0.004, 0.004), dz, 0, COL.line))
    parts.push(deckSlab([[L * 0.5 - 0.003, lez(L * 0.5) + 0.1], [L * 0.5 + 0.003, lez(L * 0.5) + 0.1], [L * 0.5 + 0.003, lerp(bz0, bz1, 0.5) - 0.03], [L * 0.5 - 0.003, lerp(bz0, bz1, 0.5) - 0.03]], dz, 0, COL.line))
    parts.push(deckSlab(strip(0.04, zc(0.04, 0.8), L * 0.45, zc(L * 0.45, 0.62), -0.003, 0.003), dz, 0, COL.line))
    // bolts along the leading edge and the hinge lines
    for (const [x, f] of [[0.05, 0.3], [L - 0.05, 0.3], [L - 0.05, 0.85], [0.05, 0.85]] as [number, number][]) parts.push(bolt(x, zc(x, f), 0.011, dz + 0.002))
    if (i === 0) {
      parts.push(deckSlab([[0.1, le0 + 0.2], [0.16, le0 + 0.2], [0.13, le0 + 0.14]], dz, 0, COL.white))
      parts.push(deckSlab([[0.2, bz0 - 0.1], [0.26, bz0 - 0.1], [0.23, bz0 - 0.16]], dz, 0, COL.orange))
    }
    // flaps: inner = dark grey with a white stripe at the root end, outer = orange; two segments each with a seam
    const xm = L * 0.55
    const fz = (x: number) => tez(x)
    const fcol = i === 0 ? COL.flap : COL.orange
    const fl: BufferGeometry[] = [
      deckSlab([[0.004, fz(0) - fw], [xm - 0.004, fz(xm) - fw], [xm - 0.004, fz(xm)], [0.004, fz(0)]], T - 0.004, 0.002, fcol),
      deckSlab([[xm + 0.004, fz(xm) - fw], [L - 0.004, fz(L) - fw], [L - 0.004, fz(L)], [xm + 0.004, fz(xm)]], T - 0.004, 0.002, fcol),
    ]
    if (i === 0) fl.push(deckSlab([[0.02, fz(0) - fw + 0.012], [0.05, fz(0) - fw + 0.012], [0.05, fz(0) - 0.012], [0.02, fz(0) - 0.012]], T, 0, COL.white))
    fl.push(bolt(0.06, fz(0.06) - fw * 0.5, 0.009, T))
    return { base: merge(parts), flap: merge(fl) }
  }
  // swept orange winglet: a flag with its trailing point aft, canted up by the wrist hinge
  const [tx, tz] = W.tipPoint
  parts.push(deckSlab([[0, le0], [L, le1], [tx, tz], [0, te0]], T, BEVEL, COL.orange))
  parts.push(deckSlab(strip(0.004, le0, L, le1, 0.0, 0.016), dz, 0, COL.white))
  parts.push(deckSlab([[0.07, te0 - 0.04], [0.15, te0 - 0.04], [0.11, te0 - 0.12]], dz, 0, COL.navyDark))
  parts.push(bolt(0.05, le0 + 0.12, 0.009, dz))
  return { base: merge(parts), flap: null }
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

  // ---- backpack: a shield-shaped navy pack, wide across the shoulders, tapering to a point at the lower back (forward = +f in the outlines)
  const packParts: BufferGeometry[] = []
  const layer = (pts: Pt[], y0: number, h: number, color = COL.navy) => {
    const g = topPlate(pts, h, 0.004, color)
    g.translate(0, y0, 0)
    packParts.push(g)
  }
  layer([[0.1, 0.58], [0.165, 0.5], [0.16, 0.2], [0.1, -0.06], [0.04, -0.34], [-0.04, -0.34], [-0.1, -0.06], [-0.16, 0.2], [-0.165, 0.5], [-0.1, 0.58]], SPINE_Y, 0.05)
  layer([[0.07, 0.5], [0.12, 0.42], [0.115, 0.1], [0.07, -0.12], [0.03, -0.28], [-0.03, -0.28], [-0.07, -0.12], [-0.115, 0.1], [-0.12, 0.42], [-0.07, 0.5]], SPINE_Y + 0.05, 0.042, COL.navyLight)
  layer([[0.035, 0.44], [0.05, 0.34], [0.05, -0.02], [0.025, -0.18], [-0.025, -0.18], [-0.05, -0.02], [-0.05, 0.34], [-0.035, 0.44]], SPINE_Y + 0.092, 0.03)
  const packTop = SPINE_Y + 0.122
  const flat = (pts: Pt[], h: number, c: typeof COL.orange) => packParts.push(topPlate(pts, h, 0, c).translate(0, packTop, 0))
  flat([[0.007, 0.1], [-0.007, 0.1], [-0.007, -0.1], [0.007, -0.1]], 0.003, COL.orange) // orange seam low on the spine
  flat([[0.011, 0.3], [-0.011, 0.3], [-0.011, 0.0], [0.011, 0.0]], 0.004, COL.line) // vertical slot / vent
  flat([[0.02, 0.34], [-0.02, 0.34], [-0.02, 0.3], [0.02, 0.3]], 0.006, COL.flap)
  // two-port module at the top of the pack
  for (const sx of [-1, 1]) {
    const pts: Pt[] = []
    for (let k = 0; k < 6; k++) pts.push([sx * 0.03 + 0.016 * Math.cos((k * Math.PI) / 3), 0.5 + 0.016 * Math.sin((k * Math.PI) / 3)])
    packParts.push(topPlate(pts, 0.012, 0, COL.dark).translate(0, SPINE_Y + 0.092, 0))
  }
  hull.add(new Mesh(merge(packParts), mats.panel))

  // two long thruster pylons from under the pack down past the knees to spike tips, ringed segments near the top
  const pylonGeo = new CylinderGeometry(0.017, 0.017, 0.74, 6).rotateX(Math.PI / 2)
  const ringGeo2 = new CylinderGeometry(0.027, 0.027, 0.028, 6).rotateX(Math.PI / 2)
  const spikeGeo = new CylinderGeometry(0.017, 0.002, 0.2, 6).rotateX(Math.PI / 2).rotateY(Math.PI)
  const glowGeo = new CylinderGeometry(0.02, 0.02, 0.004, 6).rotateX(Math.PI / 2)
  for (const sx of [-1, 1]) {
    const x = sx * 0.085
    const y = SPINE_Y + 0.02
    const pylon = new Mesh(pylonGeo, mats.gunmetal)
    pylon.position.set(x, y, 0.37)
    hull.add(pylon)
    for (const z of [-0.06, 0.0, 0.06, 0.12]) {
      const ring = new Mesh(ringGeo2, z === 0 || z === 0.12 ? mats.gunmetal : mats.webbing)
      ring.position.set(x, y, z)
      hull.add(ring)
    }
    const spike = new Mesh(spikeGeo, mats.gunmetal)
    spike.position.set(x, y, 0.84)
    hull.add(spike)
    const glow = new Mesh(glowGeo, mats.nozzleGlow)
    glow.position.set(x, y, -0.07)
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

  // ---- wings: three rigid panels per side, hinged on their chord-wise edges, pivoting on a shoulder pod
  const span = [W.humerus, W.forearm, W.hand]
  const panels = [0, 1, 2].map(panelGeometry)
  const blockGeo = new BoxGeometry(0.05, 0.012, 0.08)
  const bracketGeo = new BoxGeometry(0.03, 0.008, 0.034)
  const podGeo = merge([
    deckSlab([[0.1, -0.04], [0.17, -0.07], [0.22, 0.04], [0.21, 0.26], [0.15, 0.35], [0.1, 0.3]], 0.07, 0.012, COL.navy),
    deckSlab([[0.115, -0.0], [0.17, -0.03], [0.195, 0.05], [0.19, 0.24], [0.15, 0.31], [0.115, 0.27]], 0.082, 0.006, COL.navyLight),
  ])
  const capGeo = new CylinderGeometry(0.034, 0.034, 0.024, 10)
  const pin = R.pin
  const tips: Object3D[] = []
  const sides: { shoulder: Group; elbow: Group; wrist: Group; deck: Object3D[] }[] = []

  for (const s of [1, -1]) {
    const side = new Group()
    side.scale.x = s // left wing is the mirror image
    side.name = 'wing'
    root.add(side)

    // shoulder pivot pod on the pack's upper corner, with the round pivot bolt cap: stays put, the wing pivots on it
    const pod = new Mesh(podGeo, mats.panel)
    pod.position.set(0, W.root[1] + 0.05, W.root[2])
    side.add(pod)
    const cap = new Mesh(capGeo, mats.gunmetal)
    cap.position.set(0.155, W.root[1] + 0.105, W.root[2] + 0.13)
    side.add(cap)

    const shoulder = new Group()
    shoulder.position.set(W.root[0], W.root[1], W.root[2])
    side.add(shoulder)
    const elbow = new Group()
    elbow.position.set(span[0], pin[0], 0)
    shoulder.add(elbow)
    const wrist = new Group()
    wrist.position.set(span[1], -pin[1], 0)
    elbow.add(wrist)

    const deck: Object3D[] = []
    const frames = [shoulder, elbow, wrist]
    const offs = [0, -pin[0], pin[1]]
    panels.forEach((pg, k) => {
      const m = new Mesh(pg.base, mats.panel)
      m.userData.tip = k === 2
      m.position.y = offs[k]
      frames[k].add(m)
      deck.push(m)
      if (pg.flap) {
        const f = new Mesh(pg.flap, mats.panel)
        f.position.y = offs[k] - 0.005 // a step below the deck
        f.userData.tip = k === 2
        frames[k].add(f)
        deck.push(f)
      }
    })

    // hinge brackets across each hinge line and flat hinge blocks under it (in groups that follow the chord telescoping)
    const g1 = new Group(), g2 = new Group()
    shoulder.add(g1)
    elbow.add(g2)
    deck.push(g1, g2)
    for (const [fr, x, zs, yo] of [[g1, span[0], [0.32, 0.56], 0.012], [g2, span[1], [0.58, 0.68], -pin[0] + 0.012]] as [Group, number, number[], number][])
      for (const z of zs) {
        const br = new Mesh(bracketGeo, mats.gunmetal)
        br.position.set(x, yo, z)
        fr.add(br)
      }
    const b1 = new Mesh(blockGeo, mats.gunmetal)
    b1.position.set(span[0], -0.02, 0.47)
    g1.add(b1)
    const b2 = new Mesh(blockGeo, mats.gunmetal)
    b2.position.set(span[1], pin[0] - 0.02, 0.64)
    g2.add(b2)

    // wing-tip anchor on the winglet, at the middle of its outer edge
    const tip = new Object3D()
    tip.position.set(span[2] * 0.98, -pin[1], (W.le[3] + W.tipPoint[1]) / 2)
    wrist.add(tip)
    tips.push(tip)
    sides.push({ shoulder, elbow, wrist, deck })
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
const _p = new Vector3()

  function update(rider: RiderState) {
    // a stowed wing that has to dive (boat under water, rider on the deck) unfolds first, so the panels never swing through the body
    const fold = rider.dive > 0 ? rider.fold + (1 - rider.fold) * smooth(rider.dive / 0.3) : rider.fold
    computeRenderWingPose(fold, pose, rider.dive)
    // stowed, the panel chords telescope (plates slide under each other) so the closed wing is slim
    const tel = smooth((fold - 0.4) / 0.6)
    const chord = R.packedChord + (1 - R.packedChord) * tel
    const spanK = R.packedSpan + (1 - R.packedSpan) * tel
    const tipK = R.packedTip + (1 - R.packedTip) * tel
    // the shoulder sits out from the pod while the wing hangs (eases in on the unfold); the winglet turns about its leading-edge end
    // (translation p - R p, gated off for the dive: fold is 1 by dive 0.3 and the open pose has only a Z turn about the hinge line)
    const hang = 1 - smooth(fold / 0.45)
    const kPivot = rider.dive > 0 ? 1 - smooth(rider.dive / 0.3) : 1
    const pz = chord * R.tipPivot + 0.2 * (1 - chord)
    const D = config.glider.dive
    const sb = rider.dive > 0 ? diveBlend(rider.dive, D.shoulder) : 0
    for (const sd of sides) {
      sd.shoulder.quaternion.copy(pose.shoulder)
      sd.elbow.quaternion.copy(pose.elbow)
      sd.wrist.quaternion.copy(pose.wrist)
      for (let a = 0; a < 3; a++) sd.shoulder.position.setComponent(a, W.root[a] + (D.slide[a] - W.root[a]) * sb + R.packedOffset[a] * hang)
      sd.elbow.position.x = W.humerus * spanK
      _p.set(0, 0, pz).sub(_d.set(0, 0, pz).applyQuaternion(pose.wrist)).multiplyScalar(kPivot)
      sd.wrist.position.set(W.forearm * spanK, -R.pin[1], 0).add(_p)
      for (const m of sd.deck) {
        m.scale.set(m.userData.tip ? tipK : spanK, 1, chord)
        m.position.z = 0.2 * (1 - chord) // telescopes about z = 0.2 so the root stays at the pivot pod, clear of the head
      }
    }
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
