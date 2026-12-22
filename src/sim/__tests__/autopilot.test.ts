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

const DBG = !!(globalThis as any).process.env.DBG
describe('autopilot runs', () => {
  for (const id of ['venice', 'amazon', 'fjord'] as MapId[]) {
    it(id, () => {
      const map = MAPS[id]
      const rig = new Rig(map)
      rig.w.setMapDef(map)
      const ap = new Autopilot(rig, map)
      ap.ropeL = id === 'venice' ? 60 : 100
      let lastNext = 0
      let crashLogged = false
      const t0 = rig.w.time
      for (let i = 0; i < 60 * 150; i++) {
        ap.tick()
        rig.step()
        const gr = rig.w.gates
        if (gr.next !== lastNext) {
          console.log(`${id} gate ${gr.next - 1} (${map.gates[gr.next - 1].kind}) t=${(rig.w.time - t0).toFixed(1)} s=${ap.s.toFixed(0)} alt=${rig.g.altitude.toFixed(1)} missed=${gr.missed}`)
          lastNext = gr.next
        }
        if (DBG && i % 30 === 0) {
          const b = rig.boat.body.pos
          const gp = rig.g.body.pos
          console.log(`   t=${(i / 60).toFixed(1)} boat s=${ap.s.toFixed(0)} off=${ap.lateral(b.x, b.z).off.toFixed(1)} glider s=${ap.lateral(gp.x, gp.z).s.toFixed(0)} off=${ap.lateral(gp.x, gp.z).off.toFixed(1)} alt=${rig.g.altitude.toFixed(1)} steer=${rig.input.steer.toFixed(2)} depth=${rig.boat.depth.toFixed(1)} v=${rig.boat.speed.toFixed(0)} L=${rig.w.tow.rope.L.toFixed(0)}`)
        }
        if (i % 300 === 0) console.log(`  ${id} t=${(i / 60).toFixed(0)} s=${ap.s.toFixed(0)} alt=${rig.g.altitude.toFixed(1)} tgt=${ap.target()} v=${rig.boat.speed.toFixed(0)} ${rig.w.game.state} L=${rig.w.tow.rope.L.toFixed(0)} ${rig.g.crashReason}`)
        if (rig.w.game.state === 'CRASHED' && !crashLogged) {
          crashLogged = true
          const gp = rig.g.body.pos
          const l = ap.lateral(gp.x, gp.z)
          console.log(`${id} CRASH at glider s=${l.s.toFixed(0)} off=${l.off.toFixed(1)} alt=${rig.g.altitude.toFixed(1)} boat s=${ap.s.toFixed(0)}`)
        }
        if (gr.finished || rig.w.game.state === 'CRASHED') break
      }
      const gr = rig.w.gates
      console.log(id, 'result: next', gr.next, 'missed', gr.missed, 'finished', gr.finished, rig.w.game.state, rig.g.crashReason)
      expect(rig.w.game.state, 'no crash').toBe('TOWED')
      expect(gr.missed).toBe(0)
      expect(gr.finished, 'all gates passed in order').toBe(true)
    })
  }
})
