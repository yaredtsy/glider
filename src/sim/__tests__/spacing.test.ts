import { afterAll, describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { MAPS } from '../maps'
import { Route } from '../maps/route'
import { MIN_FIRST, SAFETY, spacing } from '../maps/spacing'
import type { MapId } from '../maps/types'
import { seaFloorHeight, setActiveGround } from '../seabed'

afterAll(() => setActiveGround(seaFloorHeight))
const IDS: MapId[] = ['venice', 'amazon', 'fjord']
const DEBUG = !!(globalThis as any).process?.env?.SPACING

describe('gate layout', () => {
  for (const id of IDS) {
    const map = MAPS[id]
    const route = new Route(map.route!)
    const spawnS = route.project(map.spawn.x, map.spawn.z)
    const req = spacing(map.gates, route, spawnS)

    it(`${id}: spacing along the route (measured transition distances x ${SAFETY})`, () => {
      if (DEBUG) console.log(id, 'route', route.len.toFixed(0), 'spawn s', spawnS.toFixed(0), '\n' + req.map((r) => `  ${r.index} ${map.gates[r.index].kind} y=${map.gates[r.index].y.toFixed(1)} d=${(r.s - spawnS).toFixed(0)} have=${r.have} need=${r.need} (${r.why})`).join('\n'))
      expect(map.gates.length).toBeGreaterThanOrEqual(5)
      expect(map.gates.length).toBeLessThanOrEqual(8)
      expect(req[0].s - spawnS, 'first gate from the spawn').toBeGreaterThanOrEqual(MIN_FIRST)
      expect(map.gates[0].kind).toBe('boat')
      for (const r of req) expect(r.have, `gate ${r.index} (${map.gates[r.index].kind}): ${r.why}`).toBeGreaterThanOrEqual(r.need)
      expect(req[req.length - 1].s, 'last gate on the route').toBeLessThanOrEqual(route.len)
    })

    it(`${id}: every gate points along the route toward the next gate (dot > 0.5)`, () => {
      map.gates.forEach((g, i) => {
        const fx = -Math.sin(g.yaw)
        const fz = -Math.cos(g.yaw)
        const t = route.at(req[i].s)
        expect(fx * t.tx + fz * t.tz, `gate ${i} vs the route tangent`).toBeGreaterThan(0.9)
        if (i + 1 < map.gates.length) {
          const n = map.gates[i + 1]
          const dx = n.x - g.x
          const dz = n.z - g.z
          const l = Math.hypot(dx, dz)
          expect((fx * dx + fz * dz) / l, `gate ${i} toward gate ${i + 1}`).toBeGreaterThan(0.5)
        }
      })
    })
  }
})
void Vector3
