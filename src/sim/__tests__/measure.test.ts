import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { config } from '../../game/config'
import { MEASURED, boatDiveDist, climbDist } from '../maps/spacing'
import { seaFloorHeight, setActiveGround } from '../seabed'
import { Rig, straightMap } from './flightRig'

/**
 * What the craft can do, measured with the real physics (World + GameFlow + input) on a deep straight channel, calm water.
 * The numbers are logged (docs/MAPS_PLAN.md section 4 has the table) and `maps/spacing.ts` MEASURED must stay at or above
 * them: if the physics gets slower, this fails and the gate spacing has to be redone.
 */
vi.setConfig({ testTimeout: 120000 })
let saved = 0
beforeEach(() => {
  saved = config.waves.seaState
  config.waves.seaState = 0
})
afterEach(() => {
  config.waves.seaState = saved
})
afterAll(() => setActiveGround(seaFloorHeight))
const TOL = 1.05

describe('craft measurements (full throttle from a standing start)', () => {
  it('(a) launch, (b) climb with W + Q', () => {
    const r = new Rig(straightMap())
    r.input.leverDir = 1
    r.run(40, () => r.boat.speed > config.game.launchSpeed + 0.5)
    const dSpeed = r.dist
    r.input.action = true
    r.step()
    r.run(4, () => r.w.game.state === 'TOWED')
    const dLaunch = r.dist
    expect(r.w.game.state).toBe('TOWED')
    console.log(`(a) launch speed ${config.game.launchSpeed + 0.5} m/s reached after ${dSpeed.toFixed(0)} m; glider TOWED after ${dLaunch.toFixed(0)} m`)
    expect(dLaunch).toBeLessThanOrEqual(MEASURED.launch * TOL)
    // hands off: how high does it get by itself?
    const hands = new Rig(straightMap())
    hands.launch()
    hands.input.winch = 1
    let handsMax = 0
    hands.run(40, undefined, () => (handsMax = Math.max(handsMax, hands.g.altitude)))
    console.log(`(b) hands off with the winch paying out: max altitude ${handsMax.toFixed(1)} m (it needs W to climb)`)
    // W held
    r.input.winch = 1
    r.input.pitch = 1
    const marks = [10, 20, 30]
    const out: string[] = []
    r.run(60, () => marks.length === 0, () => {
      while (marks.length && r.g.altitude >= marks[0]) {
        const h = marks.shift()!
        const fromLaunch = r.dist - dLaunch
        out.push(`${h} m: ${r.dist.toFixed(0)} m from the spawn (${fromLaunch.toFixed(0)} after launch)`)
        expect(fromLaunch, `climb to ${h} m`).toBeLessThanOrEqual(climbDist(h) * TOL)
      }
    })
    console.log('(b) W held + Q:', out.join(' | '))
  })

  /** launch, W + Q up to `alt`, then a short hands-off settle on a ~120 m line */
  function towedAt(alt: number) {
    const r = new Rig(straightMap())
    r.launch()
    r.input.winch = 1
    r.input.pitch = 1
    r.run(60, () => r.g.altitude >= alt)
    r.input.pitch = 0
    r.run(30, () => r.w.tow.rope.L >= 120)
    r.input.winch = 0
    r.run(4)
    return r
  }

  it('(c) self-dive (S) from 25 m and the way back up', () => {
    const r = towedAt(25)
    const d0 = r.dist
    r.input.pitch = -1
    const marks = [10, 0, -5]
    const out: string[] = []
    let min = 99
    const dist: Record<number, number> = {}
    r.run(40, undefined, () => {
      min = Math.min(min, r.g.altitude)
      while (marks.length && r.g.altitude <= marks[0]) {
        const m = marks.shift()!
        dist[m] = r.dist - d0
        out.push(`${m} m after ${(r.dist - d0).toFixed(0)} m`)
      }
    })
    console.log(`(c) S held from 25 m: ${out.join(' | ')}; deepest ${min.toFixed(1)} m (the soft depth limit), ${r.w.game.state}`)
    expect(r.w.game.state).toBe('TOWED')
    expect(dist[10]).toBeLessThanOrEqual((25 - 10) * MEASURED.descent * TOL)
    expect(min).toBeLessThan(-8)
    const d1 = r.dist
    r.input.pitch = 1
    const up = [0, 10, 20]
    const o2: string[] = []
    r.run(40, undefined, () => {
      while (up.length && r.g.altitude >= up[0]) o2.push(`${up.shift()} m after ${(r.dist - d1).toFixed(0)} m`)
    })
    console.log('(c) W held from the deepest point:', o2.join(' | '), r.w.game.state)
  })

  it('(d) boat dive (Down) to 20 m, back up, relaunch climb', () => {
    const r = towedAt(15)
    const d0 = r.dist
    r.input.depthCmd = -1
    const marks = [5, 10, 15, 20]
    const out: string[] = []
    r.run(40, () => r.boat.depth >= 20, () => {
      while (marks.length && r.boat.depth >= marks[0]) {
        const m = marks.shift()!
        out.push(`${m} m after ${(r.dist - d0).toFixed(0)} m`)
        expect(r.dist - d0, `boat dive to ${m} m`).toBeLessThanOrEqual(boatDiveDist(m) * TOL)
      }
    })
    console.log('(d) boat Down held:', out.join(' | '), `glider at ${r.g.altitude.toFixed(1)} m`)
    const d1 = r.dist
    r.input.depthCmd = 1
    r.run(60, () => r.boat.depth < 0.5)
    const back = r.dist - d1
    console.log(`(d) boat Up held: back at the surface after ${back.toFixed(0)} m, glider at ${r.g.altitude.toFixed(1)} m ${r.w.game.state}`)
    expect(back).toBeLessThanOrEqual(MEASURED.surface * TOL)
    const d2 = r.dist
    r.input.depthCmd = 0
    r.input.pitch = 1
    r.input.winch = 1
    const m2 = [10, 15]
    const o3: string[] = []
    r.run(60, () => m2.length === 0, () => {
      while (m2.length && r.g.altitude >= m2[0]) {
        const m = m2.shift()!
        o3.push(`${m} m after ${(r.dist - d2).toFixed(0)} m`)
        expect(r.dist - d2, `relaunch climb to ${m} m`).toBeLessThanOrEqual((MEASURED.relaunch + climbDist(m)) * TOL)
      }
    })
    console.log('(d) relaunch climb (W + Q) after resurfacing:', o3.join(' | '), r.w.game.state)
    expect(r.w.game.state).toBe('TOWED')
  })
})
