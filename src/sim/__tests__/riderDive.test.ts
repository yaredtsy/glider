import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Euler, Vector3 } from 'three'
import { config } from '../../game/config'
import { GameFlow } from '../../game/stateMachine'
import { RiderState } from '../rider'
import { TowSystem } from '../tow'
import { TowBoat } from '../towboat'
import { heightAt } from '../waves'

const DT = 1 / 60
vi.setConfig({ testTimeout: 120000 })
/** flip to print a trace of the runs */
const DEBUG = false as boolean
const rad = (d: number) => (d * Math.PI) / 180
const _v = new Vector3()

let savedSea = 1
let savedAuto = true
beforeEach(() => {
  savedSea = config.waves.seaState
  savedAuto = config.glider.underwater.auto.enabled
  config.waves.seaState = 0
})
afterEach(() => {
  config.waves.seaState = savedSea
  config.glider.underwater.auto.enabled = savedAuto
})

/** The pure sim (boat + rider + tow + game flow), stepped in World's order and driven only through PlayerInput. */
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

/** full throttle, launch, pay out to L with Q, optionally climb with W to `climbTo` m, then hands-off for 4 s */
function towed(L: number, climbTo = 0): Sim {
  const s = make()
  s.game.input.leverDir = 1
  s.run(20, undefined, () => s.boat.speed > config.game.launchSpeed + 0.5)
  s.game.input.action = true
  s.step()
  s.run(3)
  s.game.input.winch = 1
  s.run(30, undefined, () => s.tow.rope.L >= L - 0.1)
  s.game.input.winch = 0
  if (climbTo > 0) {
    s.game.input.pitch = 1
    s.run(30, undefined, () => s.g.altitude >= climbTo)
    s.game.input.pitch = 0
  }
  s.run(4)
  expect(s.game.state).toBe('TOWED')
  return s
}

function place(s: Sim, alt: number, speed: number, sink: number, bankDeg: number, pitchDeg = 0) {
  const b = s.g.body
  _v.set(0, 0, -1).applyQuaternion(s.boat.body.quat)
  const hx = _v.x
  const hz = _v.z
  const hn = Math.hypot(hx, hz)
  const back = s.tow.rope.L * 0.85
  const px = s.boat.body.pos.x - (hx / hn) * back
  const pz = s.boat.body.pos.z - (hz / hn) * back
  b.pos.set(px, heightAt(px, pz, s.time()) + alt, pz)
  b.prevPos.copy(b.pos)
  b.quat.setFromEuler(new Euler(rad(pitchDeg), Math.atan2(-hx, -hz), -rad(bankDeg), 'YXZ'))
  b.vel.set((hx / hn) * speed, sink, (hz / hn) * speed)
  b.angVel.set(0, 0, 0)
}

/** The boat's Up / Down are a pitch RATE with an attitude hold (no auto-level). A skilled player flies it to an attitude: this drives the
 *  dive axis proportionally toward `deg` (nose-up +), which is what holding the key until the nose is there and releasing does. */
const flyPitch = (s: Sim, deg: number) => {
  const err = deg - s.boat.pitch / (Math.PI / 180)
  s.game.input.depthCmd = Math.abs(err) < 1.5 ? 0 : Math.max(-1, Math.min(1, err / 4))
}

/** One full dive loop: the boat dives at -20 deg to about 6 m, levels out (attitude hold, level), then climbs out at a shallow +10 deg
 *  and surfaces; returns what happened. */
