import { MathUtils, Vector3 } from 'three'
import { config } from '../game/config'
import { diveEase } from './gliderKinematics'
import type { TowBoat } from './towboat'

export type RiderMode = 'onBoard'

const DEG = Math.PI / 180
const clamp = MathUtils.clamp
const smooth01 = (x: number) => {
  const t = clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}
const approach = (cur: number, target: number, rate: number, dt: number) => {
  const d = target - cur
  const m = rate * dt
  return Math.abs(d) <= m ? target : cur + Math.sign(d) * m
}
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)

/** standing hip height above the plate (m), matches riderModel's hipStand */
const STAND_HIP = 0.91
const _v = new Vector3()
const _l = new Vector3()

/**
 * Rider + glider state. Glider frame: forward -Z, up +Y (the open glider's flight frame), origin at the
 * rider's hips. Phase 5 drives `foldTarget`, `poseTarget`, `lean` and replaces the on-board transform.
 */
export class RiderState {
  mode: RiderMode = 'onBoard'
  /** 0 = packed, 1 = open */
  fold = 0
  foldTarget = 0
  /** 0 = standing upright, 1 = prone flight */
  pose = 0
  poseTarget = 0
  /** 0 = flying wing shape, 1 = dive (water-cutting) shape. Visual only for now. */
  dive = 0
  diveTarget = 0
  /** -1..1 leg swing (+ = feet to the right) */
  lean = 0
  /** -1..1 elevon commands for the leg-mounted empennage (Phase 5 drives these). pitch + = trailing edge down */
  pitch = 0
  roll = 0
  /** flight command targets written by the game (already smoothed): lean = A/D, pitch/roll = elevon commands */
  leanCmd = 0
  pitchCmd = 0
  rollCmd = 0
  /** reaction lean (rad). Fwd: + = leans forward. Side: + = leans right. */
  bodyLeanFwd = 0
  bodyLeanSide = 0
  /** knee flex (rad), extra bend from vertical bumps */
  kneeFlex = 0

  /** Attachment points in the glider frame (Phase 4: rope clips to mountPoint). */
  readonly mountPoint = new Vector3()
  readonly gripLeft = new Vector3()
  readonly gripRight = new Vector3()

  /** Height of the pelvis above the root origin (the point between the feet), matches riderModel. */
  pelvisHeight(): number {
    const a = 0.3 + this.kneeFlex * 0.5
    const stand = (0.43 + 0.43) * Math.cos(a) + 0.09
    return MathUtils.lerp(stand, config.rider.proneHipHeight, this.poseEased)
  }

  /** Boat-local position of the cable mount while standing on the plate (hip height + mount offset). */
  dockedMountLocal(boat: TowBoat, out: Vector3): Vector3 {
    // glider frame (gx, gy, gz) -> pelvis frame (gx, -gz, gy); pelvis sits STAND_HIP above the plate
    const m = this.mountPoint
    return out.set(boat.plateStandPoint.x + m.x, boat.plateStandPoint.y + STAND_HIP - m.z, boat.plateStandPoint.z + m.y)
  }

  private prevFwd = 0
  private prevVy = 0
  private primed = false

  constructor() {
    this.updateAttachments()
  }

  reset() {
    this.fold = this.foldTarget = 0
    this.pose = this.poseTarget = 0
    this.dive = this.diveTarget = 0
    this.lean = 0
    this.pitch = this.roll = 0
    this.leanCmd = this.pitchCmd = this.rollCmd = 0
    this.bodyLeanFwd = this.bodyLeanSide = this.kneeFlex = 0
    this.primed = false
    this.updateAttachments()
  }

  /** Eased pose used for visuals and grip blending. */
  get poseEased() {
    return smooth01(this.pose)
  }

  /** Elevon flap deflections (rad), right/left: pitch -/+ roll (mix), clamped to +-maxFlapDeg. */
  flapAngle(side: number): number {
    const m = (config.rider.maxFlapDeg * Math.PI) / 180
    return clamp(this.pitch - side * this.roll, -1, 1) * m
  }

  toggleFold() {
    this.foldTarget = this.foldTarget > 0.5 ? 0 : 1
  }
  toggleDive() {
    this.diveTarget = this.diveTarget > 0.5 ? 0 : 1
  }
  togglePose() {
    this.poseTarget = this.poseTarget > 0.5 ? 0 : 1
  }

