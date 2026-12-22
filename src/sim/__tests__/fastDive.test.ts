import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { config } from '../../game/config'
import { MAPS } from '../maps'
import { seaFloorHeight, setActiveGround } from '../seabed'
import { Rig } from './flightRig'

vi.setConfig({ testTimeout: 120000 })
let saved = 0
beforeEach(() => {
  saved = config.waves.seaState
  config.waves.seaState = 0.2
})
afterEach(() => {
  config.waves.seaState = saved
})
afterAll(() => setActiveGround(seaFloorHeight))

/** full throttle on the open sea, 80 m of rope, gliding at `alt` m */
function cruise(alt: number, seconds = 18) {
  const rig = new Rig(MAPS.sea)
  config.waves.seaState = 0.2
  rig.launch()
  rig.run(seconds, undefined, () => {
    rig.input.winch = rig.w.tow.rope.L < 80 ? 1 : 0
    rig.input.pitch = Math.max(-1, Math.min(1, 0.3 * (alt - rig.g.altitude) - 0.35 * rig.g.climb))
  })
  expect(rig.w.game.state).toBe('TOWED')
  rig.input.winch = 0
  rig.input.pitch = 0
  return rig
}

describe('diving at full speed is not a wipeout', () => {
  for (const [name, s, down] of [['S', -1, 0], ['Down', 0, -1], ['S + Down', -1, -1]] as const) {
    for (const alt of [3, 8, 15, 25]) {
      it(`${name} from ${alt} m`, () => {
        const rig = cruise(alt)
        rig.input.pitch = s
        rig.input.depthCmd = down
        let deepest = 0
        rig.run(8, undefined, () => (deepest = Math.min(deepest, rig.g.body.pos.y)))
        expect(rig.g.crashReason).toBe('')
        expect(rig.w.game.state).toBe('TOWED')
        if (s) expect(deepest).toBeLessThan(-2)
      })
    }
  }

  it('the rider slides along the bed, stays above it, and flies again', () => {
    const rig = cruise(8)
    rig.input.pitch = -1
    rig.input.depthCmd = -1
    let touched = 0
    let gap = Infinity
    rig.run(12, undefined, () => {
      const p = rig.g.body.pos
      const h = p.y - MAPS.sea.groundHeightAt(p.x, p.z)
      gap = Math.min(gap, h)
      if (h < 0.7) touched++
    })
    expect(touched).toBeGreaterThan(5)
    expect(gap).toBeGreaterThan(0.2)
    expect(rig.w.game.state).toBe('TOWED')
    rig.input.pitch = 1
    rig.input.depthCmd = 1
    const up = rig.run(25, () => rig.g.altitude > 4 && rig.w.rider.dive < 0.05)
    expect(rig.g.crashReason).toBe('')
    expect(up).toBe(true)
  })
})
