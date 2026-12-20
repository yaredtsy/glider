import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Vector3 } from 'three'
import { config } from '../../game/config'
import { GameFlow } from '../../game/stateMachine'
import { RiderState } from '../rider'
import { TowSystem } from '../tow'
import { TowBoat } from '../towboat'
import { heightAt } from '../waves'

const DT = 1 / 60
vi.setConfig({ testTimeout: 60000 })
/** flip to print a 1 Hz trace of every run */
const DEBUG = false as boolean

let savedSea = 1
beforeEach(() => {
  savedSea = config.waves.seaState
  config.waves.seaState = 0
})
afterEach(() => {
  config.waves.seaState = savedSea
})

/** The boat alone, stepped like World does. `thr` is the held throttle, `cmd` the dive axis (-1 dive, +1 climb). */
function rig() {
  const boat = new TowBoat()
  let t = 0
  const state = { thr: 0, cmd: 0, steer: 0 }
  const log: string[] = []
  const run = (seconds: number, each?: () => void) => {
    const n = Math.round(seconds / DT)
    for (let i = 0; i < n; i++) {
      boat.controls.throttle = state.thr
      boat.controls.depthCmd = state.cmd
      boat.controls.steer = state.steer
      boat.step(DT, t)
      t += DT
      each?.()
      if (DEBUG && i % 30 === 0)
        log.push(`${t.toFixed(1)}s depth=${boat.depth.toFixed(2)} deep=${boat.deep.toFixed(2)} fill=${boat.ballast.toFixed(3)} v=${boat.speed.toFixed(2)} vy=${boat.body.vel.y.toFixed(2)} pitch=${((boat.pitch * 180) / Math.PI).toFixed(1)} plane=${((boat.planeAngle * 180) / Math.PI).toFixed(1)} hold=${boat.holding}`)
    }
  }
  return { boat, state, run, time: () => t, log }
}


const _p = new Vector3()
/** height of the hull bottom (centre) above the still water surface (m) */
const bottomAbove = (boat: TowBoat, t: number) => {
  boat.body.localToWorld(_p.set(0, config.towboat.bottomY, 0), _p)
  return _p.y - heightAt(_p.x, _p.z, t)
}
const finiteBoat = (b: TowBoat) => Number.isFinite(b.body.pos.x + b.body.pos.y + b.body.pos.z + b.body.vel.x + b.body.vel.y + b.body.vel.z + b.body.quat.x + b.body.quat.w + b.ballast)

/** drive at `thr`, then dive until the centre of mass is `depth` m down. Returns the time it took from the dive command. */
function diveTo(r: ReturnType<typeof rig>, thr: number, depth: number) {
  r.state.thr = thr
  r.run(6)
  r.state.cmd = -1
  const t0 = r.time()
  let guard = 0
  while (r.boat.depth < depth && guard++ < 60 * 40) r.run(1 / 60)
  return r.time() - t0
}

describe('Ballast arithmetic', () => {
  it('a full tank makes the fully submerged boat slightly NEGATIVE (0..10 % of the buoyancy), the neutral fill is below 1', () => {
    const c = config.towboat
    const bMax = (c.mass * config.sim.gravity * c.hullMaxDepth) / config.buoyancy.draft // N, all springs saturated
    const net = bMax - (c.mass + c.ballast.mass) * config.sim.gravity
    expect(net).toBeLessThan(0)
    expect(-net / bMax).toBeLessThan(0.1)
    const boat = new TowBoat()
    expect(boat.neutralFill).toBeGreaterThan(0.8)
    expect(boat.neutralFill).toBeLessThan(1)
  })
})

