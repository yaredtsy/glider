import { afterAll, describe, expect, it, vi } from 'vitest'
import { Vector3 } from 'three'
import { Collision, makeHit } from '../collide'
import { amazon, AMAZON_MAIN, AMAZON_TRIB } from '../maps/amazon'
import { seaFloorHeight, setActiveGround } from '../seabed'
import { World } from '../world'

vi.setConfig({ testTimeout: 60000 })
afterAll(() => setActiveGround(seaFloorHeight))

const col = new Collision()
col.setMap(amazon)
const hit = makeHit()
const P = new Vector3()

function polyline(path: { x: number; z: number }[], step = 10) {
  const out: { x: number; z: number }[] = []
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]
    const b = path[i + 1]
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step)
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n })
  }
  return out
}
const FALL = { x: -260, z: -400 }

describe('amazon map', () => {
  it('has a bounded number of colliders and deep water', () => {
    expect(amazon.colliders.length).toBeLessThan(450)
    expect(amazon.groundHeightAt(0, 0)).toBeLessThan(-14)
    expect(amazon.groundHeightAt(AMAZON_TRIB[3].x, AMAZON_TRIB[3].z)).toBeLessThan(-8)
    expect(amazon.groundHeightAt(AMAZON_TRIB[3].x, AMAZON_TRIB[3].z)).toBeGreaterThanOrEqual(-10)
  })

  it('spawns in water with clearance', () => {
    const w = new World()
    w.setMapDef(amazon)
    const b = w.towboat.body.pos
    expect(amazon.groundHeightAt(b.x, b.z)).toBeLessThan(-10)
    expect(Math.abs(b.y)).toBeLessThan(2)
  })

  it('the river and tributary centrelines are free of colliders (tributary: below the trunk)', () => {
    for (const p of polyline(AMAZON_MAIN)) {
      if (p.z > 300 || p.z < -1300) continue
      for (const y of [0.3, -5]) expect(col.sphere(P.set(p.x, y, p.z), 0.5, hit), `main ${p.x},${p.z},${y}`).toBe(false)
    }
    for (const p of polyline(AMAZON_TRIB, 5)) {
      expect(col.sphere(P.set(p.x, -4, p.z), 0.5, hit), `trib deep ${p.x},${p.z}`).toBe(false)
      if (Math.hypot(p.x - FALL.x, p.z - FALL.z) > 6) expect(col.sphere(P.set(p.x, 0.3, p.z), 0.5, hit), `trib ${p.x},${p.z}`).toBe(false)
    }
  })

  it('the fallen trunk blocks the surface but not 5 m deeper', () => {
    expect(col.sphere(P.set(FALL.x, 0, FALL.z), 0.5, hit)).toBe(true)
    expect(col.sphere(P.set(FALL.x, -5, FALL.z), 0.5, hit)).toBe(false)
  })

  it('throttling the boat 20 s does not throw', () => {
    const w = new World()
    w.setMapDef(amazon)
    w.game.input.leverDir = 1
    for (let i = 0; i < 1200; i++) w.step(1 / 60)
    const p = w.towboat.body.pos
    expect(Number.isFinite(p.x + p.y + p.z)).toBe(true)
  })
})
