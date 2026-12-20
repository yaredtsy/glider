import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { config } from '../../game/config'
import { RiderState } from '../rider'
import { Rope } from '../rope'
import { TowSystem } from '../tow'
import { TowBoat } from '../towboat'

const DT = 1 / 60
/** flip to print the measured numbers while tuning */
const DEBUG = false as boolean
const log = (...a: unknown[]) => {
  if (DEBUG) console.log(...a)
}

let savedSea = 1
let savedKiteLen = 25
let savedBRS = 0
let savedEA = 0
let savedDampTime = 0
let savedDampRatio = 1
/** kite geometry tests pin the original stiff line and two-way coupling */
const stiffLine = () => {
  config.rope.EA = 160000
  config.rope.dampTime = 0.03
  config.rope.dampRatio = 0
  // the dev-only test kite is validated with the old two-way coupling
  config.tow.boatReactionScale = 0.35
}
beforeEach(() => {
  savedEA = config.rope.EA
  savedDampTime = config.rope.dampTime
  savedDampRatio = config.rope.dampRatio
  savedSea = config.waves.seaState
  savedKiteLen = config.rope.kiteLength
  savedBRS = config.tow.boatReactionScale
  config.waves.seaState = 0
})
afterEach(() => {
  config.waves.seaState = savedSea
  config.rope.kiteLength = savedKiteLen
  config.tow.boatReactionScale = savedBRS
  config.rope.EA = savedEA
  config.rope.dampTime = savedDampTime
  config.rope.dampRatio = savedDampRatio
})

function rng(seed: number) {
  let a = seed
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0
    return a / 4294967296
  }
}

/** Rope with both ends pinned (no bodies). Returns a stepper. */
function pinned(L: number, a: Vector3, b: Vector3) {
  const rope = new Rope()
  rope.init(L, a.x, a.y, a.z, b.x, b.y, b.z)
  let t = 0
  const step = (seconds: number, each?: () => void) => {
    const n = Math.round(seconds / DT)
    for (let i = 0; i < n; i++) {
      rope.stepFree(DT, t, a, a, b, b)
      each?.()
      t += DT
    }
  }
  return { rope, step }
}

/** Analytic catenary sag for span d and length L. */
function catenarySag(d: number, L: number) {
  let lo = 0.5
  let hi = 500
  for (let i = 0; i < 100; i++) {
    const a = 0.5 * (lo + hi)
    // arc length for parameter a: 2 a sinh(d / 2a) ; decreasing in a
    if (2 * a * Math.sinh(d / (2 * a)) > L) lo = a
    else hi = a
  }
  const a = 0.5 * (lo + hi)
  return a * (Math.cosh(d / (2 * a)) - 1)
}

function maxStretch(rope: Rope) {
  let m = 0
  for (let i = 0; i < rope.n; i++) {
    const k = 3 * i
    const len = Math.hypot(rope.x[k + 3] - rope.x[k], rope.x[k + 4] - rope.x[k + 1], rope.x[k + 5] - rope.x[k + 2])
    m = Math.max(m, len / (rope.L / rope.n) - 1)
  }
  return m
}

function makeTow() {
  const boat = new TowBoat()
  const rider = new RiderState()
  const tow = new TowSystem(boat, rider)
  return { boat, rider, tow }
}

