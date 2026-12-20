import { BoxGeometry, Group, Mesh } from 'three'
import { config } from '../game/config'
import { tailDiveBlend } from '../sim/gliderKinematics'
import { mats } from './materials'
import { glowFeather } from './plates'

const DEG = Math.PI / 180
const bracketGeo = new BoxGeometry(0.03, 0.05, 0.05)

export interface Empennage {
  /** child of the ankle group: origin at the ankle, axes = leg frame (-Y along the shin to the foot, +Z = glider up when prone) */
  root: Group
  /** spread 0..1 (packed against the calf .. open), flap deflection in rad (+ = trailing edge down) */
  update(spread: number, flap: number, dive?: number): void
}

/**
 * Toothless-style tail on one leg: a swept stabilizer of overlapping feather-style plates with anhedral, a hinged
 * trailing flap (elevon) and a small canted vertical fin. Packed, the plates lie flat along the outside of the calf.
 * Built for the right leg; the left leg is a mirror (scale.x = -1).
 */
export function buildEmpennage(side: 1 | -1): Empennage {
  const T = config.glider.tail
  const root = new Group()
  root.scale.x = side
  root.name = 'empennage'
  const bracket = new Mesh(bracketGeo, mats.gunmetal)
  bracket.position.set(0.075, 0.02, 0)
  root.add(bracket)

  const plates = T.plates.map(([len, w], k) => {
    const outer = new Group() // roll against the calf
    outer.position.set(0.075, 0.01, 0)
    const sweep = new Group() // in-plane sweep
    const inner = new Group() // anhedral
    const base = new Group() // feather frame -> leg frame: width -> +Y (toward the knee), thickness -> +Z, length -> +X
    base.quaternion.set(0.5, 0.5, 0.5, 0.5)
    base.position.z = k * 0.008
    base.add(glowFeather(w, len))
    outer.add(sweep)
    sweep.add(inner)
    inner.add(base)
    root.add(outer)
    return { outer, sweep, inner, k }
  })

  // trailing flap on the largest plate: hinge on its trailing edge (feather local x = 0), along its length
  const flapW = T.flapWidth
  const flapHinge = new Group()
  flapHinge.position.set(0, 0, 0.1)
  const flap = glowFeather(flapW, T.flapLength)
  flap.position.set(-flapW, -0.004, 0)
  flapHinge.add(flap)
  plates[0].inner.children[0].add(flapHinge)

  // vertical fin
  const finOuter = new Group()
  finOuter.position.set(0.075, 0.02, 0)
  const finInner = new Group()
  const finBase = new Group()
  finBase.quaternion.set(0, 0, Math.SQRT1_2, Math.SQRT1_2) // Rz(+90): width -> +Y, length -> +Z (up)
  finBase.add(glowFeather(T.finWidth, T.finLength))
  finOuter.add(finInner)
  finInner.add(finBase)
  root.add(finOuter)

  function update(spread: number, flapRad: number, dive = 0) {
    const c = config.glider.tail
    const dt = config.glider.dive.tailPose
    const b = dive > 0 ? tailDiveBlend(dive) : 0
    for (const p of plates) {
      let roll = (1 - spread) * (Math.PI / 2)
      let sweep = c.sweepClosedDeg + (c.sweepOpenDeg - c.sweepClosedDeg) * spread - p.k * c.fanDeg * spread
      let anhedral = c.anhedralDeg * spread
      if (b > 0) {
        roll += (dt.plateRoll * DEG - roll) * b
        sweep += (dt.sweep - p.k * dt.fan - sweep) * b
        anhedral += (dt.anhedral - anhedral) * b
      }
      p.outer.rotation.y = roll
      // swing out while rolling so the plate clears the calf in transit
      p.outer.position.x = 0.075 + 0.1 * Math.sin(2 * roll)
      if (b > 0) p.outer.position.x += (0.075 + dt.plateX - p.outer.position.x) * b
      p.sweep.rotation.z = sweep * DEG
      p.inner.rotation.y = anhedral * DEG
    }
    flapHinge.rotation.z = flapRad
    let finRoll = -(1 - spread) * (Math.PI / 2)
    let finCant = c.finCantDeg * DEG * spread
    if (b > 0) {
      finRoll += (dt.finRoll * DEG - finRoll) * b
      finCant += (dt.finCant * DEG - finCant) * b
    }
    finOuter.rotation.x = finRoll
    finOuter.position.x = 0.075 + (b > 0 ? dt.plateX * b : 0)
    finInner.rotation.y = finCant
  }
  return { root, update }
}
