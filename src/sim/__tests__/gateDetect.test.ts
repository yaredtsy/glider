import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { config } from '../../game/config'
import { seaFloorHeight, setActiveGround } from '../seabed'
import type { Gate } from '../maps/types'
import { Rig, straightMap } from './flightRig'

vi.setConfig({ testTimeout: 60000 })
let saved = 0
beforeEach(() => {
  saved = config.waves.seaState
  config.waves.seaState = 0
})
afterEach(() => {
  config.waves.seaState = saved
})
afterAll(() => setActiveGround(seaFloorHeight))

/** launch, then W + Q until `alt`, then hands off for `secs` more; `each` sees every step */
function flight(gates: Gate[], alt: number, secs: number, each?: (r: Rig) => void) {
  const r = new Rig(straightMap(gates))
  r.launch()
  r.input.winch = 1
  r.input.pitch = 1
  r.run(60, () => r.g.altitude >= alt, () => each?.(r))
  r.input.pitch = 0
  r.run(secs, undefined, () => each?.(r))
  return r
}

describe('fly gate detection with the real flight path (World + GameFlow + input)', () => {
  // scout: the deterministic flight; record the glider track
  const track: { x: number; y: number; z: number; boatZ: number; t: number }[] = []
  flight([], 14, 10, (r) => track.push({ x: r.g.body.pos.x, y: r.g.body.pos.y, z: r.g.body.pos.z, boatZ: r.boat.body.pos.z, t: r.w.time }))
  const at = track[track.length - 200]

  it('a fly gate on the glider track is detected, and the boat does not count', () => {
    const gate: Gate = { x: at.x, y: at.y, z: at.z - 1.5, yaw: 0, w: 20, h: 14, kind: 'fly' }
    const r = flight([gate], 14, 10)
    expect(r.w.gates.next).toBe(1)
    expect(r.w.gates.finished).toBe(true)
  })

  it('the same gate as a boat gate is NOT passed by the glider (the boat is ~rope length ahead)', () => {
    // the boat crossed this z earlier at y ~ 0: far below a gate centred at the glider altitude
    const gate: Gate = { x: at.x, y: at.y + 6, z: at.z - 1.5, yaw: 0, w: 20, h: 10, kind: 'boat' }
    const r = flight([gate], 14, 10)
    expect(r.w.gates.next).toBe(0)
  })

  it('a fly gate where the boat passes (water level, glider far above) is passed by neither', () => {
    const gate: Gate = { x: 0, y: 1.5, z: at.boatZ - 1.5, yaw: 0, w: 20, h: 5, kind: 'fly' }
    const r = flight([gate], 14, 10)
    expect(r.w.gates.next).toBe(0)
  })
})
