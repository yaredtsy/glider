import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { config } from '../../game/config'
import { GameFlow } from '../../game/stateMachine'
import { RiderState } from '../rider'
import { TowSystem } from '../tow'
import { TowBoat } from '../towboat'
import { heightAt } from '../waves'

const DT = 1 / 60
vi.setConfig({ testTimeout: 120000 })
const rad = (d: number) => (d * Math.PI) / 180

let savedSea = 1
beforeEach(() => {
  savedSea = config.waves.seaState
  config.waves.seaState = 0.2
})
afterEach(() => {
  config.waves.seaState = savedSea
})

/** pure sim stepped like World, driven only through PlayerInput (the keyboard path) */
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
  return { boat, rider, tow, game, g: tow.glider, step, run, time: () => t }
}
type Sim = ReturnType<typeof make>

/** hold up-arrow, launch, pay out to L with Q, then hands-off */
function towed(L: number): Sim {
  const s = make()
  s.game.input.leverDir = 1
  s.run(20, undefined, () => s.boat.speed > config.game.launchSpeed + 0.5)
  s.game.input.action = true
  s.step()
  s.run(3)
  expect(s.game.state).toBe('TOWED')
  if (L > config.game.launchRope + 0.5) {
    s.game.input.winch = 1
    s.run(20, undefined, () => s.tow.rope.L >= L - 0.1)
    s.game.input.winch = 0
  }
  s.run(3)
  return s
}

describe('Altitude hold', () => {
  it('L = 50, full throttle: W climbs, release at some altitude holds it within +-1.5 m for 15 s (after 3 s), S dives', () => {
    const s = towed(50)
    const g = s.g
    s.game.input.pitch = 1
    s.run(40, undefined, () => g.altitude > 20)
    const a0 = g.altitude
    expect(a0).toBeGreaterThan(15) // W climbs
    s.game.input.pitch = 0
    s.run(3)
    const held = g.altitude
    let lo = 1e9
    let hi = -1e9
    s.run(15, () => {
      lo = Math.min(lo, g.altitude)
      hi = Math.max(hi, g.altitude)
    })
    console.log(`[hold] released at ${a0.toFixed(1)} m, after 3 s ${held.toFixed(1)} m, next 15 s range ${lo.toFixed(2)}..${hi.toFixed(2)} m`)
    expect(lo).toBeGreaterThan(held - 1.5)
    expect(hi).toBeLessThan(held + 1.5)
    expect(s.game.state).toBe('TOWED')
    // S dives
    s.game.input.pitch = -1
    const before = g.altitude
    s.run(1.5)
    expect(g.altitude).toBeLessThan(before - 4)
    expect(g.climb).toBeLessThan(-3)
    // release: it captures the lower altitude and holds it (no porpoising: climb rate stays small afterwards)
    s.game.input.pitch = 0
    s.run(6)
    let maxVy = 0
    const h2 = g.altitude
    s.run(10, () => {
      maxVy = Math.max(maxVy, Math.abs(g.climb))
    })
    expect(Math.abs(g.altitude - h2)).toBeLessThan(1.5)
    expect(maxVy).toBeLessThan(1.5)
    expect(s.game.state).toBe('TOWED')
  })

  it('too slow a tow cannot hold altitude: honest sink and the LOW SPEED flag', () => {
    const s = towed(50)
    s.game.input.pitch = 1
    s.run(40, undefined, () => s.g.altitude > 15)
    s.game.input.pitch = 0
    s.game.input.leverDir = 0
    let low = false
    s.run(25, () => (low ||= s.g.lowSpeed))
    expect(low).toBe(true)
  })

  it('the held altitude never goes past the kite window: W held for a long time, then released, the rope stays under the window edge', () => {
    const s = towed(30)
    s.game.input.pitch = 1
    s.run(25)
    s.game.input.pitch = 0
    let maxElev = 0
    s.run(15, () => (maxElev = Math.max(maxElev, s.g.ropeElevation)))
    expect(maxElev).toBeLessThanOrEqual(rad(config.tow.maxElevationDeg + 3))
    expect(s.game.state).toBe('TOWED')
  })
})

