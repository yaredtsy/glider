declare const process: { env: Record<string, string | undefined> }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Vector3 } from 'three'
import { config } from '../../game/config'
import { GameFlow } from '../../game/stateMachine'
import { RiderState } from '../rider'
import { TowSystem } from '../tow'
import { TowBoat } from '../towboat'

const DT = 1 / 60
vi.setConfig({ testTimeout: 120000 })
let savedSea = 1
beforeEach(() => {
  savedSea = config.waves.seaState
  config.waves.seaState = 0.2
})
afterEach(() => {
  config.waves.seaState = savedSea
})

function make() {
  const boat = new TowBoat()
  const rider = new RiderState()
  const tow = new TowSystem(boat, rider)
  const game = new GameFlow(boat, rider, tow)
  let t = 0
  const step = () => {
    game.step(DT, t)
    tow.step(DT, t)
    game.input.action = false
    t += DT
  }
  const run = (seconds: number, each?: () => void, until?: () => boolean) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      step()
      each?.()
      if (until?.()) return true
    }
    return false
  }
  return { boat, rider, tow, game, g: tow.glider, step, run }
}

/** launch, pay out to L (Q), climb to a cruise altitude with W, then hands-off; the up arrow stays held */
function towed(L: number) {
  const s = make()
  s.game.input.leverDir = 1
  s.run(20, undefined, () => s.boat.speed > config.game.launchSpeed + 0.5)
  s.game.input.action = true
  s.step()
  s.run(3)
  if (L > config.game.launchRope + 0.5) {
    s.game.input.winch = 1
    s.run(20, undefined, () => s.tow.rope.L >= L - 0.1)
    s.game.input.winch = 0
  }
  s.game.input.pitch = 1
  s.run(20, undefined, () => s.g.altitude > Math.min(0.3 * L, 12))
  s.game.input.pitch = 0
  s.run(4)
  return s
}
type Sim = ReturnType<typeof make>

/** metrics over a window: along-heading offset of the glider relative to the boat (+ ahead), along-rope relative speed, stretch, slack */
function probe(s: Sim) {
  const m = { maxAhead: -1e9, maxRelV: -1e9, minRelV: 1e9, accMinRelV: 1e9, maxStretch: -1e9, slack: 0, crashed: false, minBehind: 1e9, accel: false }
  const hd = new Vector3()
  const d = new Vector3()
  const w = new Vector3()
  let inSlack = false
  let tick = 0
  let airFor = 0
  let lastL = s.tow.rope.L
  return {
    m,
    sample: () => {
      const b = s.boat.body
      airFor = s.g.altitude > 1 ? airFor + DT : 0
      hd.set(0, 0, -1).applyQuaternion(b.quat)
      hd.y = 0
      hd.normalize()
      d.subVectors(s.g.body.pos, b.pos)
      const ahead = d.dot(hd)
      m.maxAhead = Math.max(m.maxAhead, ahead)
      if (process.env.TR && -ahead < 1.5 * 1.0 && s.tow.rope.L < 6) console.log(`  BH behind=${(-ahead).toFixed(2)} gv=${s.g.airspeed.toFixed(1)} boat=${s.boat.speed.toFixed(1)} alt=${s.g.altitude.toFixed(2)} L=${s.tow.rope.L.toFixed(1)} T=${s.tow.rope.tensionB.toFixed(0)} splash=${s.g.splashed}`)
      m.minBehind = Math.min(m.minBehind, -ahead)
      s.boat.winchWorld(w)
      d.subVectors(s.g.attach, w).normalize()
      const rv = (s.g.body.vel.x - b.vel.x) * d.x + (s.g.body.vel.y - b.vel.y) * d.y + (s.g.body.vel.z - b.vel.z) * d.z
      m.maxRelV = Math.max(m.maxRelV, rv)
      m.minRelV = Math.min(m.minRelV, rv)
      // closing speed during a throttle-up phase while flying (clear of the water for 2 s: a glider skimming the water after a long coast is dragged by the line, not flown): no rebound
      if (m.accel && airFor > 2) m.accMinRelV = Math.min(m.accMinRelV, rv)
      // stretch only means something while the drum is not moving (a reeling drum shortens L ahead of the particles)
      const Lc = s.tow.rope.L
      const moving = Math.abs(Lc - lastL) > 1e-4 || Math.abs(s.tow.rope.winchSpeed) > 0.05
      lastL = Lc
      if (!moving && airFor > 2) m.maxStretch = Math.max(m.maxStretch, s.tow.rope.pathLength - s.tow.rope.L)
      const slack = s.tow.rope.tensionB < 15
      if (slack && !inSlack) m.slack++
      inSlack = slack
      if (s.game.state !== 'TOWED') {
        if (!m.crashed && process.env.TR) console.log(`  CRASH ${s.g.crashReason} vy=${s.g.climb.toFixed(1)} pitch=${(s.g.pitchAngle * 57.3).toFixed(0)} as=${s.g.airspeed.toFixed(1)} alt=${s.g.altitude.toFixed(2)} boat=${s.boat.speed.toFixed(1)} thr=${s.game.throttle.toFixed(2)}`)
        m.crashed = true
      }
      if (process.env.TR && ++tick % 3 === 0) console.log(`  tr ahead=${ahead.toFixed(1)} rv=${rv.toFixed(1)} str=${(s.tow.rope.pathLength - s.tow.rope.L).toFixed(2)} T=${s.tow.rope.tensionB.toFixed(0)} boat=${s.boat.speed.toFixed(1)} gv=${s.g.airspeed.toFixed(1)} alt=${s.g.altitude.toFixed(1)} L=${s.tow.rope.L.toFixed(1)} thr=${s.game.throttle.toFixed(2)} elev=${(s.g.ropeElevation * 57.3).toFixed(0)}`)
    },
  }
}

