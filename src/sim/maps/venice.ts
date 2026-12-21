import { channelTerrain } from './channel'
import type { MapDef } from './types'

// STUB (stage M0/M1): a gently curved 40 m canal heading -Z with land banks, a low bridge deck and two piers.
// The real Canal City (docs/MAPS_PLAN.md section 1) replaces this file's content in stage M2.
const path = [
  { x: 0, z: 80 },
  { x: 0, z: -150 },
  { x: 30, z: -350 },
  { x: 30, z: -550 },
  { x: -10, z: -750 },
]
const ground = channelTerrain({ path, width: 40, bedY: -7, bankY: 3, slope: 5, noise: 0.3 })

export const venice: MapDef = {
  id: 'venice',
  name: 'Canal City (Italy)',
  spawn: { x: 0, z: 0, yaw: 0 },
  groundHeightAt: ground,
  bounds: { minX: -250, maxX: 280, minZ: -820, maxZ: 120 },
  terrainStep: 3,
  colliders: [
    // low stone bridge: deck underside 4 m above the water, two piers down to the bed
    { kind: 'box', cx: 3, cy: 4.6, cz: -250, hx: 28, hy: 0.6, hz: 4, yaw: 0 },
    { kind: 'cyl', x: -14, z: -250, r: 1.3, y0: -8, y1: 4 },
    { kind: 'cyl', x: 20, z: -250, r: 1.3, y0: -8, y1: 4 },
  ],
  env: { fogColor: '#e4d2b8', zenithColor: '#7ea7d8', deepColor: '#2a5a54', shallowColor: '#5f9a82', seaState: 0.04, fogDensity: 0.0032 },
  palette: { bed: '#6e6a52', shore: '#b9a98a', land: '#c8a27a', rock: '#8a7b6a' },
  openSea: false,
  gates: [],
}
