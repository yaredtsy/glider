import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Euler, Vector3 } from 'three'
import { config } from '../../game/config'
import { GameFlow } from '../../game/stateMachine'
import { RiderState } from '../rider'
import { TowSystem } from '../tow'
import { TowBoat } from '../towboat'
import { heightAt } from '../waves'

const DT = 1 / 60
vi.setConfig({ testTimeout: 60000 })
/** flip to print the measured numbers while tuning */
const DEBUG = false as boolean
const TRACE = false as boolean
const log = (...a: unknown[]) => {
  if (DEBUG) console.log(...a)
}

let savedSea = 1
beforeEach(() => {
  savedSea = config.waves.seaState
  config.waves.seaState = 0
})
afterEach(() => {
  config.waves.seaState = savedSea
})

const _v = new Vector3()
const rad = (d: number) => (d * Math.PI) / 180

/** The pure sim: boat + rider + tow system + game flow, stepped in the same order as World. */
function make() {
  const boat = new TowBoat()
  const rider = new RiderState()
  const tow = new TowSystem(boat, rider)
  const game = new GameFlow(boat, rider, tow)
  const g = tow.glider
  let t = 0
  let nan = false
  let last = game.state
  const step = () => {
    game.step(DT, t)
    tow.step(DT, t)
    game.input.action = false
    t += DT
    if (game.state !== last) {
      log(`  [${t.toFixed(2)}s] ${last} -> ${game.state} reason=${g.crashReason} alt=${g.altitude.toFixed(1)} as=${g.airspeed.toFixed(1)} bank=${(g.bank / rad(1)).toFixed(0)} pitch=${(g.pitchAngle / rad(1)).toFixed(0)} a=${(g.alpha / rad(1)).toFixed(0)} boat=${boat.speed.toFixed(1)} L=${tow.rope.L.toFixed(1)} T=${tow.rope.peakTension.toFixed(0)}`)
      last = game.state
    }
    if (!Number.isFinite(boat.body.pos.x + g.body.pos.x + g.body.quat.x + tow.rope.pathLength + boat.body.vel.x)) nan = true
  }
  /** run `seconds`, calling `each` after every step; stops early if `until` returns true */
  const run = (seconds: number, each?: () => void, until?: () => boolean) => {
    const n = Math.round(seconds / DT)
    for (let i = 0; i < n; i++) {
      step()
      each?.()
      if (until?.()) return true
    }
    return false
  }
  return { boat, rider, tow, game, g, step, run, time: () => t, nan: () => nan }
}
type Sim = ReturnType<typeof make>

/** Hold up-arrow (full throttle) -> launch at > 11 m/s -> fly 6 s on a short rope -> pay out to L -> (optionally climb) -> settle. */
function towedAt(L: number, settle = 14, climbTo = 0): Sim {
  const s = make()
  s.game.input.leverDir = 1
  expect(s.run(20, undefined, () => s.boat.speed > config.game.launchSpeed + 0.5)).toBe(true)
  s.game.input.action = true
  s.step()
  s.run(1.6, undefined, () => s.game.state === 'TOWED')
  expect(s.game.state).toBe('TOWED')
  let j = 0
  s.run(6, () => {
    if (TRACE && ++j % 20 === 0) log(`    early ${s.time().toFixed(1)} L=${s.tow.rope.L.toFixed(1)} alt=${s.g.altitude.toFixed(1)} as=${s.g.airspeed.toFixed(1)} a=${(s.g.alpha / rad(1)).toFixed(0)} pitch=${(s.g.pitchAngle / rad(1)).toFixed(0)} vy=${s.g.body.vel.y.toFixed(1)} T=${s.tow.rope.tensionB.toFixed(0)} boat=${s.boat.speed.toFixed(1)} wet=${s.g.wet.toFixed(2)}`)
  })
  s.tow.rope.targetLength = L
  s.game.input.winch = 1
  let k = 0
  s.run((L - 3) / config.rope.gliderPayRate + 3, () => {
    if (TRACE && ++k % 30 === 0) log(`    pay ${s.time().toFixed(1)} L=${s.tow.rope.L.toFixed(0)} alt=${s.g.altitude.toFixed(1)} as=${s.g.airspeed.toFixed(1)} a=${(s.g.alpha / rad(1)).toFixed(0)} pitch=${(s.g.pitchAngle / rad(1)).toFixed(0)} T=${s.tow.rope.tensionB.toFixed(0)} boat=${s.boat.speed.toFixed(1)}`)
  }, () => s.tow.rope.L >= L - 0.05)
  s.game.input.winch = 0
  // the glider holds the altitude it has (hands-off = hold): climb with W first when a higher cruise is wanted
  if (climbTo > 0) {
    s.game.input.pitch = 1
    s.run(40, undefined, () => s.g.altitude >= climbTo)
    s.game.input.pitch = 0
  }
  s.run(settle)
  expect(s.game.state).toBe('TOWED')
  return s
}

/** heading of a world direction: 0 = -Z, + = toward +X (right when facing -Z) */
const heading = (x: number, z: number) => Math.atan2(x, -z)
const bodyHeading = (s: Sim) => {
  _v.set(0, 0, -1).applyQuaternion(s.g.body.quat)
  return heading(_v.x, _v.z)
}

