import type { Vector3 } from 'three'
import { config } from '../game/config'
import type { Gate } from './maps/types'

/** a segment longer than this in one step is a teleport (reset / dock), not a crossing */
const MAX_SEGMENT = 40

/** the parts of a glider the run needs (kept structural so the module stays free of sim imports) */
export interface GateGlider {
  active: boolean
  crashed: boolean
  body: { pos: Vector3 }
  /** the rope mount on the rider (world space); a fly gate also counts when this point passes through */
  attach?: Vector3
}

/**
 * A timed run through the active map's gates (docs/MAPS_PLAN.md 2.6). Pure and allocation-free after construction.
 * A pass is the segment prev -> pos of the right body crossing the gate plane in the forward direction
 * (-Z rotated by the gate yaw) inside the w x h rectangle. The timer starts at the first gate passed and stops at the last.
 * Gates are in order, but there is no softlock: passing a LATER gate counts it and marks the skipped gates as missed
 * (`config.gates.missPenalty` s each on `total`).
 *  - 'fly'  : the glider CG or its rope mount (rider), the glider active and not crashed; the rect is `flyMargin` m larger
 *  - 'boat' : the towboat body
 *  - 'dive' : the towboat or the glider body, at a point below y = 0
 */
export class GateRun {
  /** index of the next gate to pass (= passed + missed) */
  next = 0
  /** gates skipped */
  missed = 0
  /** running: the first gate passed and the last one not yet */
  running = false
  finished = false
  /** seconds since the first gate was passed (frozen at the finish) */
  elapsed = 0
  /** previous positions: boat, glider CG, glider rope mount */
  private px = [0, 0, 0]
  private py = [0, 0, 0]
  private pz = [0, 0, 0]
  private has = [false, false, false]

  /** run time with the miss penalty */
  get total() {
    return this.elapsed + this.missed * config.gates.missPenalty
  }

  reset() {
    this.next = 0
    this.missed = 0
    this.running = false
    this.finished = false
    this.elapsed = 0
    this.has[0] = this.has[1] = this.has[2] = false
  }

  step(dt: number, gates: Gate[], boatPos: Vector3, glider: GateGlider) {
    if (this.running) this.elapsed += dt
    const gliderOn = glider.active && !glider.crashed
    // 0 = boat, 1 = glider CG, 2 = glider rope mount; `has` says the previous position is valid (a body that was inactive is re-seeded)
    this.advance(0, boatPos, true, gates)
    this.advance(1, glider.body.pos, gliderOn, gates)
    if (glider.attach) this.advance(2, glider.attach, gliderOn, gates)
  }

  private advance(i: number, pos: Vector3, on: boolean, gates: Gate[]) {
    if (!on) {
      this.has[i] = false
      return
    }
    if (this.has[i] && !this.finished) {
      for (let j = this.next; j < gates.length; j++) {
        const g = gates[j]
        const ok = g.kind === 'boat' ? i === 0 : g.kind === 'fly' ? i !== 0 : true
        if (ok && this.crosses(g, this.px[i], this.py[i], this.pz[i], pos.x, pos.y, pos.z)) {
          this.missed += j - this.next
          this.next = j + 1
          if (!this.running) {
            this.running = true
            this.elapsed = 0
          }
          if (this.next >= gates.length) {
            this.finished = true
            this.running = false
          }
          break
        }
      }
    }
    this.px[i] = pos.x
    this.py[i] = pos.y
    this.pz[i] = pos.z
    this.has[i] = true
  }

  private crosses(g: Gate, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax
    const dz = bz - az
    if (dx * dx + dz * dz + (by - ay) * (by - ay) > MAX_SEGMENT * MAX_SEGMENT) return false
    const s = Math.sin(g.yaw)
    const c = Math.cos(g.yaw)
    // forward f = (-s, 0, -c); right r = (c, 0, -s)
    const d0 = -(ax - g.x) * s - (az - g.z) * c
    const d1 = -(bx - g.x) * s - (bz - g.z) * c
    if (!(d0 < 0 && d1 >= 0)) return false
    const t = -d0 / (d1 - d0)
    const qx = ax + dx * t - g.x
    const qy = ay + (by - ay) * t
    const qz = az + dz * t - g.z
    const u = qx * c - qz * s
    const m = g.kind === 'fly' ? config.gates.flyMargin : 0
    if (Math.abs(u) > g.w / 2 + m || Math.abs(qy - g.y) > g.h / 2 + m) return false
    return g.kind !== 'dive' || qy < 0
  }
}