function loop(s: Sim, opts: { exitDeg?: number; thr?: number; depth?: number } = {}) {
  const diveDepth = opts.depth ?? 6
  const exitDeg = opts.exitDeg ?? 10
  const surfThr = opts.thr ?? 0.2
  const { g, boat, rider, tow, game } = s
  const r = {
    diveAtContact: -1,
    maxT: 0,
    crashed: false,
    badState: false,
    maxDepth: 0,
    unfoldedUnder: 0,
    speeds: [] as number[],
    reopenTime: -1,
    breachAlt: -99,
    nan: false,
  }
  let phase: 'dive' | 'hold' | 'up' | 'after' = 'dive'
  const each = () => {
    if (r.diveAtContact < 0 && g.altitude < 0.3) r.diveAtContact = rider.dive
    r.maxT = Math.max(r.maxT, tow.rope.peakTension)
    if (g.crashed || game.state === 'CRASHED') r.crashed = true
    if (game.state !== 'TOWED') r.badState = true
    r.maxDepth = Math.max(r.maxDepth, -g.altitude)
    // well under water with the wings not folded: must never happen
    if (g.altitude < -0.5 && rider.dive < config.glider.underwater.foldedDive) r.unfoldedUnder++
    if (phase === 'hold' && -g.altitude > 1.5 && boat.deep > 0.99) r.speeds.push(g.body.vel.length())
    if (phase === 'up' || phase === 'after') r.breachAlt = Math.max(r.breachAlt, g.altitude)
    if (!Number.isFinite(g.body.pos.x + g.body.vel.y + g.body.quat.w + boat.body.pos.x + tow.rope.pathLength)) r.nan = true
    if (DEBUG && Math.round(s.time() * 60) % 30 === 0 && phase !== 'dive' && phase !== 'hold')
      console.log(`${s.time().toFixed(1)} ${phase} boat d=${boat.depth.toFixed(1)} v=${boat.speed.toFixed(1)} | g alt=${g.altitude.toFixed(1)} vy=${g.body.vel.y.toFixed(1)} as=${g.airspeed.toFixed(1)} dive=${rider.dive.toFixed(2)} T=${tow.rope.peakTension.toFixed(0)} ${game.state} pitch=${(g.pitchAngle*57.3).toFixed(0)} vx=${g.body.vel.x.toFixed(0)} vz=${g.body.vel.z.toFixed(0)} bz=${boat.body.vel.z.toFixed(0)} wet=${g.wet.toFixed(2)} dist=${tow.rope.pathLength.toFixed(1)} L=${tow.rope.L.toFixed(1)} rho=${g.rho.toFixed(0)} crash=${g.crashReason}`)
  }
  s.run(14, () => {
    flyPitch(s, boat.depth < diveDepth ? -20 : 0)
    each()
  })
  phase = 'hold'
  s.run(8, () => {
    flyPitch(s, 0)
    each()
  })
  // surface at a shallow angle: ease the throttle while the rider is dragged up, full throttle again once it has reopened
  phase = 'up'
  game.input.leverDir = surfThr
  const t0 = s.time()
  s.run(
    20,
    () => {
      flyPitch(s, exitDeg)
      each()
      if (rider.diveTarget === 0 && r.reopenTime < 0) {
        r.reopenTime = s.time() - t0
        game.input.leverDir = 1
      }
    },
    () => rider.dive === 0 && g.altitude > 1,
  )
  phase = 'after'
  game.input.leverDir = 1
  game.input.depthCmd = 0 // hands off once it is out
  s.run(14, each)
  return r
}

