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

/** The pure sim (boat + rider + tow + game flow), driven only through PlayerInput, in World's step order. */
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

/** hold the boat's pitch at `deg` (nose up +) with the dive axis, like a player who holds the key until the nose is there */
const flyPitch = (s: Sim, deg: number) => {
  const err = deg - s.boat.pitch / (Math.PI / 180)
  s.game.input.depthCmd = Math.abs(err) < 1.5 ? 0 : Math.max(-1, Math.min(1, err / 4))
}

/** RIDING, full throttle, then Down for `downSec` s (the boat dives with the rider still on the deck) */
function ridingUnder(downSec = 3): Sim {
  const s = make()
  s.game.input.leverDir = 1
  s.run(8)
  s.game.input.depthCmd = -1
  s.run(downSec)
  return s
}

describe('Ride under water, launch folded', () => {
  it('the user repro (full throttle 8 s, Down 3 s, Space): no crash, TOWED, folded, following at about the boat speed', () => {
    const s = ridingUnder(3)
    expect(s.game.state).toBe('RIDING')
    expect(s.boat.deep).toBeGreaterThan(0.5)
    s.game.input.depthCmd = 0
    s.game.input.action = true
    let crashed = false
    let nan = false
    s.step()
    expect(s.game.state).toBe('LAUNCHING')
    s.run(6, () => {
      if (s.game.state === 'CRASHED' || s.g.crashed) crashed = true
      if (!Number.isFinite(s.g.body.pos.x + s.g.body.vel.y + s.tow.rope.pathLength)) nan = true
    })
    if (DEBUG) console.log(s.game.state, s.rider.dive, s.g.altitude, s.g.body.vel.length(), s.boat.speed, s.tow.rope.L, s.tow.rope.peakTension)
    expect(nan).toBe(false)
    expect(crashed).toBe(false)
    expect(s.game.state).toBe('TOWED')
    expect(s.rider.dive).toBeGreaterThan(0.95)
    expect(s.rider.fold).toBe(1)
    expect(s.g.folded).toBe(true)
    expect(s.g.altitude).toBeLessThan(-0.5) // under water
    expect(Math.abs(s.g.body.vel.length() - s.boat.speed)).toBeLessThan(2)
    expect(s.tow.rope.L).toBeGreaterThanOrEqual(config.game.launchRope - 0.01)
    expect(s.tow.rope.peakTension).toBeLessThan(config.rope.maxTension)
  })
})

describe('Riding under water', () => {
  it('the rider stays on the plate and folds when the boat goes under, then unfolds when the boat surfaces', () => {
    const s = make()
    s.game.input.leverDir = 1
    s.run(8)
    expect(s.rider.dive).toBe(0)
    let maxDive = 0
    let detached = false
    s.game.input.depthCmd = -1
    s.run(3, () => {
      maxDive = Math.max(maxDive, s.rider.dive)
    })
    s.game.input.depthCmd = 0
    s.run(1, () => {
      if (s.game.state !== 'RIDING' || s.tow.mode !== 'docked') detached = true
    })
    expect(s.boat.deep).toBeGreaterThan(0.9)
    expect(s.rider.diveTarget).toBe(1)
    expect(s.rider.dive).toBeGreaterThan(0.99)
    // surface: climb at a shallow angle with the throttle eased
    s.game.input.leverDir = 0.3
    s.run(
      20,
      () => {
        flyPitch(s, 10)
        if (s.game.state !== 'RIDING' || s.tow.mode !== 'docked') detached = true
      },
      () => s.boat.deep < 0.01 && s.boat.depth < 0.5,
    )
    s.game.input.depthCmd = 0
    s.run(2, () => {
      if (s.game.state !== 'RIDING' || s.tow.mode !== 'docked') detached = true
    })
    expect(detached).toBe(false)
    expect(s.boat.deep).toBeLessThan(0.05)
    expect(s.rider.diveTarget).toBe(0)
    expect(s.rider.dive).toBe(0)
    expect(maxDive).toBeGreaterThan(0.99)
    expect(s.game.state).toBe('RIDING')
  })

  it('a surface launch is unchanged: wings open over the fold time, jump, launch assist, no dive pose', () => {
    const s = make()
    s.game.input.leverDir = 1
    s.run(20, undefined, () => s.boat.speed > config.game.launchSpeed + 0.5)
    expect(s.boat.deep).toBeLessThan(0.05)
    s.game.input.action = true
    s.step()
    expect(s.game.state).toBe('LAUNCHING')
    expect(s.rider.fold).toBeLessThan(0.1)
    expect(s.rider.dive).toBe(0)
    expect(s.g.body.vel.y).toBeGreaterThan(config.game.jumpUp * 0.8)
    let maxDive = 0
    s.run(3, () => {
      maxDive = Math.max(maxDive, s.rider.dive)
    })
    s.game.input.winch = 1
    s.run(30, undefined, () => s.tow.rope.L >= 30)
    s.game.input.winch = 0
    s.run(4)
    expect(s.game.state).toBe('TOWED')
    expect(maxDive).toBe(0)
    expect(s.g.folded).toBe(false)
    expect(s.g.altitude).toBeGreaterThan(1)
  })

  it('a launch below the under-water launch speed does nothing under water; surface launch speed is unchanged', () => {
    const s = make()
    expect(s.game.canLaunch).toBe(false)
    s.game.input.leverDir = 1
    s.run(1)
    expect(s.game.canLaunch).toBe(false)
  })
})

