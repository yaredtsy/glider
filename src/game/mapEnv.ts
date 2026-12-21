import { uwConfig } from '../render/underwaterConfig'
import type { MapDef, MapEnv } from '../sim/maps/types'
import { config } from './config'

type Key = Exclude<keyof MapEnv, 'underwaterFog'>
type UwKey = keyof NonNullable<MapEnv['underwaterFog']>

/** where each MapEnv field lives (config / uwConfig) */
const FIELDS: { [K in Key]-?: { get: () => NonNullable<MapEnv[K]>; set: (v: NonNullable<MapEnv[K]>) => void } } = {
  seaState: { get: () => config.waves.seaState, set: (v) => (config.waves.seaState = v) },
  fogColor: { get: () => config.environment.fogColor, set: (v) => (config.environment.fogColor = v) },
  fogDensity: { get: () => config.environment.fogDensity, set: (v) => (config.environment.fogDensity = v) },
  zenithColor: { get: () => config.sky.zenithColor, set: (v) => (config.sky.zenithColor = v) },
  deepColor: { get: () => config.ocean.deepColor, set: (v) => (config.ocean.deepColor = v) },
  shallowColor: { get: () => config.ocean.shallowColor, set: (v) => (config.ocean.shallowColor = v) },
  sunElevationDeg: { get: () => config.environment.sunElevationDeg, set: (v) => (config.environment.sunElevationDeg = v) },
  sunAzimuthDeg: { get: () => config.environment.sunAzimuthDeg, set: (v) => (config.environment.sunAzimuthDeg = v) },
}
const UW_FIELDS: Record<UwKey, 'fogShallow' | 'fogDeep' | 'densityShallow' | 'densityDeep'> = {
  shallow: 'fogShallow',
  deep: 'fogDeep',
  densityShallow: 'densityShallow',
  densityDeep: 'densityDeep',
}

let defaults: { [K in Key]?: MapEnv[K] } | null = null
let uwDefaults: Record<string, string | number> | null = null

/**
 * Apply `map.env` over the config. The config defaults are captured once (on the first call), and every call starts from
 * them, so switching back to a map without (some of) these fields restores the defaults.
 */
export function applyMapEnv(map: MapDef) {
  if (!defaults) {
    defaults = {}
    for (const k of Object.keys(FIELDS) as Key[]) (defaults as Record<string, unknown>)[k] = FIELDS[k].get()
    uwDefaults = {}
    for (const f of Object.values(UW_FIELDS)) uwDefaults[f] = uwConfig[f]
  }
  const env = map.env ?? {}
  for (const k of Object.keys(FIELDS) as Key[]) {
    const v = env[k] ?? defaults[k]
    ;(FIELDS[k].set as (v: unknown) => void)(v)
  }
  const uw = env.underwaterFog ?? {}
  for (const k of Object.keys(UW_FIELDS) as UwKey[]) {
    const f = UW_FIELDS[k]
    ;(uwConfig as Record<string, unknown>)[f] = uw[k] ?? uwDefaults![f]
  }
}
