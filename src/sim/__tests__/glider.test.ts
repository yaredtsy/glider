import { describe, expect, it } from 'vitest'
import { config } from '../../game/config'
import { computeWingPose, effectiveWingFactor, makeWingPose } from '../gliderKinematics'
import { RiderState } from '../rider'
import { TowBoat } from '../towboat'

const DEG = Math.PI / 180

describe('wing kinematics', () => {
  it('endpoints match config', () => {
    const f = config.glider.fold
    const c = computeWingPose(0, makeWingPose())
    expect(c.shoulder).toBeCloseTo(f.shoulderClosedDeg * DEG, 9)
    expect(c.mid).toBeCloseTo(f.midClosedDeg * DEG, 9)
    expect(c.tip).toBeCloseTo(f.tipClosedDeg * DEG, 9)
    expect(c.midSweep).toBeCloseTo(f.midSweepClosedDeg * DEG, 9)
    const o = computeWingPose(1, makeWingPose())
    expect(o.shoulder).toBeCloseTo(f.shoulderOpenDeg * DEG, 9)
    expect(o.mid).toBeCloseTo(f.midOpenDeg * DEG, 9)
    expect(o.tip).toBeCloseTo(f.tipOpenDeg * DEG, 9)
    expect(o.tipSweep).toBeCloseTo(f.tipSweepOpenDeg * DEG, 9)
  })

  it('has no NaN, even outside 0..1', () => {
    const p = makeWingPose()
    for (let i = -5; i <= 25; i++) {
      computeWingPose(i / 20, p)
      for (const v of Object.values(p)) expect(Number.isFinite(v)).toBe(true)
      expect(Number.isFinite(effectiveWingFactor(i / 20))).toBe(true)
    }
  })

  it('shoulder leads the mid and tip joints', () => {
    const f = config.glider.fold
    const p = computeWingPose(0.2, makeWingPose())
    const prog = (v: number, a: number, b: number) => (v - a) / (b - a)
    const s = prog(p.shoulder / DEG, f.shoulderClosedDeg, f.shoulderOpenDeg)
    const m = prog(p.mid / DEG, f.midClosedDeg, f.midOpenDeg)
    const t = prog(p.tip / DEG, f.tipClosedDeg, f.tipOpenDeg)
    expect(s).toBeGreaterThan(m)
    expect(m).toBeGreaterThanOrEqual(t)
  })

  it('wing factor is 0 packed, 1 open and roughly monotonic', () => {
    expect(effectiveWingFactor(0)).toBeCloseTo(0, 6)
    expect(effectiveWingFactor(1)).toBeCloseTo(1, 6)
    let prev = 0
    for (let i = 0; i <= 100; i++) {
      const v = effectiveWingFactor(i / 100)
      expect(v).toBeGreaterThanOrEqual(prev - 0.05)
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
})
