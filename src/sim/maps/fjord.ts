import { channelTerrain } from './channel'
import type { MapDef } from './types'

// STUB (stage M0/M1): a deep 80 m channel heading -Z between steep walls, with a bridge deck and two towers.
// The real Fjord replaces this file's content in stage M4.
const path = [
  { x: 0, z: 100 },
  { x: 0, z: -400 },
  { x: -40, z: -800 },
]
const ground = channelTerrain({ path, width: 80, bedY: -80, bankY: 30, slope: 24, bankRise: 1.6, riseRange: 160, noise: 3 })

export const fjord: MapDef = {
  id: 'fjord',
  name: 'Fjord (Norway)',
  spawn: { x: 0, z: 0, yaw: 0 },
  groundHeightAt: ground,
  bounds: { minX: -420, maxX: 420, minZ: -900, maxZ: 180 },
  terrainStep: 5,
  colliders: [
    // suspension bridge stand-in: deck 50 m up, a tower on each side
    { kind: 'box', cx: 0, cy: 50, cz: -300, hx: 70, hy: 1, hz: 4, yaw: 0 },
    { kind: 'cyl', x: -46, z: -300, r: 3, y0: -20, y1: 110 },
    { kind: 'cyl', x: 46, z: -300, r: 3, y0: -20, y1: 110 },
  ],
  env: { fogColor: '#b4c3d0', zenithColor: '#5d7fa6', deepColor: '#0b2d44', shallowColor: '#2c6a7c', seaState: 0.05, fogDensity: 0.0038, sunElevationDeg: 24 },
  palette: { bed: '#3d4a52', shore: '#6c6e68', land: '#59705a', rock: '#7a7d80' },
  openSea: false,
  gates: [],
}
