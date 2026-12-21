import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Vector3 } from 'three'
import { config } from '../../game/config'
import { Collision, makeHit } from '../collide'
import { ARCH, BRIDGE, fjord, fjordCentreX } from '../maps/fjord'
import { seabed, seaFloorHeight, setActiveGround } from '../seabed'
import { World } from '../world'

vi.setConfig({ testTimeout: 60000 })

let savedSea = 0
let savedClearance = 0
beforeEach(() => {
  savedSea = config.waves.seaState
  savedClearance = seabed.clearance
  config.waves.seaState = 0
})
afterEach(() => {
  config.waves.seaState = savedSea
  seabed.clearance = savedClearance
})
afterAll(() => setActiveGround(seaFloorHeight))

const col = new Collision()
col.setMap(fjord)
const hit = makeHit()
const p = new Vector3()
const R = 0.5

describe('fjord', () => {
  it('spawns in deep water with clearance', () => {
    const s = fjord.spawn
    expect(fjord.groundHeightAt(s.x, s.z)).toBeLessThan(-40)
    expect(col.sphere(p.set(s.x, 0, s.z), 6, hit)).toBe(false)
  })

  it('the fjord centreline at the surface is not inside any collider', () => {
    for (let z = 300; z > -1280; z -= 5) {
      const x = fjordCentreX(z)
      expect(fjord.groundHeightAt(x, z)).toBeLessThan(-30)
      expect(col.sphere(p.set(x, 0.5, z), 0.5, hit)).toBe(false)
    }
  })

  it('the terrain rises to cliffs of 250+ m and the mesh stays small', () => {
    let max = 0
    for (let x = -600; x < 600; x += 10) max = Math.max(max, fjord.groundHeightAt(x, -500))
    expect(max).toBeGreaterThan(240)
    const b = fjord.bounds
    const step = fjord.terrainStep!
    const tris = Math.ceil((b.maxX - b.minX) / step) * Math.ceil((b.maxZ - b.minZ) / step) * 2
    expect(tris).toBeLessThan(150000)
  })

  it('under the bridge deck passes at 30 m, hits at deck height', () => {
    const z = BRIDGE.z
    expect(col.sphere(p.set(BRIDGE.cx, 30, z), R, hit)).toBe(false)
    expect(col.sphere(p.set(BRIDGE.cx + 20, 30, z + 3), R, hit)).toBe(false)
    expect(col.sphere(p.set(BRIDGE.cx, BRIDGE.deckY, z), R, hit)).toBe(true)
    // between deck and cables
    expect(col.sphere(p.set(BRIDGE.cx, 58, z), R, hit)).toBe(false)
    // the tower
    expect(col.sphere(p.set(BRIDGE.cx + BRIDGE.towerDx, 80, z), R, hit)).toBe(true)
  })

  it('flies through the arch opening, hits a leg', () => {
    expect(col.sphere(p.set(ARCH.cx, 20, ARCH.z), R, hit)).toBe(false)
    expect(col.sphere(p.set(ARCH.cx + 10, 38, ARCH.z), R, hit)).toBe(false)
    expect(col.sphere(p.set(ARCH.cx + ARCH.legDx, 20, ARCH.z), R, hit)).toBe(true)
    expect(col.sphere(p.set(ARCH.cx, ARCH.lintelY + 5, ARCH.z), R, hit)).toBe(true)
  })

  it('throttling the boat 20 s with no steering does not throw', () => {
    const w = new World()
    w.setMapDef(fjord)
    w.game.input.leverDir = 1
    expect(() => {
      for (let i = 0; i < 60 * 20; i++) w.step(1 / 60)
    }).not.toThrow()
    expect(Number.isFinite(w.towboat.body.pos.x + w.towboat.body.pos.z)).toBe(true)
  })
})
