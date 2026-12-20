import { Vector3 } from 'three'
import type { RigidBody } from './rigidBody'
import { heightAt, waterVelocityAt } from './waves'

export interface BuoyancyParams {
  /** spring stiffness per point (N/m) */
  k: number
  /** vertical damping per point (N s/m) vs water velocity */
  dampingVertical: number
  /** horizontal damping per point (N s/m) vs water velocity */
  dampingHorizontal: number
  /** spring depth clamp (m) */
  maxDepth: number
}

const _p = new Vector3()
const _v = new Vector3()
const _w = new Vector3()
const _f = new Vector3()
const _up = new Vector3()
const _wv = { x: 0, y: 0, z: 0 }

/** Point-sample buoyancy. Forces are applied at each submerged point so roll/pitch emerge. */
export function applyBuoyancy(
  body: RigidBody,
  localPoints: readonly Vector3[],
  params: BuoyancyParams,
  t: number,
  /** surface height at (x, z); defaults to the exact wave height */
  surface: (x: number, z: number, t: number) => number = heightAt,
  /** the spring force is applied this far (m) above each sample point along the body's up axis. A fully submerged hull
   *  has its centre of buoyancy at the volume centre, not at the hull bottom where the samples sit (0 = unchanged) */
  raise = 0,
): void {
  for (let i = 0; i < localPoints.length; i++) {
    body.localToWorld(localPoints[i], _p)
    const depth = surface(_p.x, _p.z, t) - _p.y
    if (depth <= 0) continue
    waterVelocityAt(_p.x, _p.z, t, _wv)
    body.pointVelocity(_p, _v)
    _w.set(_v.x - _wv.x, _v.y - _wv.y, _v.z - _wv.z)
    let fy = params.k * Math.min(depth, params.maxDepth) - params.dampingVertical * _w.y
    if (fy < 0) fy = 0 // water never pulls the hull down
    _f.set(-params.dampingHorizontal * _w.x, fy, -params.dampingHorizontal * _w.z)
    if (raise !== 0) {
      _up.set(0, raise, 0).applyQuaternion(body.quat)
      _p.add(_up)
    }
    body.addForceAtPoint(_f, _p)
  }
}

/** 4 x 2 grid of sample points in the bottom plane of a hull (y = bottomY). */
export function hullPoints(width: number, length: number, bottomY: number): Vector3[] {
  const pts: Vector3[] = []
  for (const x of [-width / 2, width / 2]) {
    for (const z of [-length / 2, -length / 6, length / 6, length / 2]) pts.push(new Vector3(x, bottomY, z))
  }
  return pts
}

/** Derive per-point params so the body rests at `draft` meters with damping ratio `zeta` of the heave mode. */
export function buoyancyParamsFor(
  mass: number,
  numPoints: number,
  cfg: { draft: number; maxDepth: number; dampingRatio: number; horizontalDampingFactor: number },
  gravity: number,
  out: BuoyancyParams = { k: 0, dampingVertical: 0, dampingHorizontal: 0, maxDepth: 0 },
): BuoyancyParams {
  const k = (mass * gravity) / (numPoints * cfg.draft)
  const cTotal = cfg.dampingRatio * 2 * Math.sqrt(k * numPoints * mass)
  const cv = cTotal / numPoints
  out.k = k
  out.dampingVertical = cv
  out.dampingHorizontal = cv * cfg.horizontalDampingFactor
  out.maxDepth = cfg.maxDepth
  return out
}
