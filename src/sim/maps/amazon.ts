import { channelTerrain } from './channel'
import type { MapDef } from './types'

// STUB (stage M0/M1): a wide river heading -Z with jungle banks and a fallen trunk across the channel.
// The real Amazon River replaces this file's content in stage M3.
const path = [
  { x: 0, z: 100 },
  { x: -20, z: -200 },
  { x: 40, z: -450 },
  { x: 0, z: -700 },
  { x: -30, z: -900 },
]
const ground = channelTerrain({ path, width: 120, bedY: -9, bankY: 4, slope: 8, bankRise: 0.08, noise: 0.8 })

export const amazon: MapDef = {
  id: 'amazon',
  name: 'Amazon River',
  spawn: { x: 0, z: 0, yaw: 0 },
  groundHeightAt: ground,
  bounds: { minX: -320, maxX: 320, minZ: -960, maxZ: 160 },
  terrainStep: 4,
  colliders: [
    // a fallen trunk lying just above the water
    { kind: 'capsule', ax: -62, ay: 1.4, az: -300, bx: 62, by: 1.8, bz: -306, r: 1.1 },
    // a giant standing tree on the near bank
    { kind: 'cyl', x: 72, z: -120, r: 2.2, y0: 0, y1: 45 },
  ],
  env: { fogColor: '#a9b89a', zenithColor: '#6f9fba', deepColor: '#5a4a2c', shallowColor: '#8a7440', seaState: 0.02, fogDensity: 0.0042, underwaterFog: { shallow: '#6b5a2e', deep: '#2c240f', densityShallow: 0.14, densityDeep: 0.18 } },
  palette: { bed: '#6a5a3a', shore: '#7d6b45', land: '#3f6b32', rock: '#5b5240' },
  openSea: false,
  gates: [],
}
