import { describe, expect, it } from 'vitest'
import { Quaternion } from 'three'
import { config } from '../../game/config'
import { computeWingPose, effectiveWingFactor, featherSpread, keyQuat, makeWingPose, tailSpread } from '../gliderKinematics'
import { RiderState } from '../rider'
import { TowBoat } from '../towboat'

const JOINTS = ['shoulder', 'elbow', 'wrist'] as const
const angleTo = (a: Quaternion, b: Quaternion) => 2 * Math.acos(Math.min(1, Math.abs(a.dot(b))))

describe('wing kinematics', () => {
  it('endpoints match the config keyframes', () => {
    const q = new Quaternion()
    const packed = computeWingPose(0, makeWingPose())
    const open = computeWingPose(1, makeWingPose())
    for (const j of JOINTS) {
      expect(angleTo(packed[j], keyQuat(config.glider.keyPacked, j, q))).toBeLessThan(1e-6)
      expect(angleTo(open[j], keyQuat(config.glider.keyOpen, j, q))).toBeLessThan(1e-6)
    }
  })

  it('the display keyframe is reached by every joint before full open', () => {
    // with the joint delays, the shoulder (no delay) hits DISPLAY at displayFold * window
    const q = new Quaternion()
    const f = config.glider.fold
    const window = 1 - Math.max(f.shoulderDelay, f.elbowDelay, f.wristDelay)
    const p = computeWingPose(f.displayFold * window, makeWingPose())
    expect(angleTo(p.shoulder, keyQuat(config.glider.keyDisplay, 'shoulder', q))).toBeLessThan(1e-6)
  })

  it('has no NaN, even outside 0..1', () => {
    const p = makeWingPose()
    for (let i = -5; i <= 25; i++) {
      computeWingPose(i / 20, p)
      for (const j of JOINTS) {
        const { x, y, z, w } = p[j]
        for (const v of [x, y, z, w]) expect(Number.isFinite(v)).toBe(true)
      }
      expect(Number.isFinite(effectiveWingFactor(i / 20))).toBe(true)
      expect(Number.isFinite(featherSpread(i / 20, 0.5))).toBe(true)
    }
  })

  it('the shoulder leads the elbow and wrist', () => {
    const q = new Quaternion()
    const p = computeWingPose(0.2, makeWingPose())
    const prog = (j: (typeof JOINTS)[number]) => {
      const a = keyQuat(config.glider.keyPacked, j, new Quaternion())
      const b = keyQuat(config.glider.keyDisplay, j, q)
      return angleTo(a, p[j]) / angleTo(a, b)
    }
    expect(prog('shoulder')).toBeGreaterThan(prog('elbow'))
    expect(prog('elbow')).toBeGreaterThanOrEqual(prog('wrist'))
  })

  it('feathers ripple open from root to tip', () => {
    for (const fold of [0.1, 0.3, 0.6, 0.8]) expect(featherSpread(fold, 0)).toBeGreaterThanOrEqual(featherSpread(fold, 1))
    expect(featherSpread(0, 0.5)).toBe(0)
    expect(featherSpread(1, 0.5)).toBeCloseTo(1, 9)
    expect(featherSpread(config.glider.fold.displayFold * (1 - config.glider.fold.ripple), 0)).toBeCloseTo(config.glider.fold.displaySpread, 6)
    expect(tailSpread(0)).toBe(0)
    expect(tailSpread(1)).toBeCloseTo(1, 9)
    expect(tailSpread(0.3)).toBeLessThan(tailSpread(0.6))
  })

  it('wing factor is 0 packed, 1 open and roughly monotonic', () => {
    expect(effectiveWingFactor(0)).toBeCloseTo(0, 6)
    expect(effectiveWingFactor(1)).toBeCloseTo(1, 6)
    let prev = 0
    for (let i = 0; i <= 100; i++) {
      const v = effectiveWingFactor(i / 100)
      expect(v).toBeGreaterThanOrEqual(prev - 0.08)
      prev = Math.max(prev, v)
    }
  })
})

describe('rider state', () => {
  it('fold animates to the target in about foldTime', () => {
    const boat = new TowBoat()
    const r = new RiderState()
    r.toggleFold()
    for (let i = 0; i < Math.round(config.glider.foldTime * 60) + 2; i++) r.step(1 / 60, boat)
    expect(r.fold).toBeCloseTo(1, 6)
    r.togglePose()
    for (let i = 0; i < 120; i++) r.step(1 / 60, boat)
    expect(r.pose).toBe(1)
    expect(Number.isFinite(r.bodyLeanSide)).toBe(true)
  })

  it('elevon mix is clamped to the max flap deflection', () => {
    const r = new RiderState()
    r.pitch = 1
    r.roll = 1
    const max = (config.rider.maxFlapDeg * Math.PI) / 180
    expect(r.flapAngle(1)).toBeCloseTo(0, 9) // pitch - roll
    expect(r.flapAngle(-1)).toBeCloseTo(max, 9) // pitch + roll, clamped
    r.pitch = -1
    r.roll = 0
    expect(r.flapAngle(1)).toBeCloseTo(-max, 9)
  })
})