describe('Rope', () => {
  it('hangs as a catenary between two fixed ends', () => {
    const a = new Vector3(-10, 20, 0)
    const b = new Vector3(10, 20, 0)
    const { rope, step } = pinned(25, a, b)
    step(60)
    const mid = rope.x[3 * (rope.n / 2) + 1]
    const sag = 20 - mid
    const ana = catenarySag(20, 25)
    log('catenary sag', sag, 'analytic', ana, 'stretch', maxStretch(rope))
    expect(Math.abs(sag - ana) / ana).toBeLessThan(0.15)
    expect(maxStretch(rope)).toBeLessThan(0.01)
  })

  it('has almost no end tension when slack', () => {
    const { rope, step } = pinned(25, new Vector3(0, 20, 0), new Vector3(10, 20, 0))
    step(40)
    log('slack tension', rope.tensionA, rope.tensionB)
    expect(rope.tensionA).toBeLessThan(30)
    expect(rope.tensionB).toBeLessThan(30)
  })

  it('transmits EA * strain when pulled taut', () => {
    const L = 25
    const { rope, step } = pinned(L, new Vector3(0, 20, 0), new Vector3(L * 1.03, 20, 0))
    step(6)
    const expected = config.rope.EA * 0.03
    log('taut', rope.tensionA, rope.tensionB, 'expected', expected)
    expect(Math.abs(rope.tensionA - expected) / expected).toBeLessThan(0.15)
    expect(Math.abs(rope.tensionB - expected) / expected).toBeLessThan(0.15)
  })

  it('winch: pay-out reaches the target; reel-in under load is power-limited', () => {
    // pay out
    const p = pinned(10, new Vector3(0, 20, 0), new Vector3(5, 20, 0))
    p.rope.targetLength = 40
    let maxRate = 0
    p.step(10, () => (maxRate = Math.max(maxRate, p.rope.winchSpeed)))
    expect(p.rope.L).toBeCloseTo(40, 2)
    expect(p.rope.reelState).toBe('HOLD')
    expect(maxRate).toBeLessThanOrEqual(config.rope.maxPayRate + 1e-6)
    expect(maxRate).toBeGreaterThan(7)

    // reel in: unloaded (slack) vs under ~3 kN
    const reel = (strain: number) => {
      const L = 40
      const q = pinned(L, new Vector3(0, 20, 0), new Vector3(strain >= 0 ? L * (1 + strain) : 10, 20, 0))
      q.step(5)
      const tension = q.rope.tensionA
      q.rope.targetLength = 20
      let peak = 0
      q.step(0.5, () => (peak = Math.max(peak, -q.rope.winchSpeed)))
      return { peak, tension }
    }
    const free = reel(-1)
    const loaded = reel(3000 / config.rope.EA)
    log('reel free', free, 'loaded', loaded)
    expect(loaded.tension).toBeGreaterThan(2000)
    expect(free.peak).toBeGreaterThan(5)
    // 0.6 -> 0.8: the softer line (EA 160 -> 40 kN, realistic stretch) loads up more slowly during the 0.5 s window
    expect(loaded.peak).toBeLessThan(free.peak * 0.8)
    expect(loaded.peak).toBeLessThan(config.rope.winchPower / 2000 + 0.5)
  })

  it('floats within 0.3 m of calm water when slack', () => {
    const { rope, step } = pinned(12, new Vector3(0, 0, 0), new Vector3(6, 0, 0))
    step(20)
    let worst = 0
    for (let i = 1; i < rope.n; i++) worst = Math.max(worst, Math.abs(rope.x[3 * i + 1]))
    log('water worst', worst)
    expect(worst).toBeLessThan(0.3)
  })
})

