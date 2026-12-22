import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { config } from '../../game/config'
import { GameFlow } from '../../game/stateMachine'
import { RiderState } from '../rider'
import { TowSystem } from '../tow'
import { TowBoat } from '../towboat'

const DT = 1 / 60
vi.setConfig({ testTimeout: 120000 })
const DEBUG = false as boolean

let savedSea = 1
beforeEach(() => {
  savedSea = config.waves.seaState
  config.waves.seaState = 0
})
afterEach(() => {
  config.waves.seaState = savedSea
})

function make() {
  const boat = new TowBoat()
  const rider = new RiderState()
  const tow = new TowSystem(boat, rider)
  const game = new GameFlow(boat, rider, tow)
  const g = tow.glider
  let t = 0
  const step = () => {
    game.step(DT, t)
    tow.step(DT, t)
    game.input.action = false
    t += DT
  }
  const run = (seconds: number, each?: () => void, until?: () => boolean) => {
    const n = Math.round(seconds / DT)
    for (let i = 0; i < n; i++) {
      step()
      each?.()
      if (until?.()) return true
    }
    return false
  }
  return { boat, rider, tow, game, g, step, run, time: () => t }
}
type Sim = ReturnType<typeof make>

/** towed flight on an L m line with the boat at throttle `thr` (0.75 is about 21 m/s, a bit over the glider's minimum tow speed), at about `alt` m */
function towedAt(L: number, thr: number, alt = 0): Sim {
  const s = make()
  s.game.input.leverDir = 1
  s.run(20, undefined, () => s.boat.speed > config.game.launchSpeed + 0.5)
  s.game.input.action = true
  s.step()
  s.run(3)
  s.game.input.winch = 1
  s.run(30, undefined, () => s.tow.rope.L >= L - 0.1)
  s.game.input.winch = 0
  s.game.input.leverDir = thr
  if (alt > 0) {
    s.game.input.pitch = 1
    s.run(30, undefined, () => s.g.altitude >= alt)
    s.game.input.pitch = 0
  }
  s.run(5)
  expect(s.game.state).toBe('TOWED')
  return s
}

/** what a run of the self-dive scenarios records */
function watcher(s: Sim) {
  const r = { crashed: false, maxT: 0, minAlt: 99, maxAlt: -99, diveAtContact: -1, nan: false, bad: false, seconds: 0, unfoldedUnder: 0 }
  const each = () => {
    const { g, rider, tow, game } = s
    if (g.crashed || game.state === 'CRASHED') r.crashed = true
    if (game.state !== 'TOWED') r.bad = true
    r.maxT = Math.max(r.maxT, tow.rope.peakTension)
    r.minAlt = Math.min(r.minAlt, g.altitude)
    r.maxAlt = Math.max(r.maxAlt, g.altitude)
    if (r.diveAtContact < 0 && g.altitude < 0.3) r.diveAtContact = rider.dive
    if (g.altitude < -0.5 && rider.dive < config.glider.underwater.foldedDive) r.unfoldedUnder++
    if (g.altitude < -0.5) r.seconds += DT
    if (!Number.isFinite(g.body.pos.x + g.body.vel.y + g.body.quat.w + tow.rope.pathLength)) r.nan = true
    if (DEBUG && Math.round(s.time() * 60) % 15 === 0)
      console.log(`${s.time().toFixed(1)} alt=${g.altitude.toFixed(1)} vy=${g.body.vel.y.toFixed(1)} as=${g.airspeed.toFixed(1)} dive=${rider.dive.toFixed(2)} tgt=${rider.diveTarget} tm=${g.selfTimer.toFixed(2)} bs=${s.boat.speed.toFixed(1)} T=${tow.rope.peakTension.toFixed(0)} p=${(g.pitchAngle * 57.3).toFixed(0)} ${game.state} ${g.crashReason}`)
  }
  return { r, each }
}

