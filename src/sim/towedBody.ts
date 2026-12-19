import type { Vector3 } from 'three'

/**
 * What the tow system needs from whatever is on the end of the rope (test kite, glider).
 * Forces that do not depend on the rope are computed once per 60 Hz step and held; the body is then
 * integrated at the rope substep rate with the rope force at its attachment point.
 */
export interface TowedBody {
  active: boolean
  /** world position of the rope attachment point (updated by `integrate`) */
  readonly attach: Vector3
  /** a point near the body centre, for dock / camera tests */
  readonly pos: Vector3
  /** snapshot the previous pose (render interpolation) at the start of the 60 Hz step */
  beginStep(): void
  computeForces(t: number, dt: number): void
  integrate(h: number, ropeForce: Vector3): void
  /** after the last substep of the 60 Hz step */
  finishStep(dt: number): void
}