describe('Boat dive', () => {
  it('on the surface, ArrowUp (depthCmd +1) alone changes nothing over 5 s', () => {
    const a = rig()
    a.run(4)
    const b = rig()
    b.run(4)
    const y0 = b.boat.body.pos.y
    const z0 = b.boat.body.pos.z
    b.state.cmd = 1
    b.run(5)
    a.run(5)
    expect(b.boat.ballast).toBe(0)
    expect(Math.abs(b.boat.body.pos.y - y0)).toBeLessThan(0.02)
    expect(Math.abs(b.boat.body.pos.y - a.boat.body.pos.y)).toBeLessThan(0.01)
    expect(Math.abs(b.boat.body.pos.z - z0)).toBeLessThan(0.05) // at rest, no throttle
    expect(b.boat.depth).toBeLessThan(0.05)
    // with the throttle held too, the same: Up alone makes no difference to the run
    const c = rig()
    const d = rig()
    c.state.thr = d.state.thr = 0.8
    d.state.cmd = 1
    c.run(6)
    d.run(6)
    expect(Math.abs(c.boat.body.pos.y - d.boat.body.pos.y)).toBeLessThan(0.01)
    expect(Math.abs(c.boat.body.pos.z - d.boat.body.pos.z)).toBeLessThan(0.05)
    expect(d.boat.ballast).toBe(0)
  })

  it('depthCmd -1 at moderate throttle: fully under (deep = 1) within 8 s, 2..8 m deep within 15 s', () => {
    const r = rig()
    r.state.thr = 0.5
    r.run(6)
    r.state.cmd = -1
    const t0 = r.time()
    let tUnder = -1
    let tDeep = -1
    r.run(20, () => {
      if (tUnder < 0 && r.boat.deep > 0.999) tUnder = r.time() - t0
      if (tDeep < 0 && r.boat.depth >= 2) tDeep = r.time() - t0
    })
    if (DEBUG) console.log(r.log.join('\n'), { tUnder, tDeep })
    expect(tUnder).toBeGreaterThan(0)
    expect(tUnder).toBeLessThan(8)
    expect(tDeep).toBeGreaterThan(0)
    expect(tDeep).toBeLessThan(15)
    expect(r.boat.depth).toBeGreaterThan(2)
    expect(r.boat.depth).toBeLessThan(config.towboat.dive.maxDepth + 2)
    expect(finiteBoat(r.boat)).toBe(true)
  })

  /** WHAT HOLDS THE DEPTH: with no key under water, the pilot layer latches the depth and trims the ballast fill around the
   *  neutral fill (proportional on the depth error, derivative on vertical speed, a slow integral for the drift). The valves are
   *  the only thing that moves: the forces are the ballast weight and the hull buoyancy. */
  it('holds a depth with no input: stays within +-1.5 m of the depth at release for 10 s', () => {
    const r = rig()
    diveTo(r, 0.5, 3.5)
    r.state.cmd = 0
    const d0 = r.boat.depth
    let lo = d0
    let hi = d0
    r.run(10, () => {
      lo = Math.min(lo, r.boat.depth)
      hi = Math.max(hi, r.boat.depth)
    })
    if (DEBUG) console.log(r.log.join('\n'), { d0, lo, hi })
    expect(r.boat.holding).toBe(true)
    expect(hi - d0).toBeLessThan(1.5)
    expect(d0 - lo).toBeLessThan(1.5)
    expect(Math.abs(r.boat.depth - d0)).toBeLessThan(1)
  })

  it('full throttle under water settles near 6 m/s (5..7.5)', () => {
    const r = rig()
    diveTo(r, 1, 3)
    r.state.cmd = 0
    r.run(15)
    if (DEBUG) console.log(r.log.join('\n'))
    expect(r.boat.deep).toBeGreaterThan(0.99)
    expect(r.boat.speed).toBeGreaterThan(5)
    expect(r.boat.speed).toBeLessThan(7.5)
  })

  it('planing lift is off and the scripted lean fades when submerged', () => {
    const r = rig()
    diveTo(r, 1, 3)
    r.state.cmd = 0
    r.state.steer = 1
    r.run(4)
    expect(r.boat.planing).toBe(0)
    // roll stays small in a hard turn under water (on the surface the scripted lean banks the hull)
    const q = r.boat.body.quat
    const roll = Math.abs(2 * Math.asin(Math.max(-1, Math.min(1, q.z))))
    expect(roll).toBeLessThan(0.15)
  })

  it('soft floor: holding dive for 30 s never goes below maxDepth + 2 m, and the ballast gets blown', () => {
    for (const thr of [0, 0.5, 1]) {
      const r = rig()
      r.state.thr = thr
      r.state.cmd = -1
      let maxD = 0
      r.run(30, () => {
        maxD = Math.max(maxD, r.boat.depth)
      })
      if (DEBUG) console.log('floor thr', thr, 'maxDepth', maxD)
      expect(maxD).toBeGreaterThan(config.towboat.dive.maxDepth - 2) // it did get down there
      expect(maxD).toBeLessThan(config.towboat.dive.maxDepth + 2)
      expect(finiteBoat(r.boat)).toBe(true)
    }
  })

  it('surfacing: depthCmd +1 floats it again within 20 s and the hull bottom never rises 1 m above the water', () => {
    const r = rig()
    diveTo(r, 0.5, 4)
    r.state.cmd = 0
    r.run(3)
    r.state.cmd = 1
    const t0 = r.time()
    let tSurf = -1
    let peakAbove = -1
    let peakVy = 0
    r.run(25, () => {
      if (tSurf < 0 && r.boat.depth < config.towboat.dive.surfaceDepth) tSurf = r.time() - t0
      peakVy = Math.max(peakVy, r.boat.body.vel.y) // the whole ascent, including the moment the hull breaks the surface
      if (tSurf >= 0) peakAbove = Math.max(peakAbove, bottomAbove(r.boat, r.time()))
    })
    if (DEBUG) console.log({ tSurf, peakAbove, peakVy })
    expect(tSurf).toBeGreaterThan(0)
    expect(tSurf).toBeLessThan(20)
    expect(peakAbove).toBeLessThan(1)
    expect(peakVy).toBeLessThan(3.5) // the ascent governor keeps the breach speed sane
    // floating normally again: tanks empty, planing, bottom near the water
    expect(r.boat.ballast).toBe(0)
    expect(r.boat.deep).toBe(0)
    expect(Math.abs(bottomAbove(r.boat, r.time()) + config.buoyancy.draft)).toBeLessThan(0.2)
  })

  it('breach from a standstill and from full throttle stays low too', () => {
    for (const thr of [0, 1]) {
      const r = rig()
      diveTo(r, thr, 4)
      r.state.cmd = 1
      let tUp = -1
      let peakAbove = -1
      r.run(30, () => {
        if (tUp < 0 && r.boat.depth < 0.25) tUp = r.time()
        if (tUp >= 0) peakAbove = Math.max(peakAbove, bottomAbove(r.boat, r.time()))
      })
      if (DEBUG) console.log('breach thr', thr, 'tUp', tUp, 'peakAbove', peakAbove)
      expect(tUp).toBeGreaterThan(0)
      expect(peakAbove).toBeLessThan(1)
    }
  })
})

