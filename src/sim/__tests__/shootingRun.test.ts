import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { config } from '../../game/config'
import { MAPS } from '../maps'
import type { MapId } from '../maps/types'
import { seaFloorHeight, setActiveGround } from '../seabed'
import { Autopilot } from './autopilot'
import { Rig } from './flightRig'

vi.setConfig({ testTimeout: 300000 })
let saved = 0
beforeEach(() => {
  saved = config.waves.seaState
  config.waves.seaState = 0
})
afterEach(() => {
  config.waves.seaState = saved
})
afterAll(() => setActiveGround(seaFloorHeight))

/** a normal gate run with the fire key held: most air targets are in reach of the real flight path */
describe('targets on a normal run', () => {
  for (const id of ['venice', 'amazon', 'fjord'] as MapId[]) {
    it(id, () => {
      const map = MAPS[id]
      const rig = new Rig(map)
      rig.w.setMapDef(map)
      const ap = new Autopilot(rig, map)
      ap.ropeL = id === 'venice' ? 60 : 100
      const sh = rig.w.shooter
      for (let i = 0; i < 60 * 150; i++) {
        ap.tick()
        rig.input.fire = true
        rig.step()
        if (rig.w.gates.finished || rig.w.game.state === 'CRASHED') break
      }
      console.log(id, `air ${sh.airDown}/${sh.airTotal} water ${sh.waterDown}/${sh.waterTotal} shots ${sh.shots}`, sh.targets.map((t) => `${t.kind[0]}${t.y0.toFixed(0)}${t.alive ? '-' : '+'}`).join(' '))
      expect(rig.w.gates.finished).toBe(true)
      expect(sh.airDown).toBeGreaterThanOrEqual(4)
      // no aiming here, so the run must not clear the map by itself: the under-water ones need aiming or a dive
      expect(sh.airDown + sh.waterDown).toBeLessThan(12)
    })
  }
})
