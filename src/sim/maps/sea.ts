import { seaFloorHeight } from '../seabed'
import type { MapDef } from './types'

/** Open Sea: today's world, unchanged (buoys, far islands, rolling seabed). */
export const sea: MapDef = {
  id: 'sea',
  name: 'Open Sea',
  spawn: { x: 0, z: 0, yaw: 0 },
  groundHeightAt: seaFloorHeight,
  bounds: { minX: -1000, maxX: 1000, minZ: -1000, maxZ: 1000 },
  colliders: [],
  openSea: true,
  gates: [],
}