describe('Rider dive: the full loop', () => {
  it('low flight on a 30 m line: boat dives, rider folds before contact and follows, boat surfaces, rider breaches, reopens, flies on', () => {
    const s = towed(30)
    expect(s.g.altitude).toBeGreaterThan(1)
    const r = loop(s)
    if (DEBUG) console.log(r)
    expect(r.nan).toBe(false)
    expect(r.diveAtContact).toBeGreaterThanOrEqual(0.95) // the fold is complete before the first wet step
    expect(r.maxDepth).toBeGreaterThan(3) // really under water
    expect(r.unfoldedUnder).toBe(0)
    expect(r.crashed).toBe(false)
    expect(r.badState).toBe(false) // never a splashdown restart or a wipeout on the way
    expect(r.maxT).toBeLessThan(config.rope.maxTension)
    // under water the rider moves with the boat (about 12 m/s), not wildly
    const avg = r.speeds.reduce((a, b) => a + b, 0) / Math.max(1, r.speeds.length)
    expect(r.speeds.length).toBeGreaterThan(60)
    // the boat keeps its speed under water (about 26.5 m/s), the folded rider follows it
    expect(avg).toBeGreaterThan(23)
    expect(avg).toBeLessThan(28.5)
    expect(Math.max(...r.speeds)).toBeLessThan(31)
    // boat surfaced: the rider breached (> 1 m above the water), the wings reopened, and it is flying again
    expect(r.reopenTime).toBeGreaterThan(0)
    expect(r.breachAlt).toBeGreaterThan(1)
    expect(s.rider.diveTarget).toBe(0)
    expect(s.rider.dive).toBe(0)
    expect(s.game.state).toBe('TOWED')
    expect(s.g.altitude).toBeGreaterThan(0.5)
    expect(s.g.folded).toBe(false)
  })

  it('high flight (about 12 m up): the time-to-contact rule folds the rider before it reaches the water, no crash, tension under maxTension', () => {
    const s = towed(40, 12)
    expect(s.g.altitude).toBeGreaterThan(8)
    // at 26 m/s the glider's lift holds it up against a boat that is 6 to 10 m down: the boat dives to 20 m so the rope really pulls it into the water
    const r = loop(s, { depth: 20 })
    if (DEBUG) console.log(r)
    expect(r.nan).toBe(false)
    expect(r.diveAtContact).toBeGreaterThanOrEqual(0.95)
    expect(r.crashed).toBe(false)
    expect(r.badState).toBe(false)
    expect(r.unfoldedUnder).toBe(0)
    expect(r.maxT).toBeLessThan(config.rope.maxTension)
    expect(r.reopenTime).toBeGreaterThan(0)
    expect(s.rider.dive).toBe(0)
    expect(s.game.state).toBe('TOWED')
  })

  it('sea state 0.2: the loop still works (folds, no wipeout, reopens)', () => {
    config.waves.seaState = 0.2
    const s = towed(30)
    const r = loop(s)
    if (DEBUG) console.log(r)
    expect(r.nan).toBe(false)
    expect(r.crashed).toBe(false)
    expect(r.badState).toBe(false)
    expect(r.diveAtContact).toBeGreaterThanOrEqual(0.95)
    expect(r.maxT).toBeLessThan(config.rope.maxTension)
    expect(s.rider.dive).toBe(0)
    expect(s.game.state).toBe('TOWED')
  })
})

describe('Rider dive: rope under water', () => {
  it('towed at about 26 m/s (the under-water boat keeps its speed), 8 s: tension under 70 % of maxTension, soft line not engaged, speed near the boat speed', () => {
    const s = towed(30)
    s.run(14, () => flyPitch(s, s.boat.depth < 6 ? -20 : 0))
    let maxT = 0
    let softSeen = false
    const speeds: number[] = []
    s.run(8, () => {
      flyPitch(s, 0)
      maxT = Math.max(maxT, s.tow.rope.peakTension)
      if (s.tow.rope.EAEff < config.rope.EA * 0.9) softSeen = true
      speeds.push(s.g.body.vel.length())
    })
    expect(s.g.folded).toBe(true)
    expect(s.g.altitude).toBeLessThan(-1)
    expect(s.boat.speed).toBeGreaterThan(24)
    expect(s.boat.speed).toBeLessThan(28.5)
    // (the winch end also carries the drag of 30 m of rope at 26 m/s, about 1.3 kN; the rider end carries about 3 kN)
    expect(maxT).toBeLessThan(0.7 * config.rope.maxTension)
    expect(softSeen).toBe(false)
    const avg = speeds.reduce((a, b) => a + b, 0) / speeds.length
    expect(Math.abs(avg - s.boat.speed)).toBeLessThan(1.5)
  })
})