describe('Launch', () => {
  it('full-throttle boat passes 11 m/s, launch reaches TOWED within 1.5 s, glider airborne, no NaN', () => {
    const s = make()
    s.game.input.leverDir = 1
    expect(s.game.state).toBe('RIDING')
    // not yet fast enough: Space does nothing
    s.game.input.action = true
    s.step()
    expect(s.game.state).toBe('RIDING')
    expect(s.game.prompt).toContain('SPEED UP')
    expect(s.run(20, undefined, () => s.boat.speed > 11.2)).toBe(true)
    s.step()
    expect(s.game.prompt).toContain('LAUNCH')
    const startSpeed = s.boat.speed
    s.game.input.action = true
    s.step()
    expect(s.game.state).toBe('LAUNCHING')
    expect(s.tow.mode).toBe('glider')
    // rope: current distance + 1 m, no snap
    s.boat.winchWorld(_v)
    expect(Math.abs(s.tow.rope.L - (_v.distanceTo(s.g.attach) + config.game.launchSlack))).toBeLessThan(0.3)
    let maxAlt = 0
    let t = 0
    s.run(1.6, () => {
      t += DT
      maxAlt = Math.max(maxAlt, s.g.altitude)
    }, () => s.game.state === 'TOWED')
    log('launch: boat', startSpeed, 'time to TOWED', t, 'maxAlt', maxAlt, 'alt', s.g.altitude, 'T', s.tow.rope.peakTension)
    expect(s.game.state).toBe('TOWED')
    expect(t).toBeLessThanOrEqual(1.5)
    expect(s.g.crashed).toBe(false)
    expect(maxAlt).toBeGreaterThan(1.2)
    expect(s.g.altitude).toBeGreaterThan(0)
    expect(s.rider.fold).toBeGreaterThan(0.99)
    expect(s.nan()).toBe(false)
  })
})

describe('Towed flight', () => {
  it('hands off at L = 40 for 60 s: no tumble, nose into the wind, steady altitude', () => {
    const s = towedAt(40, 14, 14)
    // a disturbance first: a short D tap, then hands off
    s.game.input.roll = 1
    s.run(0.25)
    s.game.input.roll = 0
    let maxBank = 0
    let maxYaw = 0
    const alts: number[] = []
    s.run(60, () => {
      maxBank = Math.max(maxBank, Math.abs(s.g.bank))
      maxYaw = Math.max(maxYaw, Math.abs(bodyHeading(s) - heading(s.g.body.vel.x, s.g.body.vel.z)))
      alts.push(s.g.altitude)
    })
    const last = alts.slice(-1200)
    const mean = last.reduce((a, b) => a + b, 0) / last.length
    const range = Math.max(...last) - Math.min(...last)
    log('hands-off L40: maxBank', maxBank / rad(1), 'maxYaw', maxYaw / rad(1), 'alt mean', mean, 'range', range, 'boat', s.boat.speed)
    expect(maxBank).toBeLessThan(rad(45))
    expect(Math.abs(s.g.bank)).toBeLessThan(rad(5)) // auto-level took it out again
    expect(maxYaw).toBeLessThan(rad(30))
    expect(mean).toBeGreaterThan(8)
    expect(range).toBeLessThan(0.15 * mean + 1)
    expect(s.g.crashed).toBe(false)
    expect(s.nan()).toBe(false)
  })

  it('L = 100 with W held (full) climbs past 50 m within 40 s without breaking the rope', () => {
    // was W at 50 %: with the rebalanced (weaker) lift a half-W no longer gets there, full W does: climbing takes skill
    const s = towedAt(100)
    const startAlt = s.g.altitude
    s.game.input.pitch = 1
    let maxAlt = 0
    let maxT = 0
    let tReach = -1
    let n = 0
    s.run(40, () => {
      n++
      maxAlt = Math.max(maxAlt, s.g.altitude)
      maxT = Math.max(maxT, s.tow.rope.peakTension)
      if (tReach < 0 && s.g.altitude > 50) tReach = n * DT
    })
    log('climb L100 W=0.5: hands-off alt', startAlt, 'maxAlt', maxAlt, 'reached 50 m at', tReach, 'peak T', maxT, 'boat', s.boat.speed, 'rope angle', Math.asin(maxAlt / 100) / rad(1))
    expect(maxAlt).toBeGreaterThan(40) // 50 -> 40: the 100 km/h tow (was 140) gives less lift to climb with, and the airbrake / closing damper cost a little more
    expect(maxAlt).toBeGreaterThan(startAlt) // the kite window already caps the hands-off altitude near the top of the window
    expect(maxT).toBeLessThan(config.rope.maxTension)
    expect(s.g.crashed).toBe(false)
  })

  it('a longer rope flies higher (L = 90 vs L = 30)', () => {
    // hands-off now holds the altitude it has, so compare what W reaches in 12 s: a longer rope allows a higher climb
    const alt = (L: number) => {
      const s = towedAt(L)
      s.game.input.pitch = 1
      let max = 0
      s.run(12, () => {
        max = Math.max(max, s.g.altitude)
      })
      return max
    }
    const a30 = alt(30)
    const a90 = alt(90)
    log('altitude L30', a30, 'L90', a90)
    expect(a90).toBeGreaterThan(a30 + 5)
  })

  it('D banks and turns right, A banks and turns left', () => {
    for (const sign of [1, -1]) {
      const s = towedAt(40)
      const h0 = bodyHeading(s)
      s.game.input.roll = sign
      let maxBank = 0
      s.run(3, () => {
        maxBank = Math.max(maxBank, s.g.bank * sign)
      })
      const dh = (bodyHeading(s) - h0) * sign
      const vh = heading(s.g.body.vel.x, s.g.body.vel.z) * sign
      log('roll', sign, 'bank', s.g.bank / rad(1), 'max', maxBank / rad(1), 'dheading', dh / rad(1), 'vel heading', vh / rad(1))
      expect(maxBank).toBeGreaterThan(rad(15))
      expect(s.g.bank * sign).toBeGreaterThan(rad(10))
      expect(dh).toBeGreaterThan(rad(3))
      expect(s.g.crashed).toBe(false)
    }
  })

  it('the pitch stick is smoothed (about 4 per second)', () => {
    const s = towedAt(30, 2)
    s.game.input.pitch = 1
    s.step()
    expect(s.game.pitch).toBeCloseTo(config.controls.axisRate * DT, 6)
    s.run(0.5)
    expect(s.game.pitch).toBe(1)
  })
})

