import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Vector3 } from 'three'
import { config } from '../../game/config'
import { collideGlider, Collision, ColliderGrid, makeHit } from '../collide'
import { channelTerrain } from '../maps/channel'
import type { Collider, MapDef } from '../maps/types'
import { seabed, seaFloorHeight, setActiveGround } from '../seabed'
import { World } from '../world'

vi.setConfig({ testTimeout: 60000 })
const DT = 1 / 60

// a synthetic map: a straight 40 m channel (bed -12) between banks at +3 m, heading -Z
const ground = channelTerrain({ path: [{ x: 0, z: 200 }, { x: 0, z: -900 }], width: 40, bedY: -12, bankY: 3, slope: 4 })
const WALL_Z = -120
const colliders: Collider[] = [
  // a solid wall across the channel, from the bed to 14 m
  { kind: 'box', cx: 0, cy: 0, cz: WALL_Z, hx: 40, hy: 14, hz: 1, yaw: 0 },
  // a low slab (8..12 m) the glider can hit, and a high slab (38..42 m) it flies under
  { kind: 'box', cx: 0, cy: 10, cz: -400, hx: 30, hy: 2, hz: 3, yaw: 0 },
  { kind: 'box', cx: 0, cy: 40, cz: -600, hx: 30, hy: 2, hz: 3, yaw: 0 },
  // a pole and a fallen trunk
  { kind: 'cyl', x: 10, z: -700, r: 0.5, y0: -12, y1: 8 },
  { kind: 'capsule', ax: -20, ay: 3, az: -800, bx: 20, by: 3, bz: -800, r: 0.5 },
]
function testMap(yaw = 0): MapDef {
  return {
    id: 'venice',
    name: 'test',
    spawn: { x: 0, z: 0, yaw },
    groundHeightAt: ground,
    bounds: { minX: -100, maxX: 100, minZ: -900, maxZ: 200 },
    colliders,
    openSea: false,
    gates: [],
  }
}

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

function make(yaw = 0) {
  const w = new World()
  w.setMapDef(testMap(yaw))
  return w
}

describe('collision primitives', () => {
  const col = new Collision()
  col.setMap(testMap())
  const hit = makeHit()
  const p = new Vector3()

  it('sphere vs box: outside hit, clear, and inside', () => {
    expect(col.sphere(p.set(0, 0, WALL_Z + 1.3), 0.5, hit)).toBe(true)
    expect(hit.depth).toBeCloseTo(0.2, 5)
    expect(hit.n.z).toBeCloseTo(1, 5)
    expect(col.sphere(p.set(0, 0, WALL_Z + 2), 0.5, hit)).toBe(false)
    expect(col.sphere(p.set(0, 0, WALL_Z + 0.3), 0.5, hit)).toBe(true) // centre inside: leaves through the near face
    expect(hit.n.z).toBeCloseTo(1, 5)
  })
  it('sphere vs cylinder, capsule and the bed', () => {
    expect(col.sphere(p.set(10.7, 0, -700), 0.5, hit)).toBe(true)
    expect(hit.n.x).toBeCloseTo(1, 5)
    expect(col.sphere(p.set(10, 8.4, -700), 0.5, hit)).toBe(true) // over the pole's cap
    expect(hit.n.y).toBeCloseTo(1, 5)
    expect(col.sphere(p.set(0, 3.6, -800), 0.3, hit)).toBe(true)
    expect(col.sphere(p.set(0, 5, -800), 0.3, hit)).toBe(false)
    expect(col.sphere(p.set(0, -11.8, 0), 0.5, hit)).toBe(true) // the bed at -12
    expect(hit.n.y).toBeGreaterThan(0.9)
    expect(col.sphere(p.set(0, -5, 0), 0.5, hit)).toBe(false)
  })
  it('a bank above the waterline is a wall: horizontal normal pointing at the water', () => {
    // right bank (x > 0): ground is above the waterline from x ~ 22 on
    expect(col.sphere(p.set(23.5, 0, 0), 0.25, hit)).toBe(true)
    expect(hit.n.y).toBeCloseTo(0, 5)
    expect(hit.n.x).toBeLessThan(-0.9)
  })
  it('grid: far cells are empty, the wall cell lists the wall', () => {
    const g = new ColliderGrid(colliders, testMap().bounds)
    g.find(0, 150)
    expect(g.hi - g.lo).toBe(0)
    g.find(0, WALL_Z)
    expect(g.hi - g.lo).toBeGreaterThan(0)
  })
})