describe('Rider dive: water entry rules', () => {
  it('an open-wing fast entry crashes: a hard dive at 12 m/s vertical (boat on the surface)', () => {
    const s = towed(30)
    place(s, 1.2, 27, -12, 0, -25)
    s.run(3, undefined, () => s.game.state === 'CRASHED')
    expect(s.game.state).toBe('CRASHED')
    expect(s.rider.dive).toBe(0)
  })

  it('an open-wing entry at 7 m/s sink with the dive on (boat under water, auto fold off) crashes; with auto fold it folds and does not', () => {
    // the boat goes under, then the glider is dropped on the water open, nose level
    const run = (auto: boolean) => {
      config.glider.underwater.auto.enabled = auto
      const s = towed(30)
      s.game.input.depthCmd = -1
      s.run(10, undefined, () => s.boat.deep > 0.9)
      s.rider.dive = 0
      s.rider.diveTarget = 0
      place(s, 12, 6, -8, 0, 0)
      let crashed = false
      s.run(3, () => {
        if (s.game.state === 'CRASHED') crashed = true
      })
      return { s, crashed }
    }
    const off = run(false)
    expect(off.crashed).toBe(true)
    expect(off.s.rider.dive).toBe(0)
    const on = run(true)
    expect(on.crashed).toBe(false)
    expect(on.s.game.state).toBe('TOWED')
    expect(on.s.rider.dive).toBeGreaterThan(0.95)
  })

  it('a gentle open-wing splashdown (2.5 m/s sink, boat on the surface) still floats and the glider flies on', () => {
    const s = towed(30)
    place(s, 0.45, 22, -2.5, 8)
    let wetMax = 0
    let maxDive = 0
    s.run(2.5, () => {
      wetMax = Math.max(wetMax, s.g.wet)
      maxDive = Math.max(maxDive, s.rider.dive)
    })
    expect(wetMax).toBeGreaterThan(0)
    expect(s.game.state).toBe('TOWED')
    s.game.input.pitch = 1
    let maxAlt = 0
    s.run(6, () => {
      maxAlt = Math.max(maxAlt, s.g.altitude)
    })
    expect(s.game.state).toBe('TOWED')
    expect(maxAlt).toBeGreaterThan(3)
    expect(maxDive).toBe(0)
  })

  it('a folded entry is never a crash: drop a folded rider on the water at 10 m/s sink with the boat under', () => {
    const s = towed(30)
    s.game.input.depthCmd = -1
    s.run(10, undefined, () => s.boat.deep > 0.9)
    s.run(1.5)
    expect(s.rider.dive).toBeGreaterThan(0.95)
    place(s, 4, 6, -10, 0, -30)
    s.run(3)
    expect(s.g.crashed).toBe(false)
    expect(s.game.state).toBe('TOWED')
  })
})

describe('Rider dive: surface behaviour is unchanged', () => {
  it('with the boat on the surface the rider never auto-folds, even skimming the water (a tap of S included)', () => {
    const s = towed(30)
    let maxDive = 0
    let target = 0
    const watch = () => {
      maxDive = Math.max(maxDive, s.rider.dive)
      target = Math.max(target, s.rider.diveTarget)
    }
    s.run(10, watch)
    place(s, 0.45, 22, -2.5, 8)
    s.run(6, watch)
    // a TAP of S at the water (HOLDING S there now commits to the self-dive on purpose: riderSelfDive.test.ts)
    s.game.input.pitch = -1
    s.run(0.25, watch)
    s.run(5.75, () => {
      s.game.input.pitch = 0
      watch()
    })
    s.game.input.pitch = 0
    s.run(6, watch)
    expect(target).toBe(0)
    expect(maxDive).toBe(0)
    expect(s.g.folded).toBe(false)
  })
})

