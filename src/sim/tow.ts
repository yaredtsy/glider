import { Vector3 } from 'three'
import { config } from '../game/config'
import type { RiderState } from './rider'
import { Glider } from './glider'
import { Rope } from './rope'
import { TestKite } from './testKite'
import type { TowedBody } from './towedBody'
import type { TowBoat } from './towboat'

export type TowMode = 'docked' | 'kite' | 'glider'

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
const _fr = new Vector3()
const _w0 = new Vector3()
const _w1 = new Vector3()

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
  readonly glider: Glider
  /** whatever is on the rope end (null while docked) */
  towed: TowedBody | null = null
  /** winch command from the keys: +1 pay out (Q), -1 reel in (E) */
  winchCmd = 0
  /** seconds of take-up suppression left after the player last paid out */
  private payHold = 0
  private reelFree = 0
  private wheelHold = 0
  /** low-passed rope reaction on the boat (N) */
  readonly reactF = new Vector3()
  private prevWinchCmd = 0

  constructor(
    private readonly boat: TowBoat,
    private readonly rider: RiderState,
  ) {
    this.glider = new Glider(rider)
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
    this.towed = null
    this.rope.stabilityTension = DOCKED_STAB_TENSION
    this.kite.despawn()
    this.glider.despawn()
    this.winchCmd = this.prevWinchCmd = 0
    this.reactF.set(0, 0, 0)
    this.initDocked()
  }

  private initDocked() {
    this.dockedEnds(_a1, _b1)
    this.rope.init(this.dockedLength(), _a1.x, _a1.y, _a1.z, _b1.x, _b1.y, _b1.z)
  }

  /**
   * Launch: the glider has just been spawned at the rider. Keep the rope particles (the docked rope already
   * spans winch -> mount), lengthen it to the current distance + slack so nothing snaps, and attach the glider.
   */
  attachGlider(slack: number) {
    this.mode = 'glider'
    this.towed = this.glider
    this.kite.despawn()
    this.rope.stabilityTension = config.rope.maxTension
    this.boat.winchWorld(_a1)
    const L = _a1.distanceTo(this.glider.attach) + slack
    this.rope.setLength(L)
    this.rope.targetLength = L
    this.rope.winchSpeed = 0
    this.rope.winchTension = 0
    this.reactF.set(0, 0, 0)
    this.rope.lastForceA.set(0, 0, 0)
    this.rope.lastForceB.set(0, 0, 0)
    this.winchCmd = this.prevWinchCmd = 0
  }

  /** Back to the docked rope (landing / respawn). */
  detachGlider() {
    this.glider.despawn()
    this.setMode('docked', 0)
  }

  setMode(m: TowMode, t: number) {
    if (m === this.mode) return
    this.mode = m
    this.towed = m === 'kite' ? this.kite : m === 'glider' ? this.glider : null
    this.rope.stabilityTension = m === 'docked' ? DOCKED_STAB_TENSION : config.rope.maxTension
    const b = this.boat.body
    if (m === 'glider') {
      // use attachGlider() for a launch
    } else if (m === 'kite') {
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
    if (this.mode === 'docked') return
    this.wheelHold = 1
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
    else if (this.prevWinchCmd !== 0) {
      // release: stop where the brake can stop it from the current speed (instead of an instant halt)
      const v = r.winchSpeed
      r.targetLength = r.L + (Math.sign(v) * v * v) / (2 * c.winchBrake)
    }
    this.prevWinchCmd = this.winchCmd
  }

  /**
   * Rope elevation (rad above the boat's horizontal plane) and azimuth off the boat's wake direction (rad,
   * 0 = directly behind) of the glider's mount, as seen from the winch. Feeds the kite window edge in the glider.
   */
  private updateWindow() {
    const g = this.glider
    this.boat.winchWorld(_w0)
    _w1.subVectors(g.attach, _w0)
    const horiz = Math.hypot(_w1.x, _w1.z)
    g.ropeElevation = Math.atan2(_w1.y, Math.max(horiz, 1e-3))
    // 0 (slack) .. 1 (taut): the kite window only holds the glider while the line is tight
    const tc = config.tow
    const d = _w1.length()
    const x = (d / Math.max(this.rope.L, 1e-3) - tc.tautStart) / Math.max(1e-3, 1 - tc.tautStart)
    g.ropeTaut = x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x)
    // the boat's wake direction: the direction it is travelling, reversed (heading when slow)
    const b = this.boat.body
    let wx = -b.vel.x
    let wz = -b.vel.z
    if (Math.hypot(wx, wz) < 2) {
      _back.set(0, 0, 1).applyQuaternion(b.quat)
      wx = _back.x
      wz = _back.z
    }
    // only meaningful when the glider is not almost overhead; azimuth of a vertical rope is undefined
    const ang = Math.atan2(_w1.x * wz - _w1.z * wx, _w1.x * wx + _w1.z * wz)
    g.ropeAzimuth = horiz > 1 ? Math.abs(ang) : 0
    g.boatVelX = b.vel.x
    g.boatVelY = b.vel.y
    g.ropeLenRate = this.rope.winchSpeed
    g.ropeDist = d
    g.ropeSlack = this.rope.L - d
    const inv = d > 1e-3 ? 1 / d : 0
    g.ropeDirX = _w1.x * inv
    g.ropeDirY = _w1.y * inv
    g.ropeDirZ = _w1.z * inv
    g.boatVelZ = b.vel.z
    g.boatPosX = b.pos.x
    g.boatDepth = this.boat.depth
    g.boatUnder = this.boat.deep > config.glider.underwater.auto.boatUnderDeep
    g.boatPosZ = b.pos.z
  }

  step(dt: number, t: number) {
    const boat = this.boat
    const b = boat.body
    const rope = this.rope
    const S = Math.max(1, Math.round(config.rope.substeps))
    const h = dt / S

    boat.applyForces(dt, t)
    if (this.mode !== 'glider') this.rope.softEA = false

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

    // ---- kite / glider mode: substep both bodies together with the rope
    const kite = this.towed!
    this.applyWinchKeys()
    // pay-out brake (glider): the winch only lets rope out as fast as the glider pulls it, so paying out
    // does not hand the glider a slack line (a slack glider sinks)
    if (this.mode === 'glider') {
      this.boat.winchWorld(_a1)
      const slack = rope.L - _a1.distanceTo(kite.attach)
      // a folded rider is braked hard by the water (about 3 kN at 12 m/s): it falls back at once, so the line must not run out ahead of it
      const lim = this.glider.folded ? config.rope.paySlackLimitFolded : config.rope.paySlackLimit
      const rc = config.rope
      // tension-limited winch: the glider draws line off the drum, so payout needs tension above payTensionMin and scales up
      // to the full rate at payTensionFull (no tension = no payout; the drum brake holds it)
      const pull = Math.min(1, Math.max(0, (rope.winchTension - rc.payTensionMin) / Math.max(1, rc.payTensionFull - rc.payTensionMin)))
      // drum drag brake: payout means the glider falls back relative to the boat, which costs it airspeed. The brake bites as the
      // airspeed falls toward payAirspeedMin of the tow speed, so a long Q can never starve the wing of lift
      const vTow = Math.max(this.boat.speed, 8)
      const ratio = this.glider.airspeed / vTow
      const brake = Math.min(1, Math.max(0, (ratio - rc.payAirspeedMin) / Math.max(0.01, rc.payAirspeedBand)))
      rope.payScale = Math.min(pull * brake, Math.max(0, (lim - slack) / (0.5 * lim))) * (Math.min(rc.gliderPayRate, this.glider.folded ? rc.foldedPayRate : Infinity) / rc.maxPayRate)
      rope.updateWinch(dt)
      // constant-tension winch: if the line goes slack (glider swung inside a turn or surged forward), reel the
      // slack in so the line stays tight. targetLength is untouched, so once the glider pulls again the
      // payout above lets the line back out to the player's chosen length.
      // not while the player pays out (Q), nor when low or sinking fast (never yank a diving glider out of a crash)
      const g = this.glider
      // soft line while the glider is wet / floating: the boat pulling away from a glider on the water loads the line gently; the line
      // stiffens again (over ~0.4 s) once the glider is airborne
      // (also just before touchdown: low over the water, or the tow too slow to keep the glider up)
      // a folded rider is towed under water on purpose: stiff line, except during the entry transient (boat still fast), when the soft line takes the snatch
      // ... and the soft line also takes the snatch of a folded launch under water (a short line, the water brakes the rider at once)
      const stiffDive = g.folded && this.boat.speed < config.glider.underwater.softLineSpeed && rope.L > config.game.launchRope + 0.5 && g.altitude < -config.glider.underwater.softLineDepth
      const wetNow = !stiffDive && (g.splashed || g.wet > 0.05 || g.altitude < rc.softAlt)
      const eaTarget = wetNow ? rc.EAWet : rc.EA
      rope.softEA = true
      const ea0 = rope.EAEff
      rope.EAEff = Math.exp(Math.log(ea0) + (Math.log(eaTarget) - Math.log(ea0)) * (1 - Math.exp(-dt / 0.1)))
      if (rope.EAEff > ea0) {
        // stiffening a stretched line would raise its tension at once (and fling the glider): pay out the elastic extension that
        // the stiffer line no longer needs, so the tension stays continuous. The drum winds that line back in slowly (reelCap)
        rope.setLength(rope.L + Math.max(0, Math.max(rope.tensionA, rope.tensionB)) * rope.L * (1 / ea0 - 1 / rope.EAEff))
      }
      // the slipped-out line is wound back at returnRate unless the player reels (E / wheel)
      this.reelFree = this.winchCmd < 0 || this.wheelHold > 0 ? 0.5 : Math.max(0, this.reelFree - dt)
      this.wheelHold = Math.max(0, this.wheelHold - dt)
      rope.reelCap = this.reelFree > 0 ? Infinity : rc.returnRate
      if (this.winchCmd !== 0) this.payHold = rc.takeUpHold
      else this.payHold = Math.max(0, this.payHold - dt)
      // constant-tension winch: when the glider closes on the boat (the boat slowed / the glider surged) the drum reels fast enough
      // to keep the line tight, so the tension (not a slack line) slows the glider: it cannot overrun the boat
      const bp = this.boat.body.vel
      const closing = -((g.body.vel.x - bp.x) * g.ropeDirX + (g.body.vel.y - bp.y) * g.ropeDirY + (g.body.vel.z - bp.z) * g.ropeDirZ)
      // the tension it holds: the line is reeled until it carries takeUpTension (stretch = T L / EA), so the line itself slows the glider
      const stretchSet = (rc.takeUpTension * rope.L) / rc.EA
      const closeNow = closing > rc.takeUpCloseSpeed && slack > -stretchSet
      const takeOk = this.payHold <= 0 && (g.altitude > 1 || g.folded || g.splashed || g.wet > 0.05) && g.body.vel.y > -rc.takeUpMaxSink
      if (takeOk && (slack > rc.takeUpStart || closeNow) && rope.L > rc.minLength + 1) {
        const start = closeNow ? -stretchSet : rc.takeUpStart
        const rate = closeNow ? rc.takeUpFastRate : rc.takeUpRate
        const take = Math.min(slack - start, rate * dt, rope.L - rc.minLength - 1)
        if (take > 0) rope.setLength(rope.L - take)
      }
    } else {
      rope.payScale = 1
      rope.updateWinch(dt)
    }
    // window geometry for the glider (kite window edge): rope elevation / azimuth relative to the boat's wake
    if (this.mode === 'glider') this.updateWindow()
    kite.computeForces(t, dt)
    _fb.copy(b.force)
    _tb.copy(b.torque)
    _p0.copy(b.pos)
    const q0x = b.quat.x
    const q0y = b.quat.y
    const q0z = b.quat.z
    const q0w = b.quat.w
    kite.beginStep()
    rope.beginStep()
    // rope forces from the previous substep (lag of one substep)
    _fa.copy(rope.lastForceA)
    _fk.copy(rope.lastForceB)
    const tc = config.tow
    for (let k = 1; k <= S; k++) {
      boat.winchWorld(_a0)
      b.force.copy(_fb)
      b.torque.copy(_tb)
      // arcade: the boat feels only a fraction of the rope reaction, and its upward share is capped so the
      // stern (nozzle) is never lifted out of the water by the kite
      // low-passed so tension pulses do not jerk the boat
      _fr.copy(_fa).multiplyScalar(tc.boatReactionScale)
      const lp = 1 - Math.exp(-h / Math.max(1e-3, tc.boatReactionTau))
      this.reactF.x += (_fr.x - this.reactF.x) * lp
      this.reactF.y += (_fr.y - this.reactF.y) * lp
      this.reactF.z += (_fr.z - this.reactF.z) * lp
      _fr.copy(this.reactF)
      if (_fr.y > tc.boatPullUpMax) _fr.y = tc.boatPullUpMax
      b.addForceAtPoint(_fr, _a0)
      b.integrate(h)
      kite.integrate(h, _fk)
      boat.winchWorld(_a1)
      rope.substep(h, t + k * h, _a1.x, _a1.y, _a1.z, kite.attach.x, kite.attach.y, kite.attach.z)
      _fa.copy(rope.lastForceA)
      _fk.copy(rope.lastForceB)
    }
    rope.endStep()
    // render interpolation spans the whole 60 Hz step
    b.prevPos.copy(_p0)
    b.prevQuat.set(q0x, q0y, q0z, q0w)
    this.rider.step(dt, boat)
    kite.finishStep(dt)
  }
}
