import type { Vector3 } from 'three'
import { config } from '../game/config'

/** Unit vector pointing from the scene toward the sun. */
export function getSunDirection(out: Vector3): Vector3 {
  const el = (config.environment.sunElevationDeg * Math.PI) / 180
  const az = (config.environment.sunAzimuthDeg * Math.PI) / 180
  return out.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize()
}
