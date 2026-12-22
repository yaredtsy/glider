import type { Gate } from './types'

type P = { x: number; z: number }

/**
 * A map's route: the polyline the boat is expected to follow (channel centreline; through the arch, under the bridges).
 * `s` is the distance along it. Used to lay the gates out (`gate`), by the spacing tests and by the autopilot tests.
 * Pure data, runs at map load only except `project` (tests / autopilot).
 */
export class Route {
  readonly pts: P[]
  readonly cum: number[] = [0]
  constructor(pts: P[]) {
    this.pts = pts
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z))
  }
  get len() {
    return this.cum[this.cum.length - 1]
  }
  /** point and unit tangent at distance s (clamped) */
  at(s: number): { x: number; z: number; tx: number; tz: number } {
    s = Math.max(0, Math.min(this.len, s))
    let i = 1
    while (i < this.pts.length - 1 && this.cum[i] < s) i++
    const a = this.pts[i - 1]
    const b = this.pts[i]
    const seg = this.cum[i] - this.cum[i - 1] || 1
    const t = (s - this.cum[i - 1]) / seg
    const dx = b.x - a.x
    const dz = b.z - a.z
    const d = Math.hypot(dx, dz) || 1
    return { x: a.x + dx * t, z: a.z + dz * t, tx: dx / d, tz: dz / d }
  }
  /** distance along the route of the point nearest to (x, z); `from` / `to` limit the search window (m) */
  project(x: number, z: number, from = 0, to = Infinity): number {
    let best = from
    let bd = Infinity
    for (let i = 1; i < this.pts.length; i++) {
      if (this.cum[i] < from || this.cum[i - 1] > to) continue
      const a = this.pts[i - 1]
      const b = this.pts[i]
      const dx = b.x - a.x
      const dz = b.z - a.z
      const l2 = dx * dx + dz * dz || 1
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2))
      const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z)
      if (d < bd) {
        bd = d
        best = this.cum[i - 1] + t * Math.sqrt(l2)
      }
    }
    return best
  }
  /** a gate across the route at s; its pass direction follows the route (averaged over +-12 m, so a kink in the route is fine) */
  gate(s: number, kind: Gate['kind'], y: number, w: number, h: number): Gate {
    const p = this.at(s)
    const a = this.at(s - 12)
    const b = this.at(s + 12)
    const tx = b.x - a.x
    const tz = b.z - a.z
    return { x: p.x, y, z: p.z, yaw: Math.atan2(-tx, -tz), w, h, kind }
  }
}