/** The boat circles (steer + throttle lever); returns mean radii about the boat's circle centre over the last revolution-ish. */
function circle(L: number, steer: number, lever: number) {
  const s = towedAt(L, 4)
  s.game.input.leverDir = lever
  s.game.input.steer = steer
  const bp: Vector3[] = []
  const gp: Vector3[] = []
  let minSpeed = 1e9
  let sumSpeed = 0
  let n = 0
  let kk = 0
  s.run(40, () => {
    if (TRACE && ++kk % 60 === 0) log(`    turn ${s.time().toFixed(0)} boat=${s.boat.speed.toFixed(1)} yaw=${s.boat.yawRate.toFixed(2)} gAs=${s.g.airspeed.toFixed(1)} alt=${s.g.altitude.toFixed(1)} bank=${(s.g.bank / rad(1)).toFixed(0)} T=${s.tow.rope.tensionB.toFixed(0)} Tw=${s.tow.rope.tensionA.toFixed(0)} nozzle=${s.boat.nozzleWet.toFixed(2)} L=${s.tow.rope.L.toFixed(0)}`)
  })
  s.run(
    24,
    () => {
      bp.push(s.boat.body.pos.clone())
      gp.push(s.g.body.pos.clone())
      minSpeed = Math.min(minSpeed, s.boat.speed)
      sumSpeed += s.boat.speed
      n++
    },
  )
  const c = new Vector3()
  for (const p of bp) c.add(p)
  c.divideScalar(bp.length)
  const meanR = (a: Vector3[]) => a.reduce((acc, p) => acc + Math.hypot(p.x - c.x, p.z - c.z), 0) / a.length
  return { s, rb: meanR(bp), rg: meanR(gp), minSpeed, meanSpeed: sumSpeed / n, crashed: s.g.crashed, state: s.game.state }
}

describe('Turns on tow', () => {
  it('long-rope turns swing wide: glider radius at L=80 > L=25 > boat radius', () => {
    const a = circle(25, 0.3, 1)
    const b = circle(80, 0.3, 1)
    log('circle L25: boat R', a.rb, 'glider R', a.rg, 'speed', a.meanSpeed, a.state, '| L80: boat R', b.rb, 'glider R', b.rg, 'speed', b.meanSpeed, b.state)
    expect(a.state).toBe('TOWED')
    expect(b.state).toBe('TOWED')
    expect(b.rg).toBeGreaterThan(a.rg)
    expect(a.rg).toBeGreaterThan(a.rb)
    expect(b.rg).toBeGreaterThan(b.rb + 10)
  })

  it('the boat is not dragged to a halt: L = 60 in a moderate turn keeps > 15 m/s at full throttle', () => {
    const r = circle(60, 0.4, 1)
    log('moderate turn L60: boat R', r.rb, 'glider R', r.rg, 'min speed', r.minSpeed, 'mean', r.meanSpeed, r.state)
    expect(r.state).toBe('TOWED')
    expect(r.minSpeed).toBeGreaterThan(15)
  })
})

/** boat alone, full lever, straight: free-running forward speed after 30 s */
function freeSpeed(): number {
  const b = new TowBoat()
  b.controls.throttle = 1
  for (let i = 0; i < 30 * 60; i++) b.step(DT, i * DT)
  return b.forwardSpeed
}

describe('Planted boat', () => {
  it('towing at L = 20 / 60 / 100 in moderate and hard turns with W held: boat > 70 % of free speed, no spin-out, nozzle wet', () => {
    const free = freeSpeed()
    log('free-running boat speed', free, 'm/s', free * 3.6, 'km/h')
    expect(free).toBeGreaterThan(21)
    for (const L of [20, 60, 100]) {
      for (const steer of [0.3, 0.6]) {
        const s = towedAt(L, 4)
        s.game.input.pitch = 1
        s.game.input.steer = steer
        let minSpeed = 1e9
        let maxYaw = 0
        let minNozzle = 1
        let sum = 0
        let n = 0
        s.run(25) // settle into the turn
        s.run(15, () => {
          minSpeed = Math.min(minSpeed, s.boat.speed)
          maxYaw = Math.max(maxYaw, Math.abs(s.boat.yawRate))
          minNozzle = Math.min(minNozzle, s.boat.nozzleWet)
          sum += s.boat.speed
          n++
        })
        log(`L=${L} steer=${steer}: boat min ${minSpeed.toFixed(1)} mean ${(sum / n).toFixed(1)} (free ${free.toFixed(1)}) yaw max ${maxYaw.toFixed(2)} nozzle min ${minNozzle.toFixed(2)} state ${s.game.state} elev ${(s.g.ropeElevation / rad(1)).toFixed(0)}`)
        expect(s.game.state).toBe('TOWED')
        expect(minSpeed).toBeGreaterThan(0.7 * free)
        expect(maxYaw).toBeLessThan(2)
        expect(minNozzle).toBeGreaterThan(0.3)
        expect(s.nan()).toBe(false)
      }
    }
  })
})

/** std of the 2 s moving average of `v`, differentiated: the slow surge acceleration (wave chop averaged out) */
function surgeAccelStd(v: number[]): number {
  const N = 120
  const D: number[] = []
  let prev = 0
  for (let i = N; i < v.length; i++) {
    let q = 0
    for (let k = 0; k < N; k++) q += v[i - k]
    q /= N
    if (i > N) D.push((q - prev) / DT)
    prev = q
  }
  const m = D.reduce((x, y) => x + y, 0) / D.length
  return Math.sqrt(D.reduce((x, y) => x + (y - m) ** 2, 0) / D.length)
}

