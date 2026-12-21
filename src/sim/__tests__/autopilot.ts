import { Vector3 } from 'three'
import { Route } from '../maps/route'
import type { MapDef } from '../maps/types'
import { Rig } from './flightRig'

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x)
const _f = new Vector3()

/**
 * A scripted player on the real input path (world.game.input): steers the boat along the map route toward a look-ahead point,
 * holds full throttle, launches, pays the winch out to `ropeL`, flies the glider to the altitude of the next fly gate with
 * W / S (PI on the height), and dives the boat (Down) for dive gates. Call `tick()` before every `rig.step()`.
 */
export class Autopilot {
  readonly route: Route
  s: number
  ropeL = 120
  throttle = 1
  private integ = 0
  kRoll = 0.06
  kRollD = 0.15
  diveAlt = 10
  kUp = 0.5
  kUpD = 0.6
  private lastOff = 0
  private diving = 0 // 0 no, 1 going down, 2 coming up
  log: string[] = []
  constructor(readonly rig: Rig, readonly map: MapDef) {
    this.route = new Route(map.route!)
    this.s = this.route.project(map.spawn.x, map.spawn.z)
  }

  /** the altitude to hold: the next fly gate within the next two gates, else a low cruise */
  target(): number {
    const gr = this.rig.w.gates
    const gates = this.map.gates
    for (let j = gr.next; j < Math.min(gates.length, gr.next + 2); j++) if (gates[j].kind === 'fly') return gates[j].y
    return 4
  }

  /** lateral offset (m, + = right of the route) of a world point, and its route distance */
  lateral(x: number, z: number): { s: number; off: number } {
    const s = this.route.project(x, z, Math.max(0, this.s - 200), this.s + 200)
    const q = this.route.at(s)
    return { s, off: (x - q.x) * -q.tz + (z - q.z) * q.tx }
  }

  tick() {
    const { rig } = this
    const inp = rig.input
    const boat = rig.boat
    const p = boat.body.pos
    this.s = this.route.project(p.x, p.z, Math.max(0, this.s - 30), this.s + 120)
    // steering
    const speed = Math.max(boat.speed, 8)
    const look = this.route.at(this.s + 18 + speed * 1.2)
    _f.set(0, 0, -1).applyQuaternion(boat.body.quat)
    const dx = look.x - p.x
    const dz = look.z - p.z
    const err = Math.atan2(dx * -_f.z + dz * _f.x, dx * _f.x + dz * _f.z)
    inp.steer = clamp(err * 2.5, -1, 1)
    inp.leverDir = this.throttle
    const state = rig.w.game.state
    if (state === 'RIDING') {
      if (boat.speed > 11.5) inp.action = true
      return
    }
    if (state !== 'TOWED') return
    const g = rig.g
    // winch
    inp.winch = rig.w.tow.rope.L < this.ropeL ? 1 : 0
    // boat dive for dive gates
    const gr = rig.w.gates
    const ng = this.map.gates[gr.next]
    if (ng && ng.kind === 'dive') {
      const gs = this.route.project(ng.x, ng.z)
      const need = -ng.y * 2.75 + 25
      if (this.diving === 0 && gs - this.s < need + 20) this.diving = 1
    } else if (this.diving === 1) this.diving = 2
    if (this.diving === 1) inp.depthCmd = -1
    else if (this.diving === 2) {
      inp.depthCmd = clamp(this.kUp * boat.depth - this.kUpD * boat.body.vel.y, -1, 1)
      if (boat.depth < 0.3 && boat.body.vel.y > -0.5) {
        this.diving = 0
        inp.depthCmd = 0
      }
    } else inp.depthCmd = 0
    // altitude hold: PI on the height, damped by the climb rate
    const tgt = this.diving ? this.diveAlt : this.target()
    const e = tgt - g.altitude
    this.integ = Math.abs(e) < 3 ? clamp(this.integ + e * (1 / 60) * 0.05, -0.3, 0.5) : this.integ * 0.995
    // roll: hold the glider on the route line (offset and its rate; + = right of the route, D banks right)
    const gp = g.body.pos
    const l = this.lateral(gp.x, gp.z)
    const rate = (l.off - this.lastOff) * 60
    this.lastOff = l.off
    inp.roll = clamp(-(this.kRoll * l.off + this.kRollD * rate), -1, 1)
    inp.pitch = clamp(0.3 * e - 0.35 * g.climb + this.integ, -1, 1)
  }
}