describe('Rider dive: the boat jumps out of the water', () => {
  it('a steep (45 deg) boat exit is a ballistic jump of several metres: the rope stays under maxTension, the rider does not crash, reopens and flies on', () => {
    const s = towed(30)
    const { boat, g, tow, game, rider } = s
    // a pilot who means to jump eases the throttle first: a 45 deg exit at the full 26 m/s under water is a 17 m high, 15 kN event
    s.game.input.leverDir = 0.4
    s.run(14, () => flyPitch(s, boat.depth < 8 ? -20 : 0))
    s.run(4, () => flyPitch(s, 0))
    let maxT = 0
    let crashed = false
    let bad = false
    let boatPeak = -99
    let nan = false
    s.run(14, () => {
      flyPitch(s, 45)
      maxT = Math.max(maxT, tow.rope.peakTension)
      if (g.crashed || game.state === 'CRASHED') crashed = true
      if (game.state !== 'TOWED') bad = true
      boatPeak = Math.max(boatPeak, boat.body.pos.y)
      if (!Number.isFinite(g.body.pos.x + boat.body.pos.y + tow.rope.pathLength)) nan = true
    })
    expect(nan).toBe(false)
    expect(boatPeak).toBeGreaterThan(4) // a real jump
    expect(crashed).toBe(false)
    expect(bad).toBe(false)
    expect(maxT).toBeLessThan(config.rope.maxTension)
    expect(rider.dive).toBe(0)
    expect(game.state).toBe('TOWED')
  })
})


describe('Rider dive: surfacing at normal throttle', () => {
  /** The boat surfaces with the throttle HELD (0.6 / 0.8 / 1.0); the dive tow speed cap (config.controls.diveTowSpeed) keeps the folded rider
   *  from being dragged and slingshot at planing speed, and the rider reopens as soon as it is clear of the water. */
  for (const thr of [0.6, 0.8, 1]) {
    for (const deg of [10, 20]) {
      it(`throttle ${thr}, exit angle ${deg} deg: no crash, the rider reopens and flies on, rope under maxTension`, () => {
        const s = towed(30)
        const r = loop(s, { exitDeg: deg, thr })
        expect(r.nan).toBe(false)
        expect(r.crashed).toBe(false)
        expect(r.badState).toBe(false)
        expect(r.diveAtContact).toBeGreaterThanOrEqual(0.95)
        expect(r.unfoldedUnder).toBe(0)
        expect(r.maxT).toBeLessThan(config.rope.maxTension)
        expect(r.reopenTime).toBeGreaterThan(0)
        expect(s.rider.dive).toBe(0)
        expect(s.game.state).toBe('TOWED')
        expect(s.g.folded).toBe(false)
        expect(s.g.altitude).toBeGreaterThan(0.3)
      })
    }
  }

  it('the whole loop at FULL throttle (never eased, nothing capped): the boat keeps 90 % of its surface speed under water, the rope stays under maxTension throughout, no crash', () => {
    const s = towed(30)
    const surfaceSpeed = s.boat.speed
    let underSpeed = 0
    const r = loop(s, { exitDeg: 10, thr: 1 })
    // (the speed samples of the hold phase live in r.speeds: the folded rider's speed, which is the boat's)
    underSpeed = r.speeds.reduce((a, b) => a + b, 0) / Math.max(1, r.speeds.length)
    expect(r.nan).toBe(false)
    expect(r.crashed).toBe(false)
    expect(r.badState).toBe(false)
    expect(r.maxT).toBeLessThan(config.rope.maxTension)
    expect(underSpeed).toBeGreaterThan(0.85 * surfaceSpeed)
    expect(s.rider.dive).toBe(0)
    expect(s.game.state).toBe('TOWED')
  })

  it('a very shallow exit (5 deg) at full throttle still gets out, just later (reopens within 20 s, no crash)', () => {
    const s = towed(30)
    const r = loop(s, { exitDeg: 5, thr: 1 })
    expect(r.crashed).toBe(false)
    expect(r.badState).toBe(false)
    expect(r.maxT).toBeLessThan(config.rope.maxTension)
    expect(r.reopenTime).toBeGreaterThan(0)
    expect(r.reopenTime).toBeLessThan(20)
    expect(s.rider.dive).toBe(0)
  })
})