describe('Self-dive with S (paravane): the boat stays on the surface', () => {
  it('S held from about 6 m: folded before contact, under water for 5 s with no crash, rope under maxTension, boat stays up', () => {
    const s = towedAt(30, 0.75, 6)
    const w = watcher(s)
    s.game.input.pitch = -1
    s.run(14, w.each)
    expect(w.r.nan).toBe(false)
    expect(s.boat.deep).toBeLessThan(0.05) // the boat never went under
    expect(w.r.diveAtContact).toBeGreaterThanOrEqual(0.95)
    expect(w.r.seconds).toBeGreaterThan(5)
    expect(w.r.unfoldedUnder).toBe(0)
    expect(w.r.crashed).toBe(false)
    expect(w.r.bad).toBe(false)
    expect(w.r.maxT).toBeLessThan(config.rope.maxTension)
    expect(w.r.minAlt).toBeGreaterThan(-12) // the soft depth limit (about 10 m), no hard clamp
    expect(s.g.folded).toBe(true)
  })

  it('S held from a low skim (2 m): still no crash, enters while the fold finishes', () => {
    const s = towedAt(30, 0.75)
    const w = watcher(s)
    s.game.input.pitch = -1
    s.run(12, w.each)
    expect(w.r.crashed).toBe(false)
    expect(w.r.bad).toBe(false)
    expect(w.r.maxT).toBeLessThan(config.rope.maxTension)
    expect(s.g.folded).toBe(true)
    expect(w.r.seconds).toBeGreaterThan(5)
  })

  it('W exit: pitches up, breaches, the wings reopen once clear, flies on', () => {
    const s = towedAt(30, 0.75, 6)
    const w = watcher(s)
    s.game.input.pitch = -1
    s.run(8, w.each)
    expect(s.g.altitude).toBeLessThan(-3)
    s.game.input.pitch = 1
    s.run(10, w.each, () => s.rider.dive === 0 && s.g.altitude > 1)
    s.game.input.pitch = 0
    s.run(6, w.each)
    if (DEBUG) console.log(w.r)
    expect(w.r.crashed).toBe(false)
    expect(w.r.bad).toBe(false)
    expect(w.r.maxT).toBeLessThan(config.rope.maxTension)
    expect(s.rider.diveTarget).toBe(0)
    expect(s.rider.dive).toBe(0)
    expect(s.g.folded).toBe(false)
    expect(s.game.state).toBe('TOWED')
    expect(s.g.altitude).toBeGreaterThan(0.3)
  })

  it('hands off while self-dived: the automatic breach brings the rider out and it reopens', () => {
    const s = towedAt(30, 0.75, 6)
    const w = watcher(s)
    s.game.input.pitch = -1
    s.run(8, w.each)
    expect(s.g.altitude).toBeLessThan(-3)
    s.game.input.pitch = 0
    s.run(15, w.each, () => s.rider.dive === 0 && s.g.altitude > 1)
    s.run(5, w.each)
    expect(w.r.crashed).toBe(false)
    expect(w.r.maxT).toBeLessThan(config.rope.maxTension)
    expect(s.rider.dive).toBe(0)
    expect(s.g.folded).toBe(false)
    expect(s.game.state).toBe('TOWED')
    expect(s.g.altitude).toBeGreaterThan(0.3)
  })

  it('holding S keeps the rider under (the breach assist does not fight it) for 10 s', () => {
    const s = towedAt(30, 0.75, 6)
    s.game.input.pitch = -1
    s.run(6)
    let aboveWater = 0
    s.run(10, () => {
      if (s.g.altitude > -1) aboveWater++
    })
    expect(aboveWater).toBe(0)
    expect(s.rider.diveTarget).toBe(1)
  })

  it('a short tap of S near the water still skims and does not dive', () => {
    const s = towedAt(30, 0.75)
    const w = watcher(s)
    let maxTarget = 0
    s.game.input.pitch = -1
    s.run(0.25, () => {
      w.each()
      maxTarget = Math.max(maxTarget, s.rider.diveTarget)
    })
    s.game.input.pitch = 0
    s.run(8, () => {
      w.each()
      maxTarget = Math.max(maxTarget, s.rider.diveTarget)
    })
    expect(maxTarget).toBe(0)
    expect(s.rider.dive).toBe(0)
    expect(w.r.crashed).toBe(false)
    expect(w.r.minAlt).toBeGreaterThan(-0.6)
    expect(s.game.state).toBe('TOWED')
  })

  it('S high in the air just descends normally and does not fold early', () => {
    const s = towedAt(40, 0.75, 16)
    expect(s.g.altitude).toBeGreaterThan(11)
    const w = watcher(s)
    let maxDiveHigh = 0
    const startAlt = s.g.altitude
    s.game.input.pitch = -1
    s.run(
      4,
      () => {
        w.each()
        if (s.g.altitude > 11) maxDiveHigh = Math.max(maxDiveHigh, s.rider.diveTarget)
      },
      () => s.g.altitude < 9,
    )
    expect(s.g.altitude).toBeLessThan(startAlt - 3) // it does descend
    expect(maxDiveHigh).toBe(0) // no fold while the water is far away
    expect(w.r.crashed).toBe(false)
  })
})

describe('Self-dive at full boat speed (about 28 m/s on the surface)', () => {
  it('S held at full throttle: folded, towed under at the boat speed, the rope stays under maxTension, W brings it out and it reopens', () => {
    const s = towedAt(40, 1, 6)
    const w = watcher(s)
    s.game.input.pitch = -1
    s.run(9, w.each)
    expect(w.r.crashed).toBe(false)
    expect(w.r.maxT).toBeLessThan(config.rope.maxTension)
    expect(s.g.folded).toBe(true)
    expect(s.g.altitude).toBeLessThan(-1.5)
    expect(s.boat.speed).toBeGreaterThan(24)
    s.game.input.pitch = 1
    s.run(8, w.each, () => s.rider.dive === 0 && s.g.altitude > 1)
    s.game.input.pitch = 0
    s.run(6, w.each)
    expect(w.r.crashed).toBe(false)
    expect(w.r.maxT).toBeLessThan(config.rope.maxTension)
    expect(s.rider.dive).toBe(0)
    expect(s.game.state).toBe('TOWED')
  })
})

describe('Self-dive: entry and exit envelope', () => {
  for (const alt of [3, 5, 8, 9, 11, 16]) {
    it(`S held from ${alt} m: a folded entry is never a crash, rope under maxTension, depth about 8 m`, () => {
      const s = towedAt(40, 0.75, alt)
      const w = watcher(s)
      s.game.input.pitch = -1
      s.run(10, w.each)
      expect(w.r.crashed).toBe(false)
      expect(w.r.bad).toBe(false)
      expect(w.r.maxT).toBeLessThan(config.rope.maxTension)
      expect(w.r.minAlt).toBeLessThan(-5)
      expect(w.r.minAlt).toBeGreaterThan(-12)
    })
  }
  for (const hold of [0.4, 1, 2, 4]) {
    it(`W held ${hold} s after 8 s down, then hands off: no crash, reopens, flies on`, () => {
      const s = towedAt(30, 0.75, 6)
      s.game.input.pitch = -1
      s.run(8)
      s.game.input.pitch = 1
      const w = watcher(s)
      s.run(hold, w.each)
      s.game.input.pitch = 0
      s.run(14, w.each)
      expect(w.r.crashed).toBe(false)
      expect(w.r.maxT).toBeLessThan(config.rope.maxTension)
      expect(s.rider.dive).toBe(0)
      expect(s.game.state).toBe('TOWED')
    })
  }
})
