import type { Vector3 } from 'three'

/** One-shot effect requests from the game loop to the render-side particle systems (consumed by WaterFx). */
export const fx = {
  /** pending splash burst (particles) and where */
  burstCount: 0,
  x: 0,
  y: 0,
  z: 0,
  vx: 0,
  vz: 0,
  crash(x: number, y: number, z: number, vel: Vector3) {
    this.burstCount = 160
    this.x = x
    this.y = y
    this.z = z
    this.vx = vel.x
    this.vz = vel.z
  },
}