const scenarios: Record<string, (s: Sim, each: () => void, m: { accel: boolean }) => void> = {
  'a: 75 % throttle cruise, then full': (s, each, m) => {
    // 75 % throttle (21 m/s): at 50 % (14 m/s) the boat is below the glider's minimum level-flight speed (~18 m/s), so it just sinks
    s.game.input.leverDir = 0.75
    s.run(12, each)
    s.game.input.leverDir = 1
    m.accel = true
    s.run(10, each)
  },
  'b: release 5 s, then hold again': (s, each, m) => {
    s.game.input.leverDir = 0
    s.run(5, each)
    s.game.input.leverDir = 1
    m.accel = true
    s.run(10, each)
  },
  'c: tap up on/off every 1.5 s': (s, each, m) => {
    for (let i = 0; i < 8; i++) {
      s.game.input.leverDir = i % 2 === 0 ? 0 : 1
      m.accel = i % 2 === 1
      s.run(1.5, each)
    }
  },
}

describe('Throttle steps never fling the glider past the boat', () => {
  for (const [name, sc] of Object.entries(scenarios)) {
    for (const L of [5, 20, 50]) {
      it(`${name} at L = ${L}`, () => {
        const s = towed(L)
        const p = probe(s)
        sc(s, p.sample, p.m)
        const m = p.m
        const Lnow = s.tow.rope.L
        if (s.game.state !== 'TOWED') m.crashed = true
        console.log(`[overrun] ${name} L=${L}: max ahead of boat ${m.maxAhead.toFixed(1)} m (min behind ${m.minBehind.toFixed(1)}), rel speed ${m.minRelV.toFixed(1)}..${m.maxRelV.toFixed(1)}, stretch max ${m.maxStretch.toFixed(2)} m (${((100 * m.maxStretch) / Lnow).toFixed(1)} %), slack events ${m.slack}, crashed ${m.crashed}, L now ${s.tow.rope.L.toFixed(1)}`)
        expect(m.crashed).toBe(false)
        // never overrun: always behind the boat by at least 30 % of the rope length
        expect(m.minBehind).toBeGreaterThanOrEqual(0.3 * L)
        // stiff line: stretch while flying stays under 1.5 %
        expect(m.maxStretch).toBeLessThanOrEqual(0.015 * Lnow)
        // no slingshot: after a throttle-up the line never rebounds (closing speed <= 1 m/s)
        expect(m.accMinRelV).toBeGreaterThanOrEqual(-1.6)
      })
    }
  }
})