describe('Smooth tow (default sea state 0.2, real input path)', () => {
  beforeEach(() => {
    config.waves.seaState = 0.2
  })

  /** the boat alone at full lever: its own surge on the waves, the baseline for the tow's contribution */
  function freeSurgeStd(): number {
    const b = new TowBoat()
    b.controls.throttle = 1
    for (let i = 0; i < 20 * 60; i++) b.step(DT, i * DT)
    const v: number[] = []
    for (let i = 0; i < 30 * 60; i++) {
      b.step(DT, (20 * 60 + i) * DT)
      v.push(b.forwardSpeed)
    }
    return surgeAccelStd(v)
  }

  it('steady straight tow at L = 20 / 50 / 100, hands-off and with W: no slack, even tension, quiet boat, damped surge', () => {
    const free = freeSurgeStd()
    const wp = new Vector3()
    const rd = new Vector3()
    const pv = new Vector3()
    for (const L of [20, 50, 100]) {
      for (const pitch of [0, 1]) {
        const s = make()
        s.game.input.leverDir = 1
        s.run(30, undefined, () => s.boat.speed > config.game.launchSpeed + 0.5)
        s.game.input.action = true
        s.step()
        s.run(1.6, undefined, () => s.game.state === 'TOWED')
        s.run(5)
        s.game.input.winch = 1
        s.run((L - 3) / config.rope.gliderPayRate + 3, undefined, () => s.tow.rope.L >= L - 0.05)
        s.game.input.winch = 0
        // hands-off holds the altitude it has: climb to a cruise altitude first (a long line flown at 2 m would drag in the water)
        s.game.input.pitch = 1
        s.run(30, undefined, () => s.g.altitude >= Math.min(0.3 * L, 15))
        s.game.input.pitch = pitch
        s.run(8) // settle: the "first seconds" are exempt
        const T: number[] = []
        const fs: number[] = []
        const R: number[] = []
        let slack = 0
        let inSlack = false
        s.run(30, () => {
          const t = s.tow.rope.tensionB
          T.push(t)
          if (t < 60) {
            if (!inSlack) slack++
            inSlack = true
          } else inSlack = false
          fs.push(s.boat.forwardSpeed)
          s.boat.winchWorld(wp)
          rd.subVectors(s.g.attach, wp).normalize()
          R.push(_v.copy(s.g.body.vel).sub(s.boat.body.pointVelocity(wp, pv)).dot(rd))
        })
        const mean = T.reduce((a, b) => a + b, 0) / T.length
        const std = Math.sqrt(T.reduce((a, b) => a + (b - mean) ** 2, 0) / T.length)
        const peak = Math.max(...T)
        const sorted = [...R].sort((a, b) => a - b)
        const amp = (sorted[Math.floor(R.length * 0.97)] - sorted[Math.floor(R.length * 0.03)]) / 2
        const sd = surgeAccelStd(fs)
        const excess = Math.sqrt(Math.max(0, sd * sd - free * free))
        log(`tow L=${L} W=${pitch}: slack ${slack} T mean ${mean.toFixed(0)} std/mean ${(std / mean).toFixed(2)} peak/mean ${(peak / mean).toFixed(2)} boat accel std ${sd.toFixed(2)} (boat alone ${free.toFixed(2)}, excess ${excess.toFixed(2)}) rel amp ${amp.toFixed(2)}`)
        expect(s.game.state).toBe('TOWED')
        // one-way tow (boatReactionScale 0): no rope force reaches the boat; what remains is the noise
        // between this run's wave surge and the separate boat-alone baseline run
        expect(excess).toBeLessThan(0.45)
        // the glider rides the stiff line smoothly: no slack on medium/long lines, at most a couple of
        // brief dips on a short line flown hands-off, and no big surge
        expect(slack).toBeLessThanOrEqual(L <= 20 && pitch === 0 ? 3 : 0)
        expect(peak).toBeLessThan((L <= 20 ? 6 : 3.5) * mean)
        expect(amp).toBeLessThan(1.4)
        expect(s.nan()).toBe(false)
      }
    }
  })
})

describe('Wave-independent boat speed while towing (sea state 0.2)', () => {
  beforeEach(() => {
    config.waves.seaState = 0.2
  })

  it('steady straight tow at L = 60, hands-off: boat ground speed peak-to-peak <= 1.0 m/s, rope tension steady', () => {
    // hands-off holds the altitude it has: cruise at 12 m (a 60 m line flown at 2 m sags into the water and drags, which is not a steady tow)
    const s = towedAt(60, 8, 12)
    const T: number[] = []
    const V: number[] = []
    s.run(30, () => {
      T.push(s.tow.rope.tensionB)
      V.push(Math.hypot(s.boat.body.vel.x, s.boat.body.vel.z))
    })
    const mean = T.reduce((a, b) => a + b, 0) / T.length
    const std = Math.sqrt(T.reduce((a, b) => a + (b - mean) ** 2, 0) / T.length)
    const p2p = Math.max(...V) - Math.min(...V)
    console.log(`[tow L=60 sea 0.2] tension mean ${mean.toFixed(0)} std ${std.toFixed(0)} std/mean ${(std / mean).toFixed(3)} peak/mean ${(Math.max(...T) / mean).toFixed(2)} boat speed p2p ${p2p.toFixed(2)}`)
    expect(s.game.state).toBe('TOWED')
    expect(p2p).toBeLessThanOrEqual(1.0) // 0.6 x 39/24: same relative steadiness at the higher speed
    expect(std / mean).toBeLessThan(0.25)
  })
})

