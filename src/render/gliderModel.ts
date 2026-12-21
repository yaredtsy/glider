import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  Object3D,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three'
import { config } from '../game/config'
import { computeWingPose, diveBlend, diveEase, diveRetract, featherDiveBlend, featherSpread, featherU, makeWingPose } from '../sim/gliderKinematics'
import type { RiderState } from '../sim/rider'
import { mats } from './materials'
import { FEATHER_DEPTH, featherGeometry, flatPlate, unitStripX, unitStripZ } from './plates'

const Y = new Vector3(0, 1, 0)
const DEG = Math.PI / 180
const SPINE_Y = 0.19
const STICK_ROOT_Z = -0.6
const STICK_ROOT_X = 0.05
const FEATHER_STEP = 0.004 // per-feather layer offset inside a set (avoids z-fighting, gives a stacked look)

interface FeatherRef {
  group: Group
  /** inner group: roll about the plate's own long axis, plus dive width / length scale */
  inner: Group
  rg: Group
  idx: number
  /** dive values */
  dRoll: number
  ls: number
  closed: number
  open: number
  /** fan angle at dive = 1 */
  dive: number
  bone: number
  /** plate width multiplier at dive = 1 */
  ws: number
  u: number
}

export interface GliderModel {
  /** glider frame: forward -Z, up +Y, origin at the rider's hips */
  root: Group
  /** the two wing-tip caps (render-side anchors for the under-water bubble trails) */
  tips: Object3D[]
  update(rider: RiderState): void
}

