import {
  BoxGeometry,
  CapsuleGeometry,
  CatmullRomCurve3,
  Group,
  type Object3D,
  MathUtils,
  Mesh,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three'
import { config } from '../game/config'
import { diveEase } from '../sim/gliderKinematics'
import type { RiderState } from '../sim/rider'
import { buildEmpennage } from './empennageModel'
import { buildGlider } from './gliderModel'
import { mats } from './materials'

const Y = new Vector3(0, 1, 0)
const DEG = Math.PI / 180

// ---- proportions (m), a 1.8 m rider
const L_THIGH = 0.43
const L_SHIN = 0.43
const FOOT_H = 0.09
const HIP_X = 0.095
const SHOULDER = new Vector3(0.2, 0.52, 0) // torso frame, right side (x mirrored)
const L_UP = 0.29
const L_FORE = 0.28
const NECK_Y = 0.6

/** capsule of total length `len` (caps included) */
const capsule = (r: number, len: number) => new CapsuleGeometry(r, Math.max(0.001, len - 2 * r), 4, 10)

export interface RiderRig {
  /** origin: the point between the feet on the plate. Faces -Z. */
  root: Group
  /** chest point, for the inspect camera */
  chest: Group
  glider: ReturnType<typeof buildGlider>
  /** the two hands (render-side anchors for the under-water trails) */
  hands: Object3D[]
  update(rider: RiderState): void
}

export function buildRider(): RiderRig {
  const root = new Group()
  root.name = 'rider'
  const leanG = new Group() // standing reaction lean pivots at the feet
  root.add(leanG)
  const pelvis = new Group()
  leanG.add(pelvis)
  const torso = new Group()
  pelvis.add(torso)

  // ---- pelvis / torso
  const hips = new Mesh(new SphereGeometry(0.13, 16, 12), mats.suit)
  hips.scale.set(1.15, 0.8, 0.9)
  pelvis.add(hips)
  const chestMesh = new Mesh(capsule(0.15, 0.56), mats.suit)
  chestMesh.scale.set(1.25, 1, 0.8)
  chestMesh.position.y = 0.3
  torso.add(chestMesh)
  chestMesh.userData.body = true
  hips.userData.body = true
  // dark armour plate over the charcoal undersuit
  const chestPlate = new Mesh(capsule(0.158, 0.34), mats.suitArmor)
  chestPlate.scale.set(1.27, 1, 0.88)
  chestPlate.position.y = 0.37
  chestPlate.userData.body = true
  torso.add(chestPlate)
  const chestDot = new Mesh(new SphereGeometry(0.014, 8, 6), mats.orangeSmooth)
  chestDot.position.set(0, 0.45, -0.138)
  torso.add(chestDot)
  const belt = new Mesh(new TorusGeometry(0.15, 0.014, 6, 24), mats.webbing)
  belt.rotation.x = Math.PI / 2
  belt.scale.set(1.15, 0.85, 1)
  belt.position.y = 0.06
  torso.add(belt)
  // dark harness straps forming an X on the back
  for (const s of [-1, 1]) {
    const pts: Vector3[] = []
    for (let i = 0; i <= 8; i++) {
      const u = i / 8
      const x = s * (0.14 - 0.28 * u)
      const z = 0.138 * Math.sqrt(Math.max(0.05, 1 - (x / 0.2) ** 2)) + 0.012
      pts.push(new Vector3(x, 0.5 - 0.42 * u, z))
    }
    const strap = new Mesh(new TubeGeometry(new CatmullRomCurve3(pts), 16, 0.013, 6, false), mats.webbing)
    strap.scale.z = 0.5
    torso.add(strap)
  }
  const chest = new Group()
  chest.position.set(0, 0.3, 0)
  torso.add(chest)

  // ---- head: helmet + dark visor
  const head = new Group()
  head.position.set(0, NECK_Y, 0)
  torso.add(head)
  const neck = new Mesh(capsule(0.05, 0.14), mats.suit)
  neck.position.y = -0.03
  head.add(neck)
  const helmet = new Mesh(new SphereGeometry(0.125, 24, 16), mats.helmet)
  helmet.scale.set(1, 1.08, 1.16)
  helmet.position.set(0, 0.13, 0.005)
  head.add(helmet)
  const visor = new Mesh(new SphereGeometry(0.128, 24, 10, Math.PI * 1.5 - 0.85, 1.7, 1.05, 0.62), mats.visor)
  visor.scale.set(1.01, 1.09, 1.17)
  visor.position.copy(helmet.position)
  head.add(visor)
  helmet.userData.body = true
  const crest = new Mesh(new BoxGeometry(0.012, 0.03, 0.2), mats.orangeSmooth)
  crest.position.set(0, 0.255, 0.01)
  head.add(crest)

  // ---- shoulders + arms (solved by IK in the pelvis frame, so they always reach the grips)
  const shoulderBall = new SphereGeometry(0.085, 14, 10)
  const upGeo = capsule(0.047, L_UP + 0.04)
  const foreGeo = capsule(0.04, L_FORE + 0.04)
  const elbowGeo = new SphereGeometry(0.046, 10, 8)
  const handGeo = new SphereGeometry(0.052, 12, 10)
  const arms = [-1, 1].map((s) => {
    const sh = new Mesh(shoulderBall, mats.suitArmor)
    sh.scale.set(1.15, 0.85, 1.2)
    sh.position.set(s * (SHOULDER.x + 0.025), SHOULDER.y + 0.02, 0)
    sh.userData.body = true
    torso.add(sh)
    const up = new Mesh(upGeo, mats.suit)
    const fore = new Mesh(foreGeo, mats.suitArmor)
    up.userData.body = fore.userData.body = true
    const elbow = new Mesh(elbowGeo, mats.suit)
    const hand = new Mesh(handGeo, mats.boot)
    pelvis.add(up, fore, elbow, hand)
    return { s, up, fore, elbow, hand }
  })

  // ---- legs: hip -> knee -> ankle, boots, V-tail fins
  const thighGeo = capsule(0.07, L_THIGH + 0.05)
  const shinGeo = capsule(0.055, L_SHIN + 0.05)
  const kneeGeo = new SphereGeometry(0.068, 12, 8)
  const bootGeo = capsule(0.05, 0.27).rotateX(Math.PI / 2)
  const ringGeo = new TorusGeometry(0.056, 0.008, 6, 14).rotateX(Math.PI / 2)
  const seamGeo = (l: number) => new BoxGeometry(0.008, l, 0.012)
  const legs = [-1, 1].map((s) => {
    const hip = new Group()
    hip.rotation.order = 'ZXY'
    hip.position.set(s * HIP_X, 0, 0)
    pelvis.add(hip)
    const thigh = new Mesh(thighGeo, mats.suit)
    thigh.position.y = -L_THIGH / 2
    thigh.userData.body = true
    hip.add(thigh)
    const knee = new Group()
    knee.position.y = -L_THIGH
    hip.add(knee)
    const kneeCap = new Mesh(kneeGeo, mats.suitArmor)
    kneeCap.scale.set(1, 1, 1.1)
    knee.add(kneeCap)
    const shin = new Mesh(shinGeo, mats.suit)
    shin.userData.body = true
    shin.position.y = -L_SHIN / 2
    knee.add(shin)
    const ankle = new Group()
    ankle.position.y = -L_SHIN
    knee.add(ankle)
    const boot = new Mesh(bootGeo, mats.boot)
    boot.scale.set(1, 0.85, 1)
    boot.position.set(0, -0.04, -0.05)
    ankle.add(boot)
    ankle.add(new Mesh(ringGeo, mats.orangeSmooth))
    // thin orange seams down the outside of the thigh and the shin
    const seamT = new Mesh(seamGeo(L_THIGH * 0.85), mats.orange)
    seamT.position.set(s * 0.0695, -L_THIGH / 2, 0)
    hip.add(seamT)
    const seamS = new Mesh(seamGeo(L_SHIN * 0.85), mats.orange)
    seamS.position.set(s * 0.0545, -L_SHIN / 2, 0)
    knee.add(seamS)
    // jet-wingsuit tail: rides on the shin frame (it does not follow the foot pitch), origin at the ankle
    const tail = buildEmpennage(s > 0 ? 1 : -1)
    tail.root.position.y = -L_SHIN
    knee.add(tail.root)
    return { s, hip, knee, ankle, tail }
  })

  // ---- glider rides on the pelvis (the harness); glider frame = pelvis frame rotated +90 deg about X
  const glider = buildGlider()
  glider.root.rotation.x = Math.PI / 2
  pelvis.add(glider.root)

  // ---- per-frame pose (no allocation)
  const _s = new Vector3()
  const _t = new Vector3()
  const _e = new Vector3()
  const _hint = new Vector3()
  const _dir = new Vector3()
  const _qt = new Quaternion()

  const orient = (m: Mesh, a: Vector3, b: Vector3) => {
    m.position.addVectors(a, b).multiplyScalar(0.5)
    m.quaternion.setFromUnitVectors(Y, _dir.subVectors(b, a).normalize())
  }

  function update(r: RiderState) {
    const c = config.rider
    const pe = r.poseEased
    const pm = 1 - pe

    // legs: standing (knees slightly bent, flexed by bumps) -> prone (nearly straight)
    const a1 = MathUtils.lerp(0.3 + r.kneeFlex * 0.5, 0.1, pe)
    const kb = MathUtils.lerp(2 * (0.3 + r.kneeFlex * 0.5), 0.18, pe)
    const hipStand = L_THIGH * Math.cos(0.3 + r.kneeFlex * 0.5) + L_SHIN * Math.cos(0.3 + r.kneeFlex * 0.5) + FOOT_H
    const de = r.dive > 0 ? diveEase(r.dive) : 0
    const swing = r.lean * c.maxLegSwingDeg * DEG * (1 - de)
    const legX = MathUtils.lerp(HIP_X, config.glider.dive.body.legX, de)
    for (const l of legs) {
      l.hip.position.x = l.s * legX
      l.hip.rotation.set(a1, 0, swing)
      l.knee.rotation.x = -kb
      l.ankle.rotation.x = -pe * 1.1
      l.tail.update(r.flapAngle(l.s))
    }

    leanG.rotation.set(-r.bodyLeanFwd * pm, 0, -r.bodyLeanSide * pm)
    pelvis.position.y = MathUtils.lerp(hipStand, c.proneHipHeight, pe)
    pelvis.rotation.x = -pe * Math.PI * 0.5
    // S (r.pitch > 0, elevons down) tips the chest and head forward-down, W (r.pitch < 0) lifts them: the rider flies the pitch
    const dive = pe * r.pitch
    torso.rotation.set(MathUtils.lerp(-0.12, 0.12, pe) - dive * c.torsoPitchDeg * DEG, -r.lean * c.torsoTwistDeg * DEG, 0)
    head.rotation.x = pe * 1.15 - torso.rotation.x * 0.5 - dive * c.headPitchDeg * DEG

    glider.update(r)

    // arms: two-bone IK in the pelvis frame. glider-frame (gx, gy, gz) -> pelvis frame (gx, -gz, gy)
    _qt.copy(torso.quaternion)
    for (const a of arms) {
      const g = a.s < 0 ? r.gripLeft : r.gripRight
      _t.set(g.x, -g.z, g.y)
      _s.set(a.s * SHOULDER.x, SHOULDER.y, SHOULDER.z).applyQuaternion(_qt)
      _dir.subVectors(_t, _s)
      const reach = L_UP + L_FORE - 0.005
      const d = MathUtils.clamp(_dir.length(), Math.abs(L_UP - L_FORE) + 0.01, reach)
      _dir.normalize()
      const al = (L_UP * L_UP - L_FORE * L_FORE + d * d) / (2 * d)
      const h = Math.sqrt(Math.max(0, L_UP * L_UP - al * al))
      _hint.set(a.s * MathUtils.lerp(0.6, 1.0, pe) * (1 - de), MathUtils.lerp(-1, 0, pe), MathUtils.lerp(0.3, -0.35, pe) - 0.65 * de * pe)
      _hint.addScaledVector(_dir, -_hint.dot(_dir)).normalize()
      _e.copy(_s).addScaledVector(_dir, al).addScaledVector(_hint, h)
      // the hand reaches the grip when in range, else stays on the straightened arm
      _t.copy(_s).addScaledVector(_dir, d)
      orient(a.up, _s, _e)
      orient(a.fore, _e, _t)
      a.elbow.position.copy(_e)
      a.hand.position.copy(_t)
    }
  }

  return { root, chest, glider, hands: arms.map((a) => a.hand), update }
}