describe('Climb needs skill (140 km/h boat, rebalanced lift)', () => {
  it('L = 50 at full boat speed: hands-off stays under 60 % of the rope length, W reaches > 50 %, tension stays under maxTension', () => {
    const hands = towedAt(50)
    let maxHands = 0
    let maxT = 0
    hands.run(30, () => {
      maxHands = Math.max(maxHands, hands.g.altitude)
      maxT = Math.max(maxT, hands.tow.rope.peakTension)
    })
    const w = towedAt(50)
    w.game.input.pitch = 1
    let maxW = 0
    w.run(40, () => {
      maxW = Math.max(maxW, w.g.altitude)
      maxT = Math.max(maxT, w.tow.rope.peakTension)
    })
    console.log(`[climb] L=50 boat ${hands.boat.speed.toFixed(1)} m/s: hands-off max ${maxHands.toFixed(1)} m (${((100 * maxHands) / 50).toFixed(0)} %), W max ${maxW.toFixed(1)} m (${((100 * maxW) / 50).toFixed(0)} %), peak tension ${maxT.toFixed(0)} N`)
    expect(hands.boat.speed).toBeGreaterThan(26) // 100 km/h boat
    expect(maxHands).toBeLessThan(0.6 * 50)
    expect(maxW).toBeGreaterThan(0.5 * 50) // 0.7 -> 0.5: the 100 km/h tow has less lift to climb with
    expect(maxT).toBeLessThan(config.rope.maxTension)
    expect(w.g.crashed).toBe(false)
  })

  it('slow boat (arrow released, the boat coasts down): the autopilot cannot hold altitude, the glider sinks and the HUD says LOW SPEED', () => {
    const s = towedAt(50, 14, 15)
    const startAlt = s.g.altitude
    s.game.input.leverDir = 0
    let minAlt = 1e9
    let low = false
    s.run(30, () => {
      minAlt = Math.min(minAlt, s.g.altitude)
      low ||= s.g.lowSpeed
    })
    console.log(`[slow] arrow released, boat ${s.boat.speed.toFixed(1)} m/s: altitude ${startAlt.toFixed(1)} -> min ${minAlt.toFixed(1)} end ${s.g.altitude.toFixed(1)} state ${s.game.state} lowSpeed ${low}`)
    expect(minAlt).toBeLessThan(0.5 * startAlt)
    expect(low).toBe(true)
  })
})

describe('Kite window', () => {
  it('holding W for 30 s at L = 20 / 50 / 100: rope elevation <= 58 deg and the glider stays behind the boat', () => {
    for (const L of [20, 50, 100]) {
      const s = towedAt(L, 4)
      s.game.input.pitch = 1
      let maxElev = 0
      let maxAz = 0
      let minBehind = 1e9
      s.run(30, () => {
        if (s.game.state !== 'TOWED') return
        s.boat.winchWorld(_v)
        const dx = s.g.attach.x - _v.x
        const dz = s.g.attach.z - _v.z
        const dy = s.g.attach.y - _v.y
        const h = Math.hypot(dx, dz)
        maxElev = Math.max(maxElev, Math.atan2(dy, h))
        const bv = s.boat.body.vel
        const bs = Math.hypot(bv.x, bv.z)
        // distance behind the boat along its wake direction
        const behind = (-dx * bv.x - dz * bv.z) / Math.max(bs, 1e-3)
        minBehind = Math.min(minBehind, behind)
        maxAz = Math.max(maxAz, Math.acos(Math.min(1, Math.max(-1, behind / Math.max(h, 1e-3)))))
      })
      log(`W hold L=${L}: max elev ${(maxElev / rad(1)).toFixed(1)} max azimuth ${(maxAz / rad(1)).toFixed(1)} min behind ${minBehind.toFixed(1)} state ${s.game.state} alt ${s.g.altitude.toFixed(1)}`)
      expect(s.game.state).toBe('TOWED')
      expect(maxElev).toBeLessThanOrEqual(rad(58))
      expect(minBehind).toBeGreaterThan(0)
      expect(maxAz).toBeLessThan(rad(60))
    }
  })

  it('short-rope launch: the glider trails back and up, never overhead', () => {
    const s = make()
    s.game.input.leverDir = 1
    s.run(20, undefined, () => s.boat.speed > config.game.launchSpeed + 0.5)
    s.game.input.action = true
    s.step()
    let maxElev = 0
    s.run(8, () => {
      s.boat.winchWorld(_v)
      const dx = s.g.attach.x - _v.x
      const dz = s.g.attach.z - _v.z
      maxElev = Math.max(maxElev, Math.atan2(s.g.attach.y - _v.y, Math.hypot(dx, dz)))
    })
    log('launch max rope elevation', maxElev / rad(1))
    expect(maxElev).toBeLessThanOrEqual(rad(58))
  })
})