describe('Tow (boat + rope + kite)', () => {
  function run(tow: TowSystem, seconds: number, each?: (t: number) => void, t0 = 0) {
    const n = Math.round(seconds / DT)
    let t = t0
    for (let i = 0; i < n; i++) {
      each?.(t)
      tow.step(DT, t)
      t += DT
    }
    return t
  }

  it('lifts the kite off at full throttle on a 30 m line', () => {
    stiffLine()
    config.rope.kiteLength = 30
    const { boat, tow } = makeTow()
    tow.setMode('kite', 0)
    boat.controls.throttle = 1
    let peakT = 0
    let worstStretch = 0
    let nan = false
    run(tow, 30, (t) => {
      const r = tow.rope
      peakT = Math.max(peakT, r.tensionA, r.tensionB)
      if (t > 8) worstStretch = Math.max(worstStretch, Math.abs(r.pathLength - r.L) / r.L)
      if (!Number.isFinite(tow.kite.pos.x + tow.kite.pos.y + boat.body.pos.x + r.pathLength)) nan = true
    })
    log('tow alt', tow.kite.altitude, 'airspeed', tow.kite.airspeed, 'boat', boat.speed, 'peakT', peakT, 'stretch', worstStretch)
    expect(nan).toBe(false)
    expect(tow.kite.altitude).toBeGreaterThan(6)
    expect(peakT).toBeLessThan(config.rope.maxTension)
    expect(worstStretch).toBeLessThan(0.04)
  })

  function steadyAltitude(L: number) {
    config.rope.kiteLength = L
    const { boat, tow } = makeTow()
    tow.setMode('kite', 0)
    boat.controls.throttle = 1
    let sum = 0
    let n = 0
    run(tow, 45, (t) => {
      if (t > 35) {
        sum += tow.kite.altitude
        n++
      }
    })
    return sum / n
  }

  it('flies higher on a longer rope', () => {
    const a25 = steadyAltitude(25)
    const a60 = steadyAltitude(60)
    log('altitude 25 m', a25, '60 m', a60)
    expect(a60).toBeGreaterThan(a25)
  })

  function turnRadii(L: number, steer = 1) {
    config.rope.kiteLength = L
    const { boat, tow } = makeTow()
    tow.setMode('kite', 0)
    boat.controls.throttle = 1
    run(tow, 15)
    boat.controls.steer = steer
    const tEnd = run(tow, 22, undefined, 15)
    // sample one more stretch and fit the circle centre as the mean position over whole revolutions
    const bp: Vector3[] = []
    const kp: Vector3[] = []
    const ks: number[] = []
    let yaw = 0
    let t = tEnd
    const n = Math.round(14 / DT)
    for (let i = 0; i < n; i++) {
      tow.step(DT, t)
      t += DT
      bp.push(boat.body.pos.clone())
      kp.push(tow.kite.pos.clone())
      ks.push(tow.kite.vel.length())
      yaw += boat.body.angVel.y * DT
    }
    const revs = Math.max(1, Math.floor(Math.abs(yaw) / (2 * Math.PI)))
    const m = Math.min(n, Math.round(n * ((revs * 2 * Math.PI) / Math.abs(yaw))))
    const c = new Vector3()
    for (let i = n - m; i < n; i++) c.add(bp[i])
    c.divideScalar(m)
    let rb = 0
    let rk = 0
    let sk = 0
    for (let i = n - m; i < n; i++) {
      rb += Math.hypot(bp[i].x - c.x, bp[i].z - c.z)
      rk += Math.hypot(kp[i].x - c.x, kp[i].z - c.z)
      sk += ks[i]
    }
    return { rb: rb / m, rk: rk / m, kiteSpeed: sk / m, boatSpeed: boat.speed, revs: Math.abs(yaw) / (2 * Math.PI) }
  }

  /** water start: kite on the water behind a stationary boat, full throttle. Returns the time it first exceeds 3 m. */
  function waterStart(sea: number, limit: number) {
    config.waves.seaState = sea
    config.rope.kiteLength = 48
    const { boat, tow } = makeTow()
    tow.setMode('kite', 0)
    boat.controls.throttle = 1
    let t = 0
    let airborne = -1
    let peak = 0
    for (let i = 0; i < limit * 60; i++, t += DT) {
      tow.step(DT, t)
      peak = Math.max(peak, tow.kite.altitude)
      if (airborne < 0 && tow.kite.altitude > 3) airborne = t
    }
    log('water start sea', sea, 'airborne at', airborne, 'peak alt', peak)
    return airborne
  }

  it('gets airborne from a water start on 48 m (calm: 15 s, sea state 1: 20 s)', () => {
    const calm = waterStart(0, 15)
    expect(calm).toBeGreaterThan(0)
    const rough = waterStart(1, 20)
    expect(rough).toBeGreaterThan(0)
  })

  it('recovers after paying out from 25 m to 48 m and holding', () => {
    for (const sea of [0, 1]) {
      config.waves.seaState = sea
      config.rope.kiteLength = 25
      const { boat, tow } = makeTow()
      tow.setMode('kite', 0)
      boat.controls.throttle = 1
      let t = run(tow, 30)
      expect(tow.kite.altitude).toBeGreaterThan(3)
      tow.rope.targetLength = 48
      // pay out at the max rate until the winch reaches the target (HOLD)
      for (let i = 0; i < 20 * 60 && !(tow.rope.L > 47.99 && tow.rope.reelState === 'HOLD'); i++, t += DT) tow.step(DT, t)
      expect(tow.rope.L).toBeCloseTo(48, 1)
      run(tow, 10, undefined, t)
      const ratio = tow.kite.airspeed / boat.speed
      log('recovery sea', sea, 'airspeed/boat', ratio, 'alt', tow.kite.altitude, 'T', tow.rope.tensionA)
      expect(Math.abs(ratio - 1)).toBeLessThan(0.15)
      expect(tow.kite.altitude).toBeGreaterThan(1)
    }
  })

  it('docked: short slack rope on the rider mount, stable while the boat drives in waves', () => {
    config.waves.seaState = 1
    const { boat, tow } = makeTow()
    expect(tow.mode).toBe('docked')
    boat.controls.throttle = 1
    boat.controls.steer = 0.3
    const w = new Vector3()
    const m = new Vector3()
    let worst = 0
    let peakT = 0
    let nan = false
    run(tow, 20, (t) => {
      const r = tow.rope
      boat.winchWorld(w)
      for (let i = 0; i <= r.n; i++) worst = Math.max(worst, Math.hypot(r.x[3 * i] - w.x, r.x[3 * i + 1] - w.y, r.x[3 * i + 2] - w.z) / r.L)
      peakT = Math.max(peakT, r.tensionA, r.tensionB)
      if (!Number.isFinite(r.pathLength + boat.body.pos.x)) nan = true
      void t
    })
    tow.farEnd(m)
    log('docked L', tow.rope.L, 'reach', worst, 'peakT', peakT)
    expect(nan).toBe(false)
    expect(tow.rope.L).toBeLessThan(3)
    expect(tow.rope.L).toBeGreaterThan(1)
    expect(worst).toBeLessThan(1.05)
    expect(peakT).toBeLessThan(500)
    // the far end rides on the rider mount (boat-local), the winch stays locked
    tow.nudgeTarget(20)
    expect(tow.rope.targetLength).toBeLessThan(3)
  })

  it('K toggles kite mode: kite spawns behind the boat at the target length, despawns on return', () => {
    const { boat, tow } = makeTow()
    run(tow, 2)
    tow.setMode('kite', 2)
    expect(tow.kite.active).toBe(true)
    expect(tow.rope.L).toBeCloseTo(config.rope.kiteLength, 3)
    const w = new Vector3()
    boat.winchWorld(w)
    const behind = new Vector3(0, 0, 1).applyQuaternion(boat.body.quat)
    const d = tow.kite.pos.clone().sub(w)
    expect(d.length()).toBeGreaterThan(config.rope.kiteLength * 0.9)
    expect(d.normalize().dot(behind)).toBeGreaterThan(0.99)
    // Q = pay out, hold; E = reel in
    tow.winchCmd = 1
    run(tow, 1.5, undefined, 2)
    expect(tow.rope.L).toBeGreaterThan(config.rope.kiteLength + 5)
    tow.winchCmd = 0
    run(tow, 1, undefined, 3.5)
    const held = tow.rope.L
    run(tow, 1, undefined, 4.5)
    expect(tow.rope.L).toBeCloseTo(held, 1)
    tow.setMode('docked', 6)
    expect(tow.kite.active).toBe(false)
    expect(tow.rope.L).toBeLessThan(3)
    run(tow, 3, undefined, 6)
    expect(Number.isFinite(tow.rope.pathLength)).toBe(true)
  })

  it('swings wider on a longer rope in a turn', () => {
    stiffLine()
    const r20 = turnRadii(20)
    const r60 = turnRadii(60)
    log('turn L=20', r20, 'L=60', r60)
    expect(r60.rk).toBeGreaterThan(r20.rk)
    expect(r60.rk).toBeGreaterThan(r60.rb)
    expect(r20.rk).toBeGreaterThan(r20.rb)
  })

  // scaled with the boat speed (24 -> 39 m/s): 0.6 x 24/39, so the whip loads on the short lines stay comparable
  const STEER_AMP = 0.37
  it('stays stable for random steering at several rope lengths', () => {
    config.tow.boatReactionScale = 0.35 // dev-only test kite: validated with two-way coupling
    for (const L of [3, 20, 60, 140]) {
      config.rope.kiteLength = L
      const { boat, tow } = makeTow()
      tow.setMode('kite', 0)
      const rnd = rng(7 + L)
      boat.controls.throttle = 1
      let steer = 0
      let nan = false
      let maxSpeed = 0
      let maxReach = 0
      let peakT = 0
      run(tow, 20, (t) => {
        if (Math.round(t / DT) % 60 === 0) steer = (rnd() * 2 - 1) * STEER_AMP
        boat.controls.steer = steer
        const r = tow.rope
        const w = new Vector3()
        boat.winchWorld(w)
        for (let i = 0; i <= r.n; i++) {
          const d = Math.hypot(r.x[3 * i] - w.x, r.x[3 * i + 1] - w.y, r.x[3 * i + 2] - w.z)
          maxReach = Math.max(maxReach, d / r.L)
          if (!Number.isFinite(d)) nan = true
        }
        maxSpeed = Math.max(maxSpeed, tow.kite.vel.length(), boat.speed)
        peakT = Math.max(peakT, r.tensionA, r.tensionB)
        if (!Number.isFinite(boat.body.pos.x + tow.kite.pos.x + boat.body.quat.w)) nan = true
      })
      log('sweep L', L, 'maxSpeed', maxSpeed, 'reach', maxReach, 'peakT', peakT)
      expect(nan).toBe(false)
      expect(maxSpeed).toBeLessThan(60)
      // L + 5 %, plus the stretch the rope is allowed under the weak-link clamp (2 x maxTension / EA = 10 %):
      // snap loads above 8 kN (crack-the-whip on a short line) are not transmitted, so the line gives instead
      expect(maxReach).toBeLessThan(1.05 + (2 * config.rope.maxTension) / config.rope.EA)
    }
  })
})