describe('boat', () => {
  it('driven at a full-width wall at full throttle stops and does not pass', () => {
    const w = make()
    w.game.input.leverDir = 1
    let vMax = 0
    let zMin = 0
    let crashed = false
    for (let i = 0; i < 60 * 30; i++) {
      w.step(DT)
      w.game.input.action = false
      const b = w.towboat
      vMax = Math.max(vMax, b.speed)
      zMin = Math.min(zMin, b.body.pos.z)
      if (w.game.state === 'CRASHED') crashed = true
    }
    expect(vMax).toBeGreaterThan(15) // it really hit at speed
    expect(zMin).toBeGreaterThan(WALL_Z) // the centre never got to the wall's middle
    expect(w.towboat.body.pos.z - config.towboat.length / 2).toBeGreaterThan(WALL_Z - 0.5) // the bow stayed on the near side
    expect(w.towboat.body.pos.z).toBeLessThan(0)
    expect(Math.abs(w.towboat.forwardSpeed)).toBeLessThan(3) // pinned against it
    expect(crashed).toBe(false) // the boat is unmanned: a hit is a bump
    expect(Number.isFinite(w.towboat.body.pos.x + w.towboat.body.vel.y)).toBe(true)
  })

  it('bounces a little: the bow leaves the wall after a fast hit when the throttle is released', () => {
    const w = make()
    w.game.input.leverDir = 1
    for (let i = 0; i < 60 * 20; i++) {
      w.step(DT)
      if (w.towboat.body.pos.z < WALL_Z + 8) break
    }
    w.game.input.leverDir = 0
    let backward = false
    for (let i = 0; i < 60 * 3; i++) {
      w.step(DT)
      if (w.towboat.body.vel.z > 0.05) backward = true
    }
    expect(backward).toBe(true)
  })

  it('stuck nose-first on a wall: reverse (Left Shift) backs it off', () => {
    const w = make()
    w.game.input.leverDir = 1
    for (let i = 0; i < 60 * 25; i++) w.step(DT)
    const stuck = w.towboat.body.pos.clone()
    expect(stuck.z).toBeLessThan(WALL_Z + 10) // pinned at the wall (it swings side-on after the hit)
    w.game.input.leverDir = -1
    for (let i = 0; i < 60 * 8; i++) w.step(DT)
    expect(w.towboat.body.pos.distanceTo(stuck)).toBeGreaterThan(8) // reverse moves it out of the pin
    expect(Math.abs(w.towboat.forwardSpeed)).toBeGreaterThan(3)
  })

  it('stuck nose-first on a bank: reverse backs it into open water', () => {
    const w = make(-Math.PI / 2)
    w.game.input.leverDir = 1
    for (let i = 0; i < 60 * 25; i++) w.step(DT)
    const stuck = w.towboat.body.pos.clone()
    w.game.input.leverDir = -1
    for (let i = 0; i < 60 * 8; i++) w.step(DT)
    expect(w.towboat.body.pos.distanceTo(stuck)).toBeGreaterThan(8)
    expect(Math.abs(w.towboat.forwardSpeed)).toBeGreaterThan(3)
  })

  it('cannot leave the channel onto the banks (spawned heading at the bank, full throttle)', () => {
    const w = make(-Math.PI / 2) // heading +X, 22 m from the right bank
    w.game.input.leverDir = 1
    let xMax = -Infinity
    let yMax = -Infinity
    let landCentre = false
    for (let i = 0; i < 60 * 25; i++) {
      w.step(DT)
      const p = w.towboat.body.pos
      xMax = Math.max(xMax, p.x)
      yMax = Math.max(yMax, p.y)
      if (ground(p.x, p.z) > 0) landCentre = true
    }
    expect(xMax).toBeGreaterThan(10) // it did drive at the bank
    expect(landCentre).toBe(false)
    expect(xMax).toBeLessThan(24)
    expect(yMax).toBeLessThan(1.5) // and did not ride up onto it
  })

  it('under water the hull stays above the bed even with the pilot soft floor disabled', () => {
    seabed.clearance = -20
    const w = make()
    w.game.input.leverDir = 1
    w.game.input.depthCmd = -1 // dive
    let minGap = Infinity
    let maxDepth = 0
    for (let i = 0; i < 60 * 40; i++) {
      w.step(DT)
      const b = w.towboat
      maxDepth = Math.max(maxDepth, b.depth)
      const gap = b.body.pos.y + config.towboat.bottomY - ground(b.body.pos.x, b.body.pos.z)
      minGap = Math.min(minGap, gap)
    }
    expect(maxDepth).toBeGreaterThan(5) // it really went down
    expect(minGap).toBeGreaterThan(-0.6)
  })
})

