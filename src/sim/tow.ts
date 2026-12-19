import { Vector3 } from 'three'
import { config } from '../game/config'
import type { RiderState } from './rider'
import { Rope } from './rope'
import { TestKite } from './testKite'
import type { TowBoat } from './towboat'

export type TowMode = 'docked' | 'kite'

/** the docked rope hangs between two points of the same rigid boat, so it never carries real load */
const DOCKED_STAB_TENSION = 300
const _a0 = new Vector3()
const _a1 = new Vector3()
const _b0 = new Vector3()
const _b1 = new Vector3()
const _ml = new Vector3()
const _fb = new Vector3()
const _tb = new Vector3()
const _p0 = new Vector3()
const _fa = new Vector3()
const _fk = new Vector3()
const _back = new Vector3()

/**
 * Owns the rope, the test kite and the winch controls, and steps the tow boat, rider and rope together.
 *
 * COUPLING (kite mode): the boat's expensive forces (gravity, buoyancy, hydro, thrust) and the kite's
 * (gravity, aero, water) are computed ONCE per 60 Hz step and held constant. The two bodies are then
 * integrated together with the rope at the substep rate h = dt / S (S = 10): per substep each body takes
 * a semi-implicit Euler step with its held force plus the rope end force from the PREVIOUS substep
 * (lag h = 1/600 s), then the rope substep runs with its ends moved to the new body poses.
 * The explicit coupling is stable when omega * h < 2, with omega = sqrt(EA / L / m): at L = 3 m
 * (stiffest) omega ~ 24 rad/s vs a limit of 1200 rad/s. Rope end forces are clamped to maxTension.
 *
 * DOCKED mode: both rope ends ride on the boat, so there is no net force on any body; the rope just
 * simulates with its ends interpolated prev -> current.
 */
export class TowSystem {
  mode: TowMode = 'docked'
  readonly rope = new Rope()
  readonly kite = new TestKite()
  /** winch command from the keys: +1 pay out (Q), -1 reel in (E) */
  winchCmd = 0
  private prevWinchCmd = 0

  constructor(
    private readonly boat: TowBoat,
    private readonly rider: RiderState,
  ) {
    this.reset()
  }

  /** Docked rope length: winch -> mount distance plus a little slack. */
  private dockedLength(): number {
    this.rider.dockedMountLocal(this.boat, _ml)
    return this.boat.winchPoint.distanceTo(_ml) + config.rope.dockedSlack
  }

  private dockedEnds(a: Vector3, b: Vector3) {
    this.boat.winchWorld(a)
    this.rider.dockedMountLocal(this.boat, _ml)
    this.boat.body.localToWorld(_ml, b)
  }

  reset() {
    this.mode = 'docked'
    this.rope.stabilityTension = DOCKED_STAB_TENSION
    this.kite.despawn()
    this.winchCmd = this.prevWinchCmd = 0
    this.initDocked()
  }

  private initDocked() {
    this.dockedEnds(_a1, _b1)
    this.rope.init(this.dockedLength(), _a1.x, _a1.y, _a1.z, _b1.x, _b1.y, _b1.z)
  }

  setMode(m: TowMode, t: number) {
    if (m === this.mode) return
    this.mode = m
    this.rope.stabilityTension = m === 'kite' ? config.rope.maxTension : DOCKED_STAB_TENSION
    const b = this.boat.body
    if (m === 'kite') {
      const L = config.rope.kiteLength
      this.boat.winchWorld(_a1)
      // directly behind the boat (local +Z), horizontal, slightly slack
      _back.set(0, 0, 1).applyQuaternion(b.quat)
      _back.y = 0
      _back.normalize()
      const d = L * 0.97
      this.kite.spawn(_a1.x + _back.x * d, _a1.z + _back.z * d, t, b.vel.x, b.vel.z)
      this.rope.init(L, _a1.x, _a1.y, _a1.z, this.kite.pos.x, this.kite.pos.y, this.kite.pos.z)
    } else {
      this.kite.despawn()
      this.initDocked()
    }
  }

  toggleKite(t: number) {
    this.setMode(this.mode === 'kite' ? 'docked' : 'kite', t)
  }

  /** Mouse wheel: change the target length by `dm` metres (+ = pay out). Locked while docked. */
  nudgeTarget(dm: number) {
    if (this.mode !== 'kite') return
    const c = config.rope
    this.rope.targetLength = Math.min(c.maxLength, Math.max(c.minLength, this.rope.targetLength + dm))
  }

  /** Current world position of the rope's far end (kite or rider mount). */
  farEnd(out: Vector3): Vector3 {
    const r = this.rope
    return out.set(r.x[3 * r.n], r.x[3 * r.n + 1], r.x[3 * r.n + 2])
  }

  /** Q/E: hold = run the winch toward the end stop; release = hold the current length. */
  private applyWinchKeys() {
    const r = this.rope
    const c = config.rope
    if (this.winchCmd > 0) r.targetLength = c.maxLength
    else if (this.winchCmd < 0) r.targetLength = c.minLength
    else if (this.prevWinchCmd !== 0) r.targetLength = r.L
    this.prevWinchCmd = this.winchCmd
  }

  step(dt: number, t: number) {
    const boat = this.boat
    const b = boat.body
    const rope = this.rope
    const S = Math.max(1, Math.round(config.rope.substeps))
    const h = dt / S

    boat.applyForces(dt, t)

    if (this.mode === 'docked') {
      this.dockedEnds(_a0, _b0)
      b.integrate(dt)
      this.rider.step(dt, boat)
      this.dockedEnds(_a1, _b1)
      // the docked rope length tracks the actual winch -> mount distance (winch locked)
      rope.targetLength = this.dockedLength()
      rope.setLength(rope.targetLength)
      rope.stepFree(dt, t, _a0, _a1, _b0, _b1, false)
      return
    }

    // ---- kite mode: substep both bodies together with the rope
    const kite = this.kite
    this.applyWinchKeys()
    rope.updateWinch(dt)
    kite.computeForces(t)
    _fb.copy(b.force)
    _tb.copy(b.torque)
    _p0.copy(b.pos)
    const q0x = b.quat.x
    const q0y = b.quat.y
    const q0z = b.quat.z
    const q0w = b.quat.w
    kite.prevPos.copy(kite.pos)
    rope.beginStep()
    // rope forces from the previous substep (lag of one substep)
    _fa.copy(rope.lastForceA)
    _fk.copy(rope.lastForceB)
    for (let k = 1; k <= S; k++) {
      boat.winchWorld(_a0)
      b.force.copy(_fb)
      b.torque.copy(_tb)
      b.addForceAtPoint(_fa, _a0)
      b.integrate(h)
      kite.integrate(h, _fk)
      boat.winchWorld(_a1)
      rope.substep(h, t + k * h, _a1.x, _a1.y, _a1.z, kite.pos.x, kite.pos.y, kite.pos.z)
      _fa.copy(rope.lastForceA)
      _fk.copy(rope.lastForceB)
    }
    rope.endStep()
    // render interpolation spans the whole 60 Hz step
    b.prevPos.copy(_p0)
    b.prevQuat.set(q0x, q0y, q0z, q0w)
    this.rider.step(dt, boat)
    kite.updateOrientation(dt)
  }
}