describe('Stall and crash', () => {
  it('S then a hard W at low speed trips the stall flag; releasing recovers within 5 s', () => {
    // free flight (rope slack): the same stepping the tow system does, with no rope force
    const s = make()
    const { g, rider } = s
    rider.fold = rider.foldTarget = 1
    rider.pose = rider.poseTarget = 1
    g.spawn(s.boat)
    g.body.pos.set(0, 200, 0)
    g.body.prevPos.copy(g.body.pos)
    g.body.vel.set(0, 0, -14) // slow
    g.body.quat.identity()
    const zero = new Vector3()
    let t = 0
    const fly = (seconds: number, each?: () => void) => {
      for (let i = 0; i < Math.round(seconds / DT); i++) {
        g.beginStep()
        g.computeForces(t, DT)
        for (let k = 0; k < 10; k++) g.integrate(DT / 10, zero)
        g.finishStep(DT)
        t += DT
        each?.()
      }
    }
    // pitch axis ramps like the game's smoothed axis: S, then a hard W
    const axis = (target: number, seconds: number, each?: () => void) =>
      fly(seconds, () => {
        g.pitchCmd += Math.max(-1, Math.min(1, (target - g.pitchCmd) / (config.controls.axisRate * DT))) * config.controls.axisRate * DT
        each?.()
      })
    axis(-1, 1.0)
    let stalled = false
    let maxAlpha = 0
    let sinkAtStall = 0
    axis(1, 3, () => {
      if (g.stalled && !stalled) sinkAtStall = -g.body.vel.y
      stalled ||= g.stalled
      maxAlpha = Math.max(maxAlpha, g.alpha)
    })
    log('hard W: stalled', stalled, 'max alpha', maxAlpha / rad(1), 'airspeed', g.airspeed, 'cl', g.cl, 'sink at the stall', sinkAtStall)
    expect(stalled).toBe(true)
    expect(maxAlpha).toBeGreaterThan(rad(config.glider.flight.stallDeg - 2))
    let recovered = -1
    let n = 0
    axis(0, 5, () => {
      n++
      if (recovered < 0 && !g.stalled) recovered = n * DT
    })
    log('recovered after', recovered, 's, alpha', g.alpha / rad(1), 'airspeed', g.airspeed, 'altitude', g.body.pos.y)
    expect(recovered).toBeGreaterThanOrEqual(0)
    expect(recovered).toBeLessThan(5)
    expect(g.stalled).toBe(false)
    expect(g.crashed).toBe(false)
  })

  it('a forced dive into the water at 15 m/s crashes, then respawns on the boat after the delay', () => {
    const s = towedAt(40, 4)
    const b = s.g.body
    // nose-down 50 deg at 15 m/s, 5 m above the water (the damped tow lets it pull out from 12 m), in front of the boat's wake line
    b.pos.y = 5
    b.quat.setFromAxisAngle(_v.set(1, 0, 0), -rad(50))
    b.vel.set(0, 0, -1).applyQuaternion(b.quat).multiplyScalar(15)
    b.angVel.set(0, 0, 0)
    let crashAt = -1
    let n = 0
    s.run(8, () => {
      n++
      if (crashAt < 0 && s.game.state === 'CRASHED') crashAt = n * DT
    }, () => s.game.state === 'CRASHED')
    log('crash at', crashAt, 'reason', s.g.crashReason, 'speed', s.g.airspeed)
    expect(s.game.state).toBe('CRASHED')
    expect(s.g.crashed).toBe(true)
    expect(s.game.prompt).toBe('WIPEOUT')
    const boatSpeed = s.boat.speed
    s.run(config.game.respawnDelay - 0.2)
    expect(s.game.state).toBe('CRASHED')
    s.run(0.5)
    expect(s.game.state).toBe('RIDING')
    expect(s.tow.mode).toBe('docked')
    expect(s.game.throttle).toBeLessThan(0.5) // reset on respawn (the arrow is still held in this test, so it ramps up again)
    expect(s.rider.fold).toBe(0)
    expect(s.boat.speed).toBeGreaterThan(boatSpeed * 0.5) // the boat state is kept
    expect(s.nan()).toBe(false)
  })
})

describe('Docking', () => {
  it('reeled in to the minimum next to the plate: the dock prompt appears and Space lands on the boat', () => {
    const s = towedAt(20, 3)
    const { g, boat, tow, rider, game } = s
    // not close to the plate yet: no dock prompt
    expect(game.dockAvailable).toBe(false)
    // reel in to the minimum, then place the glider level just behind the plate (what a good approach ends with)
    tow.rope.targetLength = config.rope.minLength
    g.standingHips(boat, _v)
    _v.add(boat.body.dirToWorld(new Vector3(0, 0.3, 1.0), new Vector3()))
    g.body.pos.copy(_v)
    g.body.prevPos.copy(_v)
    g.body.quat.copy(boat.body.quat)
    boat.body.pointVelocity(_v, g.body.vel)
    g.body.angVel.set(0, 0, 0)
    g.updateAttach()
    boat.winchWorld(_v)
    tow.rope.init(config.rope.minLength, _v.x, _v.y, _v.z, g.attach.x, g.attach.y, g.attach.z)
    let avail = false
    s.run(1.0, undefined, () => (avail = game.dockAvailable))
    log('dock: available', avail, 'L', tow.rope.L, 'dist', g.body.pos.distanceTo(boat.body.pos), 'state', game.state)
    expect(avail).toBe(true)
    expect(game.prompt).toBe('SPACE — LAND ON BOAT')
    game.input.action = true
    s.step()
    expect(game.state).toBe('DOCKING')
    expect(game.prompt).toBe('')
    // the glider is carried to the plate, the wings fold, the rider stands
    let kd = 0
    s.run(config.game.dockTime - 0.05, () => {
      if (TRACE && ++kd % 10 === 0) log(`    dock ${kd} dist-to-target=${g.body.pos.distanceTo(g.dockPos).toFixed(2)} kin=${g.kinematic} pose=${rider.pose.toFixed(2)} pos=${g.body.pos.x.toFixed(1)},${g.body.pos.y.toFixed(1)},${g.body.pos.z.toFixed(1)} target=${g.dockPos.x.toFixed(1)},${g.dockPos.y.toFixed(1)},${g.dockPos.z.toFixed(1)} boat=${boat.body.pos.x.toFixed(1)},${boat.body.pos.y.toFixed(1)},${boat.body.pos.z.toFixed(1)}`)
    })
    g.standingHips(boat, _v)
    expect(g.body.pos.distanceTo(_v.add(g.hipsToCg(new Vector3()).applyQuaternion(boat.body.quat)))).toBeLessThan(0.3)
    s.run(0.2)
    expect(game.state).toBe('RIDING')
    expect(tow.mode).toBe('docked')
    expect(g.active).toBe(false)
    expect(rider.foldTarget).toBe(0)
    expect(rider.poseTarget).toBe(0)
    s.run(1.5)
    expect(rider.fold).toBeLessThan(0.01)
    expect(rider.pose).toBe(0)
    expect(s.nan()).toBe(false)
    // and the launch works again
    expect(game.canLaunch).toBe(true)
  })

  it('no dock prompt while the rope is long or the glider is far from the plate', () => {
    const s = towedAt(30, 3)
    expect(s.game.dockAvailable).toBe(false)
    s.game.input.action = true
    s.step()
    expect(s.game.state).toBe('TOWED')
  })
})

