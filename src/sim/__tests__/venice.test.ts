import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Vector3 } from 'three'
import { config } from '../../game/config'
import { Collision, makeHit } from '../collide'
import { seabed, seaFloorHeight, setActiveGround } from '../seabed'
import { venice, veniceBridges, veniceGrandPath, veniceParts } from '../maps/venice'
import { buildTerrainGeometry } from '../../render/maps/Terrain'
import { World } from '../world'

vi.setConfig({ testTimeout: 60000 })

let savedSea = 0
beforeEach(() => {
  savedSea = config.waves.seaState
  config.waves.seaState = 0
})
afterEach(() => {
  config.waves.seaState = savedSea
})
afterAll(() => setActiveGround(seaFloorHeight))

const col = new Collision()
col.setMap(venice)
const hit = makeHit()
const p = new Vector3()

describe('venice map', () => {
  it('has a sane amount of data', () => {
    expect(venice.colliders.length).toBeGreaterThan(200)
    expect(venice.colliders.length).toBeLessThan(2500)
    expect(veniceParts.length).toBe(venice.colliders.length)
    const tris = (venice.bounds.maxX - venice.bounds.minX) / (venice.terrainStep ?? 3)
    expect(tris).toBeGreaterThan(10)
    const g = buildTerrainGeometry(venice)
    expect(g.index!.count / 3).toBeLessThan(150000)
    g.dispose()
  })

  it('spawns in the lagoon with room to dive', () => {
    const { x, z } = venice.spawn
    expect(venice.groundHeightAt(x, z)).toBeLessThan(-seabed.clearance)
    p.set(x, 0, z)
    expect(col.sphere(p, 3, hit)).toBe(false)
  })

  it('the canal centreline is open water, deep, and free of colliders', () => {
    for (const q of veniceGrandPath) {
      expect(venice.groundHeightAt(q.x, q.z)).toBeLessThan(-10)
      for (const y of [-2, 0, 1.5]) {
        p.set(q.x, y, q.z)
        // under the low bridge the 1.5 m sphere is checked in the bridge test; here only the open water below 3 m
        if (veniceBridges.some((b) => Math.hypot(b.x - q.x, b.z - q.z) < 12)) continue
        expect(col.sphere(p, 1.5, hit)).toBe(false)
      }
    }
  })

  it('every bridge has open water under it at its stated clearance', () => {
    expect(veniceBridges.map((b) => b.clearance).sort((a, b) => a - b)).toEqual([4, 12])
    for (const b of veniceBridges) {
      for (let a = -6; a <= 6; a += 2) {
        for (const across of [-4, 0, 4]) {
          p.set(b.x + b.tx * a - b.tz * across, b.clearance - 1.6, b.z + b.tz * a + b.tx * across)
          expect(col.sphere(p, 1.5, hit)).toBe(false)
        }
      }
      // ... and the deck is there (just above the clearance)
      p.set(b.x, b.clearance + 0.6, b.z)
      expect(col.sphere(p, 0.3, hit)).toBe(true)
    }
  })

  it('a boat throttled down the canal from the spawn runs 20 s without throwing', () => {
    const w = new World()
    w.setMapDef(venice)
    w.game.input.leverDir = 1
    for (let i = 0; i < 60 * 20; i++) {
      w.step(1 / 60)
      w.game.input.action = false
    }
    const b = w.towboat.body.pos
    expect(Number.isFinite(b.x + b.y + b.z)).toBe(true)
    expect(b.z).toBeLessThan(-100)
  })
})