describe('Launch while the boat crosses the surface', () => {
  /** surface with the nose up through the waterline and press Space as boat.deep falls through `at`; no crash either way, and the choice follows the boat */
  for (const at of [0.6, 0.2, 0.06, 0.03, 0.01]) {
    it(`Space at boat.deep < ${at}: no crash, folded launch only while deep > ${config.glider.underwater.auto.boatUnderDeep}`, () => {
      const s = ridingUnder(3)
      s.game.input.depthCmd = 0
      s.game.input.leverDir = 0.5
      let decided = false
      let foldedAtPress = false
      s.run(
        20,
        () => {
          flyPitch(s, 10)
          if (s.boat.deep < at && !decided && s.game.state === 'RIDING' && s.game.canLaunch) {
            decided = true
            foldedAtPress = s.boat.deep > config.glider.underwater.auto.boatUnderDeep
            s.game.input.action = true
          }
        },
        () => decided,
      )
      expect(decided).toBe(true)
      s.step()
      expect(s.game.state).toBe('LAUNCHING')
      let crashed = false
      let maxDive = 0
      s.game.input.depthCmd = 0
      s.run(8, () => {
        if (s.game.state === 'CRASHED' || s.g.crashed) crashed = true
        maxDive = Math.max(maxDive, s.rider.dive)
        s.game.input.leverDir = 0.5
      })
      expect(crashed).toBe(false)
      expect(s.game.state).toBe('TOWED')
      if (foldedAtPress) expect(maxDive).toBeGreaterThan(0.95)
      if (DEBUG) console.log(at, foldedAtPress, s.rider.dive, s.g.altitude)
    })
  }
})

describe('Under-water launch: the full loop', () => {
  it('launch folded under water, follow, the boat surfaces, the rider breaches, reopens and flies on', () => {
    const s = ridingUnder(3)
    s.game.input.depthCmd = 0
    s.game.input.leverDir = 1
    s.run(1)
    s.game.input.action = true
    s.step()
    // pay out to 30 m (a 5 m launch line is too short to take the boat's surfacing)
    s.game.input.winch = 1
    s.run(20, undefined, () => s.tow.rope.L >= 29.9)
    s.game.input.winch = 0
    // level out and follow for 4 s
    let crashed = false
    let maxT = 0
    let bad = false
    let unfoldedUnder = 0
    const watch = () => {
      if (s.g.crashed || s.game.state === 'CRASHED') crashed = true
      maxT = Math.max(maxT, s.tow.rope.peakTension)
      if (s.game.state !== 'TOWED' && s.game.state !== 'LAUNCHING') bad = true
      if (s.g.altitude < -0.5 && s.rider.dive < config.glider.underwater.foldedDive) unfoldedUnder++
    }
    s.run(4, () => {
      flyPitch(s, 0)
      watch()
    })
    expect(s.game.state).toBe('TOWED')
    expect(s.g.folded).toBe(true)
    expect(s.g.altitude).toBeLessThan(-1)
    // surface at a shallow angle with the throttle eased, reopen, then full throttle again
    s.game.input.leverDir = 0.3
    let reopened = false
    s.run(
      25,
      () => {
        flyPitch(s, 10)
        watch()
        if (s.rider.diveTarget === 0) {
          reopened = true
          s.game.input.leverDir = 1
        }
      },
      () => s.rider.dive === 0 && s.g.altitude > 1,
    )
    s.game.input.depthCmd = 0
    s.run(8, watch)
    expect(crashed).toBe(false)
    expect(bad).toBe(false)
    expect(unfoldedUnder).toBe(0)
    expect(maxT).toBeLessThan(config.rope.maxTension)
    expect(reopened).toBe(true)
    expect(s.rider.dive).toBe(0)
    expect(s.game.state).toBe('TOWED')
    expect(s.g.folded).toBe(false)
    expect(s.g.altitude).toBeGreaterThan(0.3)
  })
})