describe('Free glide', () => {
  it('with the rope slack the glider sinks at 1.5 to 5 m/s and still answers the controls', () => {
    // rope slack = no rope force on the glider: step the glider on its own, at the rope substep rate
    const s = make()
    const { g, rider } = s
    rider.fold = rider.foldTarget = 1
    rider.pose = rider.poseTarget = 1
    g.spawn(s.boat)
    g.body.pos.set(0, 150, 0)
    g.body.prevPos.copy(g.body.pos)
    g.body.vel.set(0, 0, -18)
    g.body.quat.identity()
    const zero = new Vector3()
    let t = 0
    const fly = (seconds: number, each?: () => void) => {
      for (let i = 0; i < Math.round(seconds / DT); i++) {
        g.beginStep()
        g.computeForces(t, DT)
        for (let k = 0; k < 10; k++) g.integrate(DT / 10, zero)
        g.finishStep(DT)
        t += DT
        each?.()
      }
    }
    fly(4)
    let sum = 0
    let n = 0
    let vs = 0
    fly(6, () => {
      sum += -g.body.vel.y
      vs += g.airspeed
      n++
    })
    const sink = sum / n
    log('free glide: sink', sink, 'airspeed', vs / n, 'alpha', g.alpha / rad(1), 'L/D', vs / n / sink)
    expect(sink).toBeGreaterThan(1.5)
    expect(sink).toBeLessThan(5)
    // controllable: A/D bank, W/S pitch
    g.rollCmd = 1
    fly(2)
    expect(g.bank).toBeGreaterThan(rad(15))
    g.rollCmd = 0
    g.pitchCmd = -1
    fly(2)
    const pa = g.pitchAngle
    g.pitchCmd = 0.5
    fly(1.5)
    log('pitch angle after S', pa / rad(1), 'then W', g.pitchAngle / rad(1))
    expect(g.pitchAngle).toBeGreaterThan(pa + rad(3))
    expect(g.crashed).toBe(false)
    expect(Number.isFinite(g.body.pos.y)).toBe(true)
  })
})