  /** Current grip points (glider frame) for the blended arm pose. */
  updateAttachments() {
    const r = config.rider
    const e = this.poseEased
    this.mountPoint.fromArray(r.mountPoint)
    this.gripLeft.set(
      MathUtils.lerp(r.gripStand[0][0], r.gripProne[0][0], e),
      MathUtils.lerp(r.gripStand[0][1], r.gripProne[0][1], e),
      MathUtils.lerp(r.gripStand[0][2], r.gripProne[0][2], e),
    )
    this.gripRight.set(
      MathUtils.lerp(r.gripStand[1][0], r.gripProne[1][0], e),
      MathUtils.lerp(r.gripStand[1][1], r.gripProne[1][1], e),
      MathUtils.lerp(r.gripStand[1][2], r.gripProne[1][2], e),
    )
    if (this.dive > 0) {
      const d = diveEase(this.dive)
      const t = config.glider.dive.body.gripTuck
      this.gripLeft.x += (t[0][0] - this.gripLeft.x) * d
      this.gripLeft.y += (t[0][1] - this.gripLeft.y) * d
      this.gripLeft.z += (t[0][2] - this.gripLeft.z) * d
      this.gripRight.x += (t[1][0] - this.gripRight.x) * d
      this.gripRight.y += (t[1][1] - this.gripRight.y) * d
      this.gripRight.z += (t[1][2] - this.gripRight.z) * d
    }
  }

  step(dt: number, boat: TowBoat) {
    const r = config.rider
    const pv = config.glider.preview

    // fold / pose animation
    this.fold = approach(this.fold, this.foldTarget, 1 / Math.max(0.05, config.glider.foldTime), dt)
    this.pose = approach(this.pose, this.poseTarget, 1 / Math.max(0.05, r.poseTime), dt)
    this.dive = approach(this.dive, this.diveTarget, 1 / Math.max(0.05, config.glider.dive.time), dt)
    if (pv.foldOverride >= 0) this.fold = clamp(pv.foldOverride, 0, 1)
    if (pv.poseOverride >= 0) this.pose = clamp(pv.poseOverride, 0, 1)
    if (pv.diveOverride >= 0) this.dive = clamp(pv.diveOverride, 0, 1)
    const leanTarget = pv.useLeanOverride ? clamp(pv.leanOverride, -1, 1) : this.leanCmd
    this.lean += (leanTarget - this.lean) * damp(r.leanRate, dt)
    const pitchTarget = pv.usePitchOverride ? clamp(pv.pitchOverride, -1, 1) : this.pitchCmd
    const rollTarget = pv.useRollOverride ? clamp(pv.rollOverride, -1, 1) : this.rollCmd
    this.pitch += (pitchTarget - this.pitch) * damp(r.cmdRate, dt)
    this.roll += (rollTarget - this.roll) * damp(r.cmdRate, dt)

    // on-board reactions from the boat's acceleration and yaw rate
    const b = boat.body
    b.worldToLocalDir(_v.copy(b.vel), _l)
    const fwd = -_l.z
    if (!this.primed) {
      this.prevFwd = fwd
      this.prevVy = b.vel.y
      this.primed = true
    }
    const aFwd = (fwd - this.prevFwd) / dt
    const aVert = (b.vel.y - this.prevVy) / dt
    this.prevFwd = fwd
    this.prevVy = b.vel.y
    const maxLean = r.leanMaxDeg * DEG
    // back under acceleration (lean forward is +), into the turn (toward the centre)
    const tFwd = clamp(-aFwd * r.leanAccelDegPerMs2 * DEG, -maxLean, maxLean)
    const tSide = clamp(-boat.yawRate * fwd * r.leanTurnDegPerMs2 * DEG, -maxLean, maxLean)
    const tKnee = clamp(aVert * r.kneeDegPerMs2 * DEG, -0.3 * r.kneeMaxDeg * DEG, r.kneeMaxDeg * DEG)
    const k = damp(r.reactRate, dt)
    this.bodyLeanFwd += (tFwd - this.bodyLeanFwd) * k
    this.bodyLeanSide += (tSide - this.bodyLeanSide) * k
    this.kneeFlex += (tKnee - this.kneeFlex) * damp(r.reactRate * 1.6, dt)

    this.updateAttachments()
  }
}
