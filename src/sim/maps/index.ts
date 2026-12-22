import { amazon } from './amazon'
import { fjord } from './fjord'
import { sea } from './sea'
import type { MapDef, MapId } from './types'
import { venice } from './venice'

export type { Collider, Gate, MapBounds, MapDef, MapEnv, MapId, MapPalette } from './types'
export { channelTerrain } from './channel'

export const MAPS: Record<MapId, MapDef> = { sea, venice, amazon, fjord }
export const MAP_IDS: MapId[] = ['sea', 'venice', 'amazon', 'fjord']
export const getMap = (id: MapId): MapDef => MAPS[id]
export const isMapId = (s: string | null | undefined): s is MapId => !!s && s in MAPS