describe('Hold-to-accelerate throttle', () => {
  it('holding the up arrow reaches ~28 m/s (+-5 %); releasing it drops below 60 % of that within ~8 s, and not instantly', () => {
    const s = make()
    s.game.input.leverDir = 1
    s.run(30)
    const top = s.boat.speed
    console.log(`[throttle] top speed ${top.toFixed(2)} m/s = ${(top * 3.6).toFixed(0)} km/h, throttle ${s.game.throttle}`)
    expect(top).toBeGreaterThan(28 * 0.95)
    expect(top).toBeLessThan(28 * 1.05)
    s.game.input.leverDir = 0
    s.run(0.8)
    expect(s.game.throttle).toBe(0) // 0.7 s ramp down
    expect(s.boat.speed).toBeGreaterThan(0.6 * top) // the boat has not stopped instantly
    let t60 = -1
    let n = 0
    s.run(10, () => {
      n++
      if (t60 < 0 && s.boat.speed < 0.6 * top) t60 = n * DT + 0.8
    })
    console.log(`[throttle] below 60 % after ${t60.toFixed(1)} s, speed after 10.8 s ${s.boat.speed.toFixed(1)}`)
    expect(t60).toBeGreaterThan(1.5)
    expect(t60).toBeLessThan(8)
  })

  it('the throttle ramps up in ~1 s and the speed hold does not keep the boat at speed with the key released', () => {
    const s = make()
    s.game.input.leverDir = 1
    s.run(0.5)
    expect(s.game.throttle).toBeCloseTo(0.5, 1)
    s.run(0.6)
    expect(s.game.throttle).toBe(1)
    s.run(15)
    s.game.input.leverDir = 0
    s.run(20)
    expect(s.boat.speed).toBeLessThan(5)
  })
})

describe('Realism: pay-out without arcade assists', () => {
  it('Q at L = 5 -> 60: pitch stays under 18 deg, airspeed stays above 60 % of the tow speed, no crash', () => {
    const s = make()
    s.game.input.leverDir = 1
    s.run(20, undefined, () => s.boat.speed > config.game.launchSpeed + 0.5)
    s.game.input.action = true
    s.step()
    s.run(6)
    // climb a little so the rope does not drag in the water
    s.game.input.pitch = 1
    s.run(10, undefined, () => s.g.altitude > 8)
    s.game.input.pitch = 0
    s.run(2)
    s.game.input.winch = 1
    let maxPitch = 0
    let minRatio = 9
    let rate = 0
    const L0 = s.tow.rope.L
    s.run(12, () => {
      maxPitch = Math.max(maxPitch, s.g.pitchAngle)
      minRatio = Math.min(minRatio, s.g.airspeed / Math.max(8, s.boat.speed))
      rate = Math.max(rate, s.tow.rope.winchSpeed)
    }, () => s.tow.rope.L >= 60)
    console.log(`[payout] L ${L0.toFixed(0)} -> ${s.tow.rope.L.toFixed(0)}, peak rate ${rate.toFixed(1)} m/s, max pitch ${(maxPitch / rad(1)).toFixed(1)} deg, min airspeed ratio ${minRatio.toFixed(2)}`)
    expect(maxPitch).toBeLessThan(rad(18))
    expect(minRatio).toBeGreaterThan(0.6)
    expect(s.game.state).toBe('TOWED')
  })
})

describe('Wipeout only when entering the water', () => {
  it('hard boat turns at speed, hands-off and with A / D, L = 5 / 20 / 50, 20 s: CRASHED only if the attach point went under the surface', () => {
    for (const L of [5, 20, 50]) {
      for (const steer of [0.6, 1]) {
        for (const roll of [0, 1, -1]) {
          const s = towed(L)
          s.game.input.steer = steer
          s.game.input.roll = roll
          let crashed = false
          let reason = ''
          let minAttach = 1e9
          s.run(20, () => {
            if (s.game.state === 'TOWED' || s.game.state === 'CRASHED') {
              minAttach = Math.min(minAttach, s.g.attach.y - heightAt(s.g.attach.x, s.g.attach.z, s.time()))
            }
            if (!crashed && s.game.state === 'CRASHED') {
              crashed = true
              reason = s.g.crashReason
            }
          })
          if (crashed) {
            console.log(`[turn] L=${L} steer=${steer} roll=${roll} CRASHED (${reason}) min attach height ${minAttach.toFixed(2)}`)
            expect(minAttach).toBeLessThan(0.3)
          }
          // the stricter expectation of normal play: the kite swings wide and stays up
          expect(crashed).toBe(false)
        }
      }
    }
  })
})