describe('Boat dive in waves', () => {
  it('sea state 0.2: dives, holds within +-1.5 m, surfaces without leaving the water by more than 1 m', () => {
    config.waves.seaState = 0.2
    const r = rig()
    diveTo(r, 0.5, 3.5)
    r.state.cmd = 0
    const d0 = r.boat.depth
    let dev = 0
    r.run(10, () => {
      dev = Math.max(dev, Math.abs(r.boat.depth - d0))
    })
    expect(dev).toBeLessThan(1.5)
    r.state.cmd = 1
    let peakAbove = -1
    let up = false
    r.run(25, () => {
      if (r.boat.depth < 0.25) up = true
      if (up) peakAbove = Math.max(peakAbove, bottomAbove(r.boat, r.time()))
    })
    expect(up).toBe(true)
    expect(peakAbove).toBeLessThan(1)
    expect(r.boat.ballast).toBe(0)
    expect(finiteBoat(r.boat)).toBe(true)
  })
})

describe('Towed flight with a boat dive', () => {
  it('20 s of towed flight with the boat diving stays finite (no NaN)', () => {
    const boat = new TowBoat()
    const rider = new RiderState()
    const tow = new TowSystem(boat, rider)
    const game = new GameFlow(boat, rider, tow)
    const g = tow.glider
    let t = 0
    let finite = true
    const step = () => {
      game.step(DT, t)
      tow.step(DT, t)
      game.input.action = false
      t += DT
      const sum = boat.body.pos.x + boat.body.pos.y + boat.body.vel.x + boat.body.vel.y + boat.body.quat.w + g.body.pos.x + g.body.pos.y + g.body.pos.z + g.body.vel.x + g.body.vel.y + g.body.quat.w + tow.rope.pathLength + boat.ballast
      if (!Number.isFinite(sum)) finite = false
    }
    game.input.leverDir = 1
    for (let i = 0; i < 60 * 20 && boat.speed < config.game.launchSpeed + 0.5; i++) step()
    game.input.action = true
    step()
    for (let i = 0; i < 60 * 3; i++) step()
    expect(game.state === 'TOWED' || game.state === 'LAUNCHING').toBe(true)
    // 20 s: 3 s of flight, then the boat dives for 8 s, holds, then climbs
    for (let i = 0; i < 60 * 20; i++) {
      const s = i / 60
      game.input.depthCmd = s < 3 ? 0 : s < 11 ? -1 : s < 14 ? 0 : 1
      step()
    }
    expect(finite).toBe(true)
    expect(boat.depth).toBeLessThan(config.towboat.dive.maxDepth + 2)
  })
})