/** Builds the glider hierarchy (spine, mount, sticks, two bone-arm wings with feathers). Built once. */
export function buildGlider(): GliderModel {
  const W = config.glider.wing
  const root = new Group()
  root.name = 'glider'
  /** spine plate, ridge, standoffs and cable mount: flattens into the body under the dive cover */
  const hull = new Group()
  root.add(hull)
  const fillets: { mesh: Mesh; y: number }[] = []

  // ---- spine plate with a raised ridge, cyan line, harness standoffs
  const spineOutline: [number, number][] = [
    [0.05, 0.62], [0.1, 0.42], [0.1, -0.05], [0.05, -0.28], [-0.05, -0.28], [-0.1, -0.05], [-0.1, 0.42], [-0.05, 0.62],
  ]
  const spine = new Mesh(flatPlate(spineOutline, 0.02, 0.004), mats.plate)
  spine.position.y = SPINE_Y
  hull.add(spine)
  const spineTop = SPINE_Y + 0.01 + 0.004
  const ridgeOutline: [number, number][] = [
    [0.03, 0.5], [0.055, 0.35], [0.055, -0.05], [0.03, -0.2], [-0.03, -0.2], [-0.055, -0.05], [-0.055, 0.35], [-0.03, 0.5],
  ]
  const ridge = new Mesh(flatPlate(ridgeOutline, 0.022, 0.004, 'gun', 1.25), mats.plate)
  ridge.position.y = spineTop + 0.011
  hull.add(ridge)
  const ridgeTop = spineTop + 0.022 + 0.004
  const ridgeLine = new Mesh(new BoxGeometry(0.009, 0.004, 0.66), mats.cyan)
  ridgeLine.position.set(0, ridgeTop + 0.001, -0.15)
  hull.add(ridgeLine)
  const standoff = new BoxGeometry(0.03, 0.07, 0.04)
  for (const sx of [-0.06, 0.06])
    for (const z of [-0.4, 0.02]) {
      const m = new Mesh(standoff, mats.gunmetal)
      m.position.set(sx, SPINE_Y - 0.045, z)
      hull.add(m)
    }

  // ---- top cable mount (red block + ring), ring centre = config.rider.mountPoint
  const mp = config.rider.mountPoint
  const base = new Mesh(new BoxGeometry(0.12, 0.02, 0.14), mats.gunmetal)
  base.position.set(mp[0], ridgeTop + 0.01, mp[2])
  hull.add(base)
  const blockBottom = ridgeTop + 0.02
  const blockTop = mp[1] - 0.045
  const block = new Mesh(new BoxGeometry(0.07, Math.max(0.02, blockTop - blockBottom), 0.09), mats.red)
  block.position.set(mp[0], (blockBottom + blockTop) / 2, mp[2])
  hull.add(block)
  const ring = new Mesh(new TorusGeometry(0.035, 0.01, 8, 18), mats.red)
  ring.position.set(mp[0], mp[1], mp[2])
  hull.add(ring)

  // ---- wings: mechanical bone arm (humerus, forearm, hand) with feather plates
  const boneLen = [W.humerus, W.forearm, W.hand]
  const sets = W.sets
  const knuckleGeo = new SphereGeometry(0.042, 10, 8)
  const ringGeo = new TorusGeometry(0.05, 0.007, 6, 18).rotateX(Math.PI / 2) // hinge axis = bone normal (Y)
  const boneGeo = boneLen.map((l) => new CylinderGeometry(0.024, 0.03, l, 6).rotateZ(Math.PI / 2).translate(l / 2, 0, 0))
  const fairingGeo = boneLen.map((l) => flatPlate([[0.0, 0.0], [l, 0.0], [l * 0.985, 0.05], [0.02 * l, 0.058]], 0.018, 0.004, 'armor'))
  const sliverGeo = new BoxGeometry(0.018, 0.004, 0.05)
  const capGeo = new SphereGeometry(0.03, 8, 6)

  const feathers: FeatherRef[] = []
  const tips: Object3D[] = []
  const sideScal: { scal: { obj: Object3D; x: number }[][]; boneGs: Group[]; shoulder: Group }[] = []
  const sideJoints: Group[][] = [] // per side: [shoulder, elbow, wrist]

  for (const s of [1, -1]) {
    const side = new Group()
    side.scale.x = s // left wing is the mirror image
    side.name = 'wing'
    root.add(side)

    // wing-root fillet under the feathers (stays put in every pose)
    const fillet = new Mesh(flatPlate(W.fillet, 0.02, 0.004, 'armor'), mats.armor)
    fillet.position.y = SPINE_Y - 0.012
    side.add(fillet)
    fillets.push({ mesh: fillet, y: fillet.position.y })

    // shoulder bracket from the spine edge to the shoulder joint
    const bracket = new Mesh(new BoxGeometry(0.1, 0.05, 0.14), mats.gunmetal)
    bracket.position.set(W.root[0] - 0.03, W.root[1] - 0.005, W.root[2])
    side.add(bracket)

    const shoulder = new Group()
    shoulder.position.set(W.root[0], W.root[1], W.root[2])
    side.add(shoulder)
    const jg: Group[] = [shoulder]
    const scal: { obj: Object3D; x: number }[][] = [[], [], []] // parts that slide along a bone when it telescopes
    const boneGs: Group[] = []
    let parent = shoulder
    for (let b = 0; b < 3; b++) {
      if (b > 0) {
        const g = new Group()
        g.position.x = boneLen[b - 1]
        scal[b - 1].push({ obj: g, x: boneLen[b - 1] })
        parent.add(g)
        parent = g
        jg.push(g)
      }
      // knuckle + glowing joint ring ("gap joint")
      parent.add(new Mesh(knuckleGeo, mats.gunmetalSmooth), new Mesh(ringGeo, mats.cyan))
      // bone, armored leading edge, cyan glow lines
      const boneG = new Group() // bone mesh + fairing + glow lines: stretches along +X when the bone telescopes
      parent.add(boneG)
      boneGs.push(boneG)
      boneG.add(new Mesh(boneGeo[b], mats.gunmetal))
      const fairing = new Mesh(fairingGeo[b], mats.armor)
      fairing.position.set(0, 0.002, -0.02)
      fairing.rotation.y = 0
      boneG.add(fairing)
      const topLine = new Mesh(unitStripX, mats.cyan)
      topLine.scale.x = boneLen[b] * 0.86
      topLine.position.set(boneLen[b] * 0.5, 0.029, 0)
      boneG.add(topLine)
      const leLine = new Mesh(unitStripX, mats.cyan)
      leLine.scale.x = boneLen[b] * 0.9
      leLine.position.set(boneLen[b] * 0.5, 0.012, -0.073)
      boneG.add(leLine)
      if (b === 2) {
        const cap = new Mesh(capGeo, mats.gunmetalSmooth)
        cap.position.x = boneLen[2]
        parent.add(cap)
        tips.push(cap)
        scal[2].push({ obj: cap, x: boneLen[2] })
      }
    }
    // feathers
    sets.forEach((st, si) => {
      const bone = jg[st.bone]
      for (let i = 0; i < st.n; i++) {
        const f = st.n === 1 ? 0 : i / (st.n - 1)
        const len = st.len0 + (st.len1 - st.len0) * f
        const x = boneLen[st.bone] * (st.t0 + (st.t1 - st.t0) * f)
        const fg = new Group()
        fg.position.set(x, st.layer + FEATHER_STEP * i, 0.012)
        const inner = new Group()
        fg.add(inner)
        const rg = new Group() // plate-normal offset for the louver stack (dive only)
        inner.add(rg)
        const plate = new Mesh(featherGeometry(st.width, len), mats.armor)
        rg.add(plate)
        // cyan underside glow inset toward the trailing edge
        const strip = new Mesh(unitStripZ, mats.cyan)
        strip.scale.z = len * 0.66
        strip.position.set(st.width * 0.5, -(FEATHER_DEPTH / 2 + 0.0045), len * 0.4)
        rg.add(strip)
        bone.add(fg)
        scal[st.bone].push({ obj: fg, x })
        feathers.push({
          group: fg,
          inner,
          rg,
          idx: i,
          dRoll: config.glider.dive.diveRoll[si] * DEG,
          ls: config.glider.dive.lenScale[si],
          closed: (st.closed0 + (st.closed1 - st.closed0) * f) * DEG,
          open: (st.open0 + (st.open1 - st.open0) * f) * DEG,
          dive: (config.glider.dive.sets[si].dive0 + (config.glider.dive.sets[si].dive1 - config.glider.dive.sets[si].dive0) * f) * DEG,
          bone: st.bone,
          ws: config.glider.dive.widthScale[si],
          u: featherU(si, i, st.n, sets.length),
        })
        // small energy sliver at the feather root, between roots
        if (i < st.n - 1) {
          const sl = new Mesh(sliverGeo, mats.cyan)
          const xm = boneLen[st.bone] * (st.t0 + (st.t1 - st.t0) * ((i + 0.5) / (st.n - 1)))
          sl.position.set(xm, -0.03, 0.045)
          bone.add(sl)
          scal[st.bone].push({ obj: sl, x: xm })
        }
      }
    })
    sideJoints.push(jg)
    sideScal.push({ scal, boneGs, shoulder })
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
    return { rod, grip, ball, root: ball.position }
  })

  // hydrojet slits: two short cyan strips at the rear of the cover pointing aft, only while the dive is locked in
  const jetGeo = new BoxGeometry(0.014, 0.01, 1).translate(0, 0, 0.5)
  const jets = [-1, 1].map((sx) => {
    const m = new Mesh(jetGeo, mats.cyan)
    m.position.set(sx * 0.07, 0.15, 0.04)
    m.visible = false
    root.add(m)
    return m
  })

  const pose = makeWingPose()
  const _d = new Vector3()
  const _q = new Quaternion()

  function update(rider: RiderState) {
    computeWingPose(rider.fold, pose, rider.dive)
    for (const jg of sideJoints) {
      jg[0].quaternion.copy(pose.shoulder)
      jg[1].quaternion.copy(pose.elbow)
      jg[2].quaternion.copy(pose.wrist)
    }
    // dive-only rail slide of the shoulder and telescoping of each bone (identity at dive 0)
    const D = config.glider.dive
    const sb = rider.dive > 0 ? diveBlend(rider.dive, D.shoulder) : 0
    for (const sd of sideScal) {
      sd.shoulder.position.set(
        W.root[0] + (D.slide[0] - W.root[0]) * sb,
        W.root[1] + (D.slide[1] - W.root[1]) * sb,
        W.root[2] + (D.slide[2] - W.root[2]) * sb,
      )
      for (let b = 0; b < 3; b++) {
        const bb = rider.dive > 0 ? diveBlend(rider.dive, b === 0 ? D.shoulder : b === 1 ? D.elbow : D.wrist) : 0
        const k = 1 + (D.boneScale[b] - 1) * bb
        sd.boneGs[b].scale.x = k
        for (const it of sd.scal[b]) it.obj.position.x = it.x * k
      }
    }
    for (let i = 0; i < feathers.length; i++) {
      const f = feathers[i]
      const sp = featherSpread(rider.fold, f.u)
      let a = f.closed + (f.open - f.closed) * sp
      if (rider.dive > 0) a += (f.dive - a) * featherDiveBlend(rider.dive)
      f.group.rotation.y = a
      const fb = rider.dive > 0 ? featherDiveBlend(rider.dive) : 0
      f.inner.scale.x = 1 + (f.ws - 1) * fb
      f.inner.scale.z = 1 + (f.ls - 1) * fb
      f.inner.rotation.z = f.dRoll * fb
      f.rg.position.y = -config.glider.dive.layerStep * f.idx * fb * (Math.cos(f.dRoll) >= 0 ? 1 : -1)
    }
    const e = rider.dive > 0 ? diveEase(rider.dive) : 0
    const jk = Math.max(0, (rider.dive - 0.8) / 0.2)
    for (const j of jets) {
      j.visible = jk > 0
      j.scale.z = 0.02 + 0.2 * jk
    }
    const rt = rider.dive > 0 ? diveRetract(rider.dive) : 0
    const flat = 1 - config.glider.dive.body.hullFlatten * rt
    hull.scale.y = flat
    for (const fl of fillets) {
      fl.mesh.scale.y = flat
      fl.mesh.scale.x = rt > 0 ? 1 - 0.8 * rt : 1
      fl.mesh.position.y = fl.y * flat
    }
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
