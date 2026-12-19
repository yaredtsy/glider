import { config } from '../game/config'

/** Joint angles in radians. Hinge axes are chordwise (along the glider's longitudinal axis). */
export interface WingPose {
  /** spine -> inner panel hinge, + = wing tip up (glider frame) */
  shoulder: number
  /** inner -> mid hinge, relative to the inner panel */
  mid: number
  /** mid -> tip hinge, relative to the mid panel */
  tip: number
  /** in-plane sweep-back angles (about each panel's normal), same joints */
  shoulderSweep: number
  midSweep: number
  tipSweep: number
}

export const makeWingPose = (): WingPose => ({ shoulder: 0, mid: 0, tip: 0, shoulderSweep: 0, midSweep: 0, tipSweep: 0 })

const DEG = Math.PI / 180
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
const smooth = (x: number) => {
  const t = clamp01(x)
  return t * t * (3 - 2 * t)
}

/** Eased joint progress for a staggered joint: smoothstep plus a short overshoot bump near full open (snap-lock). */
function ease(fold: number, delay: number, window: number, overshoot: number): number {
  const t = clamp01((fold - delay) / window)
  return smooth(t) + overshoot * Math.sin(Math.PI * clamp01((t - 0.75) / 0.25))
}

/**
 * Map fold (0 = packed, 1 = open) to the per-side joint angles. The shoulder leads, the mid and tip joints
 * follow with delays. Endpoints are exactly the closed / open angles from `config.glider.fold`.
 */
export function computeWingPose(fold: number, out: WingPose = makeWingPose()): WingPose {
  const f = config.glider.fold
  const x = clamp01(fold)
  const maxDelay = Math.max(f.shoulderDelay, f.midDelay, f.tipDelay)
  const window = Math.max(1e-3, 1 - maxDelay)
  const es = ease(x, f.shoulderDelay, window, f.overshoot)
  const em = ease(x, f.midDelay, window, f.overshoot)
  const et = ease(x, f.tipDelay, window, f.overshoot)
  out.shoulder = (f.shoulderClosedDeg + (f.shoulderOpenDeg - f.shoulderClosedDeg) * es) * DEG
  out.mid = (f.midClosedDeg + (f.midOpenDeg - f.midClosedDeg) * em) * DEG
  out.tip = (f.tipClosedDeg + (f.tipOpenDeg - f.tipClosedDeg) * et) * DEG
  out.shoulderSweep = (f.shoulderSweepClosedDeg + (f.shoulderSweepOpenDeg - f.shoulderSweepClosedDeg) * es) * DEG
  out.midSweep = (f.midSweepClosedDeg + (f.midSweepOpenDeg - f.midSweepClosedDeg) * em) * DEG
  out.tipSweep = (f.tipSweepClosedDeg + (f.tipSweepOpenDeg - f.tipSweepClosedDeg) * et) * DEG
  return out
}

function polyArea(p: [number, number][]): number {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length]
    a += p[i][0] * q[1] - q[0] * p[i][1]
  }
  return Math.abs(a) * 0.5
}

const _pose = makeWingPose()

/** Raw projected-horizontal-area sum of the three panels for a fold value (arbitrary units). */
function projected(fold: number): number {
  const P = config.glider.panels
  computeWingPose(fold, _pose)
  const a1 = _pose.shoulder
  const a2 = a1 + _pose.mid
  const a3 = a2 + _pose.tip
  return (
    polyArea(P.inner) * Math.max(0, Math.cos(a1)) +
    polyArea(P.mid) * Math.max(0, Math.cos(a2)) +
    polyArea(P.tip) * Math.max(0, Math.cos(a3))
  )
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
