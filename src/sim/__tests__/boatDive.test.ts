import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Vector3 } from 'three'
import { config } from '../../game/config'
import { GameFlow } from '../../game/stateMachine'
import { RiderState } from '../rider'
import { TowSystem } from '../tow'
import { TowBoat } from '../towboat'
import { seabed, seabedHeightAt } from '../seabed'
import { heightAt } from '../waves'

const DT = 1 / 60
const DEG = Math.PI / 180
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
      if (DEBUG && Math.round(t * 60) % 15 === 0)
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

/** hold Up / Down until the nose is within `tol` deg of `deg`, then release (the pilot holds that attitude). Returns false if it timed out. */
function pitchTo(r: ReturnType<typeof rig>, deg: number, tol = 1) {
  let guard = 0
  while (Math.abs(r.boat.pitch / DEG - deg) > tol && guard++ < 60 * 12) {
    r.state.cmd = r.boat.pitch / DEG < deg ? 1 : -1
    r.run(1 / 60)
  }
  r.state.cmd = 0
  return guard < 60 * 12
}

const _u = new Vector3()
/** the tilt of the hull's up axis from vertical (rad) */
const tilt = (b: TowBoat) => Math.acos(Math.max(-1, Math.min(1, _u.set(0, 1, 0).applyQuaternion(b.body.quat).y)))
const horiz = (b: TowBoat) => Math.hypot(b.body.vel.x, b.body.vel.z)
/** flight path angle (deg, + = climbing) */
const pathDeg = (b: TowBoat) => (Math.atan2(b.body.vel.y, horiz(b)) / DEG)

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

