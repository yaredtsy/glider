import { Euler, Quaternion, Vector3 } from 'three'
import { config } from '../game/config'

/** Joint rotations of one (right) wing. Bone axis +X, panel plane XZ, normal +Y. */
export interface WingPose {
  /** glider frame -> humerus frame */
  shoulder: Quaternion
  /** humerus frame -> forearm frame */
  elbow: Quaternion
  /** forearm frame -> hand frame */
  wrist: Quaternion
}

export const makeWingPose = (): WingPose => ({ shoulder: new Quaternion(), elbow: new Quaternion(), wrist: new Quaternion() })

type Key = typeof config.glider.keyPacked
export type JointName = 'shoulder' | 'elbow' | 'wrist'

const DEG = Math.PI / 180
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
const smooth = (x: number) => {
  const t = clamp01(x)
  return t * t * (3 - 2 * t)
}

const _e = new Euler()
const _qa = new Quaternion()
const _qb = new Quaternion()
const _qc = new Quaternion()
const _n = new Vector3()

/** Keyframe joint rotation (Euler XYZ degrees from config) into `out`. */
export function keyQuat(k: Key, joint: JointName, out: Quaternion): Quaternion {
  const kk = k as unknown as Record<string, number>
  _e.set(kk[joint + 'X'] * DEG, kk[joint + 'Y'] * DEG, kk[joint + 'Z'] * DEG, 'XYZ')
  return out.setFromEuler(_e)
}

/**
 * Piecewise keyframe parameter: x in 0..1 travels packed -> display -> open. Each segment is eased, so the wing
 * pauses briefly at DISPLAY. Returns the slerp parameter within the current segment and which segment (0 or 1).
 * In the last segment the parameter overshoots slightly before settling at exactly 1 (snap-lock).
 */
const _seg = { seg: 0, s: 0 }
function segmentInto(x: number, displayFold: number, overshoot: number) {
  if (x <= displayFold) {
    _seg.seg = 0
    _seg.s = smooth(x / displayFold)
  } else {
    const t = clamp01((x - displayFold) / (1 - displayFold))
    _seg.seg = 1
    _seg.s = smooth(t) + overshoot * Math.sin(Math.PI * clamp01((t - 0.75) / 0.25))
  }
  return _seg
}

function jointQuat(joint: JointName, fold: number, delay: number, window: number, out: Quaternion, dive: number) {
  const f = config.glider.fold
  const x = clamp01((fold - delay) / window)
  const { seg, s } = segmentInto(x, f.displayFold, f.overshoot)
  const g = config.glider
  if (seg === 0) {
    keyQuat(g.keyPacked, joint, _qa)
    keyQuat(g.keyDisplay, joint, _qb)
  } else {
    keyQuat(g.keyDisplay, joint, _qa)
    keyQuat(g.keyOpen, joint, _qb)
  }
  out.slerpQuaternions(_qa, _qb, s)
  if (dive > 0) out.slerp(keyQuat(g.keyDive, joint, _qb), diveBlend(dive, g.dive[joint]))
  return out
}

/**
 * Eased 0..1 blend of a dive phase [start, end]: smoothstep with a small snap-lock overshoot just before the end,
 * settling at exactly 1 (like the fold overshoot). 0 before the phase starts.
 */
export function diveBlend(dive: number, phase: readonly [number, number]): number {
  const t = clamp01((dive - phase[0]) / Math.max(1e-3, phase[1] - phase[0]))
  if (t <= 0) return 0
  return smooth(t) + config.glider.dive.overshoot * Math.sin(Math.PI * clamp01((t - 0.75) / 0.25))
}

/** Dive blend for the feather plates (fan angle, width): all plates rotate flat in the feathers phase. */
export function featherDiveBlend(dive: number): number {
  return diveBlend(dive, config.glider.dive.feathers)
}

/** Eased 0..1 for the arm / stick / leg tuck. */
export function diveEase(dive: number): number {
  const t = config.glider.dive.tuck
  return smooth(clamp01((dive - t[0]) / (t[1] - t[0])))
}

/**
 * RENDER-ONLY wing pose of the rigid-panel jet wing: same stagger, display pause and snap-lock as computeWingPose, but between
 * `config.glider.render.keyPacked` and `keyOpen` (the shared keyframes stay as they are, the physics reads them through
 * effectiveWingFactor). `dive` blends each joint toward keyDive with the dive phases.
 */