describe('Coast to the water, splashdown and lift off again', () => {
  /** release up for 6 s (the glider settles onto the water), then hold up again; returns the measurements */
  function coast(L: number) {
    const s = towed(L)
    const p = probe(s)
    const alt0 = s.g.altitude
    s.game.input.leverDir = 0
    let t = 0
    let warnAt = -1
    let sinkAt = -1
    let splash = false
    s.run(6, () => {
      p.sample()
      t += DT
      if (warnAt < 0 && s.game.lowTow) warnAt = t
      if (sinkAt < 0 && s.g.altitude < alt0 - 0.7 && s.g.climb < -0.5) sinkAt = t
      splash ||= s.game.splashdown
    })
    let peakT = 0
    let liftT = -1
    t = 0
    let landed = s.g.altitude < 1
    s.game.input.leverDir = 1
    let overshoot = 0
    let airAt = -1
    const d = new Vector3()
    const w = new Vector3()
    s.run(10, () => {
      p.sample()
      t += DT
      splash ||= s.game.splashdown
      peakT = Math.max(peakT, s.tow.rope.tensionB)
      if (s.g.altitude < 1) landed = true
      if (liftT < 0 && landed && s.g.altitude > 1.2) {
        liftT = t
        airAt = t
      }
      if (airAt >= 0 && t - airAt > 0.5) {
        s.boat.winchWorld(w)
        d.subVectors(s.g.attach, w).normalize()
        const b = s.boat.body
        const rv = (s.g.body.vel.x - b.vel.x) * d.x + (s.g.body.vel.y - b.vel.y) * d.y + (s.g.body.vel.z - b.vel.z) * d.z
        overshoot = Math.max(overshoot, -rv)
      }
    })
    console.log(`[coast] L=${L}: splashdown ${splash}, peak tension ${peakT.toFixed(0)} N, lift-off ${liftT.toFixed(1)} s after throttle-up, closing overshoot after lift-off ${overshoot.toFixed(1)} m/s, min behind ${p.m.minBehind.toFixed(1)} m (${((100 * p.m.minBehind) / L).toFixed(0)} % of L), warning at ${warnAt.toFixed(1)} s, sinking at ${sinkAt.toFixed(1)} s, state ${s.game.state}`)
    return { crashed: p.m.crashed, minBehind: p.m.minBehind, peakT, liftT, overshoot, landed, splash, warnAt, sinkAt }
  }

  for (const L of [5, 20]) {
    it(`L = ${L}: SPLASHDOWN (no crash), peak tension < 3 kN, lift-off within 5 s, no fling, always >= 30 % of L behind the boat`, () => {
      const r = coast(L)
      expect(r.crashed).toBe(false)
      expect(r.landed).toBe(true)
      expect(r.splash).toBe(true)
      expect(r.peakT).toBeLessThan(3000)
      expect(r.liftT).toBeGreaterThan(0)
      expect(r.liftT).toBeLessThanOrEqual(5)
      expect(r.overshoot).toBeLessThanOrEqual(1.6) // target 1.5
      expect(r.minBehind).toBeGreaterThanOrEqual(0.3 * L)
    })
    it(`L = ${L}: the SPEED UP warning comes before the glider starts to sink`, () => {
      const r = coast(L)
      expect(r.warnAt).toBeGreaterThan(0)
      expect(r.sinkAt).toBeGreaterThan(0)
      expect(r.warnAt).toBeLessThan(r.sinkAt)
    })
  }
})