describe('Boat dive: pitch steering (attitude hold)', () => {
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
    expect(Math.abs(b.boat.pitchTarget - b.boat.pitch)).toBeLessThan(0.01)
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

  it('holding Down on the planing boat: the nose is below -20 deg within 1.5 s, and the boat drives under ALONG ITS NOSE', () => {
    for (const thr of [0.5, 1]) {
      const r = rig()
      r.state.thr = thr
      r.run(8)
      expect(r.boat.planing).toBeGreaterThan(0.9)
      r.state.cmd = -1
      const t0 = r.time()
      let tNose = -1
      let tUnder = -1
      let maxPitchErrDeg = 0
      let samples = 0
      r.run(6, () => {
        const pitch = r.boat.pitch / DEG
        if (tNose < 0 && pitch < -20) tNose = r.time() - t0
        if (tUnder < 0 && r.boat.deep > 0.999) tUnder = r.time() - t0
        // once deep and steeply nosed down, the flight path angle matches the pitch (velocity follows the nose, no elevator sink)
        // (at full speed under water, about 26 m/s, the depth-margin rule limits the descent rate before -40 deg: -30 there)
        if (r.boat.deep > 0.999 && pitch < (thr > 0.9 ? -30 : -40) && r.boat.depth < 12) {
          maxPitchErrDeg = Math.max(maxPitchErrDeg, Math.abs(pathDeg(r.boat) - pitch))
          samples++
        }
      })
      if (DEBUG) console.log(r.log.join('\n'), { thr, tNose, tUnder, maxPitchErrDeg, samples })
      expect(tNose).toBeGreaterThan(0)
      expect(tNose).toBeLessThan(1.5)
      expect(tUnder).toBeGreaterThan(0)
      expect(tUnder).toBeLessThan(3)
      expect(samples).toBeGreaterThan(20)
      expect(maxPitchErrDeg).toBeLessThan(12)
      expect(finiteBoat(r.boat)).toBe(true)
    }
  })

  it('a standstill boat (no throttle) still dives slowly with Down held (the low-speed fallback trims the tanks) and Up brings it back', () => {
    const r = rig()
    r.run(2)
    r.state.cmd = -1
    r.run(10)
    expect(r.boat.depth).toBeGreaterThan(2)
    expect(r.boat.depth).toBeLessThan(10)
    r.state.cmd = 1
    r.run(40)
    expect(r.boat.depth).toBeLessThan(0.5)
    expect(r.boat.ballast).toBe(0)
  })

  it('release: the pilot HOLDS the pitch (no levelling, no depth hold) for 3 s (at 26 m/s the 22 m depth limit comes sooner than in 5 s) and the path angle follows the pitch', () => {
    // -5 deg: at about 26 m/s under water that already sinks 2 m/s (the old -10 at 12 m/s)
    for (const target of [-5, 0]) {
      const r = rig()
      diveTo(r, 1, 3)
      expect(pitchTo(r, target)).toBe(true)
      const p0 = r.boat.pitch / DEG
      const d0 = r.boat.depth
      let maxDev = 0
      let maxPathErr = 0
      r.run(3, () => {
        maxDev = Math.max(maxDev, Math.abs(r.boat.pitch / DEG - p0))
        if (r.time() > 0) maxPathErr = Math.max(maxPathErr, Math.abs(pathDeg(r.boat) - r.boat.pitch / DEG))
      })
      if (DEBUG) console.log(r.log.join('\n'), { target, p0, maxDev, maxPathErr, d0, d1: r.boat.depth })
      expect(maxDev).toBeLessThan(6)
      expect(maxPathErr).toBeLessThan(10)
      expect(r.boat.holding).toBe(true)
      // it keeps going where it points: no depth hold (-5 deg at ~26 m/s sinks about 2 m/s, level stays level)
      if (target < 0) expect(r.boat.depth - d0).toBeGreaterThan(4)
      else expect(Math.abs(r.boat.depth - d0)).toBeLessThan(3)
    }
  })

  it('a steep, fast exit (45 deg at 10+ m/s) is a real jump: ballistic apex v^2 sin^2 / 2g, no pilot torque and no thrust in the air, and Up / Down do nothing', () => {
    const r = rig()
    diveTo(r, 1, 3)
    expect(pitchTo(r, 0, 1.5)).toBe(true)
    // go deeper, then climb at 45 deg
    r.state.cmd = -1
    r.run(0.6)
    pitchTo(r, 0, 1.5)
    r.run(2)
    expect(pitchTo(r, 45, 1)).toBe(true)
    let y0 = 0
    let vy0 = 0
    let vh0 = 0
    let left = false
    let done = false
    let apex = -99
    let w0 = 0
    let wDev = 0
    let vhDev = 0
    let minFill = 1
    let tAir = 0
    r.state.cmd = 1 // keep pressing Up and then Down while airborne: they must do nothing
    r.run(10, () => {
      const b = r.boat
      if (!left && b.airborne && b.body.vel.y > 3) {
        left = true
        y0 = b.body.pos.y
        vy0 = b.body.vel.y
        vh0 = horiz(b)
        w0 = b.body.angVel.length()
      }
      if (left && b.airborne && b.body.vel.y < -2) done = true
      if (left && !done && b.airborne) {
        apex = Math.max(apex, b.body.pos.y)
        wDev = Math.max(wDev, Math.abs(b.body.angVel.length() - w0))
        vhDev = Math.max(vhDev, Math.abs(horiz(b) - vh0))
        minFill = Math.min(minFill, b.ballast)
        tAir += DT
        r.state.cmd = tAir > 0.5 ? -1 : 1
      }
    })
    const expected = (vy0 * vy0) / (2 * config.sim.gravity)
    if (DEBUG) console.log({ y0, vy0, vh0, apex, expected, wDev, vhDev, tAir })
    expect(left).toBe(true)
    expect(vy0).toBeGreaterThan(7) // fast and steep: 10+ m/s along a 45 deg nose
    expect(apex - y0).toBeGreaterThan(0.75 * expected) // (air drag at about 30 m/s takes a little more of the apex than at 12)
    expect(apex - y0).toBeLessThan(1.15 * expected)
    expect(apex - y0).toBeGreaterThan(2.5) // a real jump, metres, not a hop
    expect(wDev).toBeLessThan(0.1) // no torque in the air (rad/s change of the spin)
    expect(vhDev).toBeLessThan(0.05 * vh0) // no air-time thrust or drag
    expect(minFill).toBeLessThan(0.02) // the tanks are empty: the arc is gravity, not extra water weight
    expect(finiteBoat(r.boat)).toBe(true)
  })

  it('a steep jump lands and settles: whatever it lands on, it ends the run floating at the surface, not flipped, within 15 s', () => {
    for (const exit of [45, 50]) {
      const r = rig()
      diveTo(r, 1, 3)
      pitchTo(r, 0, 1.5)
      r.state.cmd = -1
      r.run(0.6)
      pitchTo(r, 0, 1.5)
      r.run(2)
      pitchTo(r, exit, 1)
      let maxTilt = 0
      let maxAboveWater = 0
      r.run(12, () => {
        maxTilt = Math.max(maxTilt, tilt(r.boat))
        maxAboveWater = Math.max(maxAboveWater, r.boat.body.pos.y)
      })
      r.state.cmd = 0
      r.run(6)
      if (DEBUG) console.log({ exit, maxTilt: maxTilt / DEG, maxAboveWater, tiltEnd: tilt(r.boat) / DEG, depth: r.boat.depth, fill: r.boat.ballast })
      expect(maxAboveWater).toBeGreaterThan(2)
      expect(maxTilt).toBeLessThan(100 * DEG)
      expect(tilt(r.boat)).toBeLessThan(15 * DEG)
      expect(r.boat.depth).toBeLessThan(0.5)
      expect(r.boat.ballast).toBeLessThan(0.05)
      expect(finiteBoat(r.boat)).toBe(true)
    }
  })

  it('a shallow exit (10 deg) is a smooth surfacing: no jump, it ends planing and level with the tanks blown', () => {
    for (const thr of [0.5, 1]) {
      const r = rig()
      diveTo(r, thr, 3)
      pitchTo(r, 0, 1.5)
      r.state.cmd = -1
      r.run(0.4)
      pitchTo(r, 0, 1.5)
      r.run(1)
      expect(pitchTo(r, 10, 0.7)).toBe(true)
      let tSurf = -1
      let peakAbove = -99
      let maxTilt = 0
      const t0 = r.time()
      r.run(25, () => {
        maxTilt = Math.max(maxTilt, tilt(r.boat))
        if (tSurf < 0 && r.boat.depth < config.towboat.dive.surfaceDepth) tSurf = r.time() - t0
        if (tSurf >= 0) peakAbove = Math.max(peakAbove, bottomAbove(r.boat, r.time()))
      })
      if (DEBUG) console.log(r.log.join('\n'), { thr, tSurf, peakAbove, maxTilt: maxTilt / DEG })
      expect(tSurf).toBeGreaterThan(0)
      expect(peakAbove).toBeLessThan(2.5) // a hop of the hull, nothing like the 4+ m arc of a steep exit
      expect(maxTilt).toBeLessThan(25 * DEG)
      expect(r.boat.ballast).toBe(0)
      expect(r.boat.deep).toBe(0)
      expect(Math.abs(r.boat.pitch / DEG)).toBeLessThan(8)
      if (thr === 1) expect(r.boat.planing).toBeGreaterThan(0.9)
    }
  })

  it('yaw steering keeps working under water and the boat does not crab (velocity stays on the nose)', () => {
    const r = rig()
    diveTo(r, 1, 5)
    pitchTo(r, 0, 1.5)
    r.run(1)
    r.state.steer = 1
    const yaw0 = r.boat.body.vel.clone().setY(0).normalize()
    let maxSlip = 0
    r.run(5, () => {
      // sideslip: angle between the nose (horizontal part) and the horizontal velocity
      _u.set(0, 0, -1).applyQuaternion(r.boat.body.quat).setY(0).normalize()
      const v = r.boat.body.vel
      const h = Math.hypot(v.x, v.z)
      if (h > 3) maxSlip = Math.max(maxSlip, Math.acos(Math.min(1, (_u.x * v.x + _u.z * v.z) / h)) / DEG)
    })
    const yaw1 = r.boat.body.vel.clone().setY(0).normalize()
    const turned = Math.acos(Math.max(-1, Math.min(1, yaw0.dot(yaw1)))) / DEG
    expect(turned).toBeGreaterThan(30)
    expect(maxSlip).toBeLessThan(20)
    expect(r.boat.deep).toBeGreaterThan(0.99)
  })

  it('the ballast is never driven by the player: submerged it sits at the neutral fill whatever Up / Down do', () => {
    const r = rig()
    diveTo(r, 1, 9)
    const n = r.boat.neutralFill
    let lo = 1
    let hi = 0
    const watch = () => {
      if (r.boat.depth > 8 && r.boat.deep > 0.99) {
        lo = Math.min(lo, r.boat.ballast)
        hi = Math.max(hi, r.boat.ballast)
      }
    }
    for (const cmd of [0, -1, 0, 1, 0, -1, 1, 0]) {
      r.state.cmd = cmd
      r.run(1.2, watch)
    }
    if (DEBUG) console.log({ n, lo, hi })
    expect(lo).toBeGreaterThan(n - 0.03)
    expect(hi).toBeLessThan(n + 0.03)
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
})

describe('Boat dive: speed and limits', () => {
  it('full throttle under water, level: the under-water top speed keeps at least 90 % of the surface top speed', () => {
    const surf = rig()
    surf.state.thr = 1
    surf.run(15)
    const surfaceTop = surf.boat.speed
    expect(surfaceTop).toBeGreaterThan(26)
    const r = rig()
    diveTo(r, 1, 4)
    pitchTo(r, 0, 1)
    r.run(15)
    if (DEBUG) console.log(r.log.join('\n'))
    expect(r.boat.deep).toBeGreaterThan(0.99)
    expect(r.boat.speed).toBeGreaterThan(0.9 * surfaceTop)
    expect(r.boat.speed).toBeLessThan(1.02 * surfaceTop)
  })

  it('soft floor: holding Down for 60 s never gets closer than clearance/2 to the sea bed nor deeper than maxDepth + 1.5, and it stays finite', () => {
    for (const thr of [0, 0.5, 1]) {
      for (const steer of [0, 0.5]) {
        const r = rig()
        r.state.thr = thr
        r.state.steer = steer
        r.state.cmd = -1
        let maxD = 0
        let minGap = 99
        r.run(60, () => {
          maxD = Math.max(maxD, r.boat.depth)
          const p = r.boat.body.pos
          minGap = Math.min(minGap, p.y - seabedHeightAt(p.x, p.z))
        })
        if (DEBUG) console.log('floor thr', thr, { maxD, minGap })
        expect(minGap).toBeGreaterThan(seabed.clearance / 2)
        expect(maxD).toBeLessThan(config.towboat.dive.maxDepth + 1.5)
        if (thr > 0) expect(maxD).toBeGreaterThan(config.towboat.dive.maxDepth - 4) // it did get down there
        expect(finiteBoat(r.boat)).toBe(true)
      }
    }
  })

  it('a held nose-down dive is pulled up before the floor: the pull-up is firm (the boat is climbing at the limit) and the player pitch is not restored', () => {
    const r = rig()
    r.state.thr = 1
    r.state.cmd = -1
    r.run(3)
    r.state.cmd = 0
    let minPitchSeen = 0
    r.run(30, () => {
      minPitchSeen = Math.min(minPitchSeen, r.boat.pitch / DEG)
    })
    expect(minPitchSeen).toBeLessThan(-15) // it was diving steeply on its own (held; at 26 m/s the depth-margin rule limits the descent rate sooner)
    expect(r.boat.depth).toBeLessThan(config.towboat.dive.maxDepth + 1.5)
    expect(r.boat.pitch / DEG).toBeGreaterThan(-5) // pulled out of the dive by the limit, not by levelling
  })

  it('the soft floor works on the sea-bed slope too: a long run across the dunes keeps its clearance', () => {
    const r = rig()
    r.state.thr = 1
    r.state.cmd = -1
    r.run(4)
    r.state.cmd = 0
    let minGap = 99
    r.run(40, () => {
      const p = r.boat.body.pos
      minGap = Math.min(minGap, p.y - config.towboat.bottomY - seabedHeightAt(p.x, p.z))
    })
    expect(minGap).toBeGreaterThan(seabed.clearance / 2)
  })
})

describe('Boat dive in waves', () => {
  it('sea state 0.2: dives, holds its pitch, surfaces gently without leaving the water by more than 1 m', () => {
    config.waves.seaState = 0.2
    const r = rig()
    diveTo(r, 0.5, 3)
    pitchTo(r, 0, 1.5)
    r.run(1)
    const p0 = r.boat.pitch / DEG
    let dev = 0
    r.run(5, () => {
      dev = Math.max(dev, Math.abs(r.boat.pitch / DEG - p0))
    })
    expect(dev).toBeLessThan(5)
    expect(pitchTo(r, 8, 1)).toBe(true)
    let peakAbove = -1
    let up = false
    r.run(30, () => {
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