const _rk = { packed: new Quaternion(), open: new Quaternion(), mid: new Quaternion() }
function renderJointQuat(joint: JointName, fold: number, delay: number, window: number, out: Quaternion, dive: number) {
  const f = config.glider.fold
  const g = config.glider
  const x = clamp01((fold - delay) / window)
  const { seg, s } = segmentInto(x, f.displayFold, f.overshoot)
  keyQuat(g.render.keyPacked, joint, _rk.packed)
  keyQuat(g.render.keyOpen, joint, _rk.open)
  _rk.mid.slerpQuaternions(_rk.packed, _rk.open, 0.5)
  if (seg === 0) out.slerpQuaternions(_rk.packed, _rk.mid, s)
  else out.slerpQuaternions(_rk.mid, _rk.open, s)
  if (dive > 0) out.slerp(keyQuat(g.keyDive, joint, _qb), diveBlend(dive, g.dive[joint]))
  return out
}

export function computeRenderWingPose(fold: number, out: WingPose = makeWingPose(), dive = 0): WingPose {
  const f = config.glider.fold
  const x = clamp01(fold)
  const window = Math.max(1e-3, 1 - Math.max(f.shoulderDelay, f.elbowDelay, f.wristDelay))
  renderJointQuat('shoulder', x, f.shoulderDelay, window, out.shoulder, dive)
  renderJointQuat('elbow', x, f.elbowDelay, window, out.elbow, dive)
  renderJointQuat('wrist', x, f.wristDelay, window, out.wrist, dive)
  return out
}

/**
 * Map fold (0 = packed angel tuck, ~0.45 = angel display, 1 = jet wing) to the three joint rotations.
 * Shoulder leads, elbow and wrist follow with delays. Endpoints are exactly the config keyframes.
 * `dive` (0..1) then blends each joint toward keyDive; dive = 0 is exactly the fold pose.
 */
export function computeWingPose(fold: number, out: WingPose = makeWingPose(), dive = 0): WingPose {
  const f = config.glider.fold
  const x = clamp01(fold)
  const window = Math.max(1e-3, 1 - Math.max(f.shoulderDelay, f.elbowDelay, f.wristDelay))
  jointQuat('shoulder', x, f.shoulderDelay, window, out.shoulder, dive)
  jointQuat('elbow', x, f.elbowDelay, window, out.elbow, dive)
  jointQuat('wrist', x, f.wristDelay, window, out.wrist, dive)
  return out
}

/**
 * PHYSICS (via effectiveWingFactor): there are no feathers to render any more, but the lift area still reads this.
 * Feather spread 0 (closed fan) .. 1 (open) for a feather at root-to-tip position u in 0..1.
 * The ripple delays tip-most feathers, so the fan opens in a wave. DISPLAY is only partly fanned.
 */
export function featherSpread(fold: number, u: number): number {
  const f = config.glider.fold
  const x = clamp01((clamp01(fold) - f.ripple * clamp01(u)) / Math.max(1e-3, 1 - f.ripple))
  if (x <= f.displayFold) return f.displaySpread * smooth(x / f.displayFold)
  return f.displaySpread + (1 - f.displaySpread) * smooth((x - f.displayFold) / (1 - f.displayFold))
}

/** Empennage spread 0..1: follows the wing fold, slightly lagging. */
export function tailSpread(fold: number): number {
  const lag = config.glider.fold.tailLag
  return smooth((clamp01(fold) - lag) / Math.max(1e-3, 1 - lag))
}

/** Root-to-tip order u (0..1) of feather i of n in set `setIndex` (humerus, forearm, hand sets in order). */
export function featherU(setIndex: number, i: number, n: number, sets: number): number {
  return (setIndex + (i + 0.5) / n) / sets
}

const _pose = makeWingPose()

/** Raw projected horizontal area (arbitrary units) for a fold value. */
function projected(fold: number): number {
  const sets = config.glider.wing.sets
  computeWingPose(fold, _pose)
  let sum = 0
  for (let si = 0; si < sets.length; si++) {
    const st = sets[si]
    // bone frame = product of the joint rotations down to the set's bone
    _qc.copy(_pose.shoulder)
    if (st.bone >= 1) _qc.multiply(_pose.elbow)
    if (st.bone >= 2) _qc.multiply(_pose.wrist)
    const ny = Math.abs(_n.set(0, 1, 0).applyQuaternion(_qc).y)
    const area = st.n * 0.5 * (st.len0 + st.len1) * st.width
    const spread = featherSpread(fold, featherU(si, st.n / 2, st.n, sets.length))
    sum += area * ny * (0.12 + 0.88 * spread)
  }
  return sum
}

/**
 * 0..1, roughly the projected horizontal wing area fraction, normalised so the packed pose is 0 (it
 * produces no lift) and the open pose is 1. For Phase 5 lift scaling.
 */
export function effectiveWingFactor(fold: number): number {
  const g0 = projected(0)
  const g1 = projected(1)
  if (g1 - g0 < 1e-9) return clamp01(fold)
  return clamp01((projected(fold) - g0) / (g1 - g0))
}