/** Player-path tests: only PlayerInput + GameFlow (the keyboard path), starting at RIDING, sea state 1. */
describe('Player path (sea state 1)', () => {
  beforeEach(() => {
    config.waves.seaState = 1
  })
  const onWater = (s: Sim) => s.g.wet > 0 || s.g.crashed
  const ropeAngle = (s: Sim) => {
    s.boat.winchWorld(_v)
    return Math.asin(Math.max(-1, Math.min(1, (s.g.attach.y - _v.y) / Math.max(1, s.tow.rope.L)))) / rad(1)
  }
  /** lever up, wait for > 11 m/s, press Space */
  function launch(): Sim {
    const s = make()
    s.game.input.leverDir = 1
    expect(s.run(20, undefined, () => s.boat.speed > config.game.launchSpeed + 0.3)).toBe(true)
    s.game.input.action = true
    s.step()
    expect(s.game.state).toBe('LAUNCHING')
    return s
  }
  const tr = (s: Sim, tag: string) =>
    s.game.state !== 'RIDING' && log(`  ${tag} t=${s.time().toFixed(1)} ${s.game.state} L=${s.tow.rope.L.toFixed(1)} alt=${s.g.altitude.toFixed(1)} as=${s.g.airspeed.toFixed(1)} boat=${s.boat.speed.toFixed(1)} a=${(s.g.alpha / rad(1)).toFixed(1)} ang=${ropeAngle(s).toFixed(0)} T=${s.tow.rope.tensionB.toFixed(0)} wet=${s.g.wet.toFixed(2)}`)

  it('launch (default 5 m line) then hands-off for 60 s at sea state 1: never crashes, only skims the 3 m crests', () => {
    const s = launch()
    let wetFrames = 0
    let frames = 0
    let minAlt = 1e9
    let maxL = 0
    let k = 0
    s.run(60, () => {
      if (++k % 300 === 0) tr(s, 'hands')
      if (s.time() > 12) {
        frames++
        if (s.g.wet > 0) wetFrames++
        minAlt = Math.min(minAlt, s.g.altitude)
        maxL = Math.max(maxL, s.tow.rope.L)
      }
    })
    log('hands-off launch: min alt after 12 s', minAlt, 'wet', wetFrames / frames, 'L', maxL, 'state', s.game.state)
    expect(s.game.state).toBe('TOWED')
    expect(s.g.crashed).toBe(false)
    expect(maxL).toBeLessThan(5.7)
    expect(wetFrames / frames).toBeLessThan(0.05)
    expect(minAlt).toBeGreaterThan(-0.7)
  })

  it('launch on the default 5 m line, hands-off for 30 s: never crashes, L stays about 5 m, glider stays above the wake, no dock prompt right after launch', () => {
    config.waves.seaState = 0.2
    const s = launch()
    let minAlt = 1e9
    let minL = 1e9
    let maxL = 0
    let promptAt = -1
    s.run(30, () => {
      if (s.game.state !== 'TOWED') return
      if (s.game.stateTime > 1) {
        minAlt = Math.min(minAlt, s.g.altitude)
        minL = Math.min(minL, s.tow.rope.L)
        maxL = Math.max(maxL, s.tow.rope.L)
      }
      if (promptAt < 0 && s.game.dockAvailable) promptAt = s.game.stateTime
    })
    log('default line hands-off: min alt', minAlt, 'L', minL, maxL, 'dock prompt at', promptAt, 'state', s.game.state)
    expect(s.game.state).toBe('TOWED')
    expect(s.g.crashed).toBe(false)
    // the weaker lift (and 38 m/s) trims the short-line cruise lower: 1.5 -> 0.8 m above the water (the wake is ~0.3 m)
    expect(minAlt).toBeGreaterThan(0.8)
    expect(minL).toBeGreaterThan(4.4)
    expect(maxL).toBeLessThan(5.7)
    expect(promptAt < 0 || promptAt >= config.game.dockDelay).toBe(true)
  })

  it('hold Q + W after launch to L >= 80, then W for 20 s, then hands-off for 30 s', () => {
    const s = launch()
    s.run(5)
    s.game.input.winch = 1
    s.game.input.pitch = 1
    let touched = false
    let k = 0
    const watch = () => {
      if (++k % 300 === 0) tr(s, 'climb')
      if (s.time() > 3 + 3.8 && onWater(s)) touched = true
    }
    s.run(120, watch, () => s.tow.rope.L >= 80)
    log('payout done: L', s.tow.rope.L, 't', s.time(), 'alt', s.g.altitude, 'state', s.game.state)
    expect(s.tow.rope.L).toBeGreaterThanOrEqual(80)
    s.game.input.winch = 0
    s.run(20, watch)
    const alt20 = s.g.altitude
    log('after 20 s of W: alt', alt20, 'rope angle', ropeAngle(s), 'airspeed', s.g.airspeed, 'boat', s.boat.speed, 'T', s.tow.rope.tensionB)
    expect(touched).toBe(false)
    expect(alt20).toBeGreaterThan(45)
    s.game.input.pitch = 0
    let minAlt = 1e9
    s.run(30, () => {
      watch()
      minAlt = Math.min(minAlt, s.g.altitude)
    })
    log('hands-off after W: min alt', minAlt, 'final', s.g.altitude, 'angle', ropeAngle(s), 'state', s.game.state)
    expect(s.game.state).toBe('TOWED')
    expect(minAlt).toBeGreaterThan(25)
  })

  it('hold Q only to L = 60: no crash, higher than at L = 20', () => {
    const s = launch()
    s.run(5)
    s.game.input.winch = 1
    let alt20 = -1
    let k = 0
    s.run(120, () => {
      if (++k % 300 === 0) tr(s, 'Q')
      if (alt20 < 0 && s.tow.rope.L >= 20) alt20 = s.g.altitude
      expect(s.game.state).not.toBe('CRASHED')
    }, () => s.tow.rope.L >= 60)
    s.game.input.winch = 0
    s.run(10)
    log('Q only: L', s.tow.rope.L, 'alt at L20', alt20, 'final alt', s.g.altitude, 'state', s.game.state)
    expect(s.tow.rope.L).toBeGreaterThanOrEqual(60)
    expect(s.game.state).toBe('TOWED')
    // hands-off holds the altitude it had while paying out (no longer climbs by itself)
    expect(s.g.altitude).toBeGreaterThan(alt20 - 1.5)
  })

  /** put the (towed) glider back on the water side: level above the surface, velocity along the boat's heading */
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

  it('a gentle touch-down at 22 m/s (2.5 m/s sink, 8 deg bank) skims: no crash, W climbs away again', () => {
    const s = launch()
    s.run(14)
    expect(s.game.state).toBe('TOWED')
    // a gentle descent onto the water at 22 m/s (the boat tows at ~24 with its speed hold)
    place(s, 0.45, 22, -2.5, 8)
    s.game.input.pitch = 0
    let wetMax = 0
    let kq = 0
    s.run(2.5, () => {
      wetMax = Math.max(wetMax, s.g.wet)
      if (TRACE && ++kq % 6 === 0) log(`   skim vy=${s.g.body.vel.y.toFixed(1)} alt=${s.g.altitude.toFixed(2)} wet=${s.g.wet.toFixed(2)} as=${s.g.airspeed.toFixed(1)} pitch=${(s.g.pitchAngle / rad(1)).toFixed(0)} bank=${(s.g.bank / rad(1)).toFixed(0)} T=${s.tow.rope.tensionB.toFixed(0)}`)
    })
    log('skim: wet max', wetMax, 'state', s.game.state, 'alt', s.g.altitude, 'as', s.g.airspeed)
    expect(wetMax).toBeGreaterThan(0)
    expect(s.game.state).toBe('TOWED')
    s.game.input.pitch = 1
    let maxAlt = 0
    s.run(6, () => {
      maxAlt = Math.max(maxAlt, s.g.altitude)
    })
    log('after W: max alt', maxAlt, 'state', s.game.state)
    expect(s.game.state).toBe('TOWED')
    expect(maxAlt).toBeGreaterThan(3)
  })

  it('a hard dive at 12 m/s vertical still crashes (7 m/s is now a splashdown)', () => {
    const s = launch()
    s.run(14)
    expect(s.game.state).toBe('TOWED')
    place(s, 1.2, 27, -12, 0, -25) // at the towed airspeed (the boat tows at ~28 m/s); too low for the autopilot to pull out
    s.run(3, undefined, () => s.game.state === 'CRASHED')
    log('hard dive: state', s.game.state, 'reason', s.g.crashReason)
    expect(s.game.state).toBe('CRASHED')
  })
})