describe('glider', () => {
  /** a glider flying straight along -Z at height y from z0, 25 m/s, moved kinematically (collideGlider is the unit under test) */
  function fly(y: number, z0: number, x = 0) {
    const w = make()
    const g = w.tow.glider
    g.active = true
    g.crashed = false
    g.crashReason = ''
    g.kinematic = false
    w.rider.fold = 1
    w.rider.dive = 0
    g.body.quat.identity()
    g.body.pos.set(x, y, z0)
    for (let i = 0; i < 60 * 8; i++) {
      g.body.pos.z -= 25 * DT
      if (collideGlider(w.collision, g)) break
    }
    return g
  }
  it('flown into a box: crashes with reason "obstacle"', () => {
    const g = fly(10, -380)
    expect(g.crashed).toBe(true)
    expect(g.crashReason).toBe('obstacle')
    expect(g.body.pos.z).toBeGreaterThan(-400) // stopped at the near face (z = -397 minus the rider radius)
  })
  it('flown under a high box: no crash', () => {
    const g = fly(10, -580)
    expect(g.crashed).toBe(false)
  })
  it('a wingtip alone hits a box the body misses', () => {
    // the slab spans x -30..30; fly at the pole line (x = 10, pole at z = -700, r 0.5): body 0.5 + pole 0.5 = 1.0 wide, tip at 10 + 1.3
    const hitBody = fly(0, -680, 10)
    expect(hitBody.crashed).toBe(true)
    const tip = fly(0, -680, 11.6) // body 1.6 m off the pole axis (clear: 1.0), the right... left tip at 11.6 - 1.3 = 10.3 is inside 1.1
    expect(tip.crashed).toBe(true)
    const clear = fly(0, -680, 13.5) // body 3.5 m off, left tip 2.2 m off
    expect(clear.crashed).toBe(false)
  })
  it('the same world step crashes the game flow when the glider is on the line and hits (integrated)', () => {
    const w = make()
    const g = w.tow.glider
    g.active = true
    g.body.pos.set(0, 0, WALL_Z + 1) // inside the wall
    w.step(DT)
    expect(g.crashed).toBe(true)
    expect(g.crashReason).toBe('obstacle')
  })
})

describe('sea map', () => {
  it('has no colliders and the seabed is out of reach', () => {
    const w = new World()
    expect(w.map.id).toBe('sea')
    expect(w.map.colliders.length).toBe(0)
    const hit = makeHit()
    expect(w.collision.sphere(new Vector3(0, -3, 0), 1, hit)).toBe(false)
  })
})
