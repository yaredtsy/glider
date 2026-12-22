import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { config } from '../../game/config'
import { channelTerrain } from '../maps/channel'
import type { Collider, MapDef } from '../maps/types'
import { seaFloorHeight, setActiveGround } from '../seabed'
import { World } from '../world'

vi.setConfig({ testTimeout: 60000 })
const DT = 1 / 60

const ground = channelTerrain({ path: [{ x: 0, z: 400 }, { x: 0, z: -1500 }], width: 300, bedY: -20, bankY: 3, slope: 6 })
const mapWith = (colliders: Collider[]): MapDef => ({
  id: 'venice',
  name: 'obstacle test',
  spawn: { x: 0, z: 0, yaw: 0 },
  groundHeightAt: ground,
  bounds: { minX: -400, maxX: 400, minZ: -1500, maxZ: 400 },
  colliders,
  openSea: false,
  gates: [],
})

let savedSea = 0
beforeEach(() => {
  savedSea = config.waves.seaState
  config.waves.seaState = 0
})
afterEach(() => {
  config.waves.seaState = savedSea
})
afterAll(() => setActiveGround(seaFloorHeight))

/** full throttle, launch, TOWED, then `settle` s of hands-off flight; returns the world */
function towed(colliders: Collider[], settle: number) {
  const w = new World()
  w.setMapDef(mapWith(colliders))
  w.game.input.leverDir = 1
  const step = () => {
    w.step(DT)
    w.game.input.action = false
  }
  for (let i = 0; i < 60 * 30 && w.towboat.speed <= config.game.launchSpeed + 0.5; i++) step()
  w.game.input.action = true
  step()
  for (let i = 0; i < 60 * 3 && w.game.state !== 'TOWED'; i++) step()
  expect(w.game.state).toBe('TOWED')
  for (let i = 0; i < settle * 60; i++) step()
  return { w, step }
}

describe('glider vs a box in its path (towed flight)', () => {
  // scout: where is the glider after the settle time? (the sim is deterministic: the same run repeats exactly)
  const scout = towed([], 8)
  const gp = scout.w.tow.glider.body.pos
  const boxAt = (dy: number): Collider[] => [{ kind: 'box', cx: gp.x, cy: gp.y + dy, cz: gp.z - 25, hx: 60, hy: 6, hz: 2, yaw: 0 }]

  it('a box at its altitude: crashes with reason obstacle and the game goes CRASHED', () => {
    const { w, step } = towed(boxAt(0), 8)
    expect(w.game.state).toBe('TOWED')
    for (let i = 0; i < 60 * 4 && w.game.state === 'TOWED'; i++) step()
    expect(w.game.state).toBe('CRASHED')
    expect(w.tow.glider.crashReason).toBe('obstacle')
  })

  it('the same box 20 m higher: no crash', () => {
    const { w, step } = towed(boxAt(20), 8)
    for (let i = 0; i < 60 * 4; i++) step()
    expect(w.game.state).toBe('TOWED')
    expect(w.tow.glider.crashed).toBe(false)
  })
})
