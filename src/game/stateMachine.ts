import { Vector3 } from 'three'
import { config } from './config'
import type { RiderState } from '../sim/rider'
import type { TowBoat } from '../sim/towboat'
import type { TowSystem } from '../sim/tow'

export type GameStateName = 'RIDING' | 'LAUNCHING' | 'TOWED' | 'DOCKING' | 'CRASHED'

/** Raw player intent for one sim step (written by game/controls.ts, or directly by tests). */
export interface PlayerInput {
  /** glider: W = +1 (nose up), S = -1 */
  pitch: number
  /** glider: D = +1 (right bank), A = -1 */
  roll: number
  /** boat throttle key: Shift held = +1 (accelerate), X held = -1 (brake / reverse), released = 0 (throttle falls off) */
  leverDir: number
  /** boat dive axis: ArrowDown = -1 (dive), ArrowUp = +1 (climb; does nothing on the surface) */
  depthCmd: number
  /** boat steer: ArrowRight = +1 */
  steer: number
  /** winch: Q = +1 pay out, E = -1 reel in */
  winch: number
  /** Space edge (one step) */
  action: boolean
  /** shoot: Ctrl / F held, or pressed during this step (a tap is never lost). Read by `sim/shooting.ts` only. */
  fire: boolean
}

export const makePlayerInput = (): PlayerInput => ({ pitch: 0, roll: 0, leverDir: 0, depthCmd: 0, steer: 0, winch: 0, action: false, fire: false })

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x)
const approach = (cur: number, target: number, rate: number, dt: number) => {
  const d = target - cur
  const m = rate * dt
  return Math.abs(d) <= m ? target : cur + Math.sign(d) * m
}

const _a = new Vector3()
const _b = new Vector3()
const _c = new Vector3()

/**
 * RIDING -> LAUNCHING -> TOWED -> (DOCKING -> RIDING) | CRASHED -> RIDING  (PLAN 4.6).
 * Also owns the player-facing control state: the persistent throttle lever and the smoothed glider axes.
 * Pure: no DOM, driven by `input`. Call `step` once per sim step BEFORE `tow.step`.
 */
export class GameFlow {
  state: GameStateName = 'RIDING'
  /** seconds in the current state */
  stateTime = 0
  /** increments on every state change (camera auto-switch) */
  serial = 0
  readonly input: PlayerInput = makePlayerInput()
  /** boat throttle, -1..1: ramps up while the throttle key (Shift) is held and falls back to 0 when it is released (no persistent lever) */
  throttle = 0
  /** smoothed glider axes */
  pitch = 0
  roll = 0
  canLaunch = false
  dockAvailable = false
  /** world position where the glider crashed (camera hold) */
  readonly crashPos = new Vector3()

  constructor(
    private readonly boat: TowBoat,
    private readonly rider: RiderState,
    private readonly tow: TowSystem,
  ) {}

  reset() {
    this.state = 'RIDING'
    this.stateTime = 0
    this.serial++
    this.throttle = 0
    this.pitch = this.roll = 0
    this.canLaunch = this.dockAvailable = false
    const inp = this.input
    inp.pitch = inp.roll = inp.leverDir = inp.depthCmd = inp.steer = inp.winch = 0
    inp.action = false
    inp.fire = false
  }

  private enter(s: GameStateName) {
    this.state = s
    this.stateTime = 0
    this.serial++
  }

  /** HUD prompt for the current state. */
  get prompt(): string {
    switch (this.state) {
      case 'RIDING':
        return this.canLaunch ? 'SPACE — LAUNCH' : 'SPEED UP (HOLD RIGHT SHIFT)'
      case 'TOWED':
        if (this.splashdown) return 'SPLASHDOWN — HOLD RIGHT SHIFT TO TAKE OFF'
        if (this.lowTow) return 'SPEED UP — HOLD RIGHT SHIFT'
        return this.dockAvailable ? 'SPACE — LAND ON BOAT' : ''
      case 'CRASHED':
        return 'WIPEOUT'
      default:
        return ''
    }
  }

  /** the glider is floating on the water after a gentle splashdown */
  get splashdown() {
    return this.state === 'TOWED' && this.tow.glider.splashed
  }

  /** the tow is too slow for the glider to stay up (below its level-flight speed plus a margin): speed up before it sinks */
  get lowTow() {
    const g = this.tow.glider
    return this.state === 'TOWED' && g.active && !g.splashed && !g.folded && this.rider.diveTarget < 0.5 && this.boat.speed < g.minTowSpeed * config.game.lowTowMargin
  }

  get flying() {
    return this.state === 'LAUNCHING' || this.state === 'TOWED'
  }

  step(dt: number, _t: number) {
    const inp = this.input
    const boat = this.boat
    const rider = this.rider
    const tow = this.tow
    const glider = tow.glider
    const c = config

    // ---- boat hand controls (always)
    // hold-to-accelerate: up over throttleRiseTime while held, back to 0 over throttleFallTime when released
    const thr = clamp(inp.leverDir, -1, 1)
    // dive tow speed cap (config.controls.diveTowSpeed, Infinity: removed since the boat and the folded rider keep their speed under water)
    boat.controls.speedLimit = glider.active && !glider.crashed && rider.dive > 0.05 ? c.controls.diveTowSpeed : Infinity
    // with the glider wet / floating the boat pulls away gently: a quick throttle would yank it across the water
    const wetGlider = glider.active && !glider.crashed && (glider.splashed || glider.wet > 0.1)
    const riseTime = wetGlider ? c.controls.throttleRiseWet : c.controls.throttleRiseTime
    const rate = (Math.abs(thr) > Math.abs(this.throttle) && thr * this.throttle >= 0 ? 1 / riseTime : 1 / c.controls.throttleFallTime)
    this.throttle = approach(this.throttle, thr, rate, dt)
    boat.controls.throttle = this.throttle
    boat.controls.steer = clamp(inp.steer, -1, 1)
    boat.controls.depthCmd = clamp(inp.depthCmd, -1, 1)

    // ---- glider axes (smoothed)
    const flying = this.flying
    const pt = flying ? clamp(inp.pitch, -1, 1) : 0
    const rt = flying ? clamp(inp.roll, -1, 1) : 0
    this.pitch = approach(this.pitch, pt, c.controls.axisRate, dt)
    this.roll = approach(this.roll, rt, c.controls.axisRate, dt)
    glider.pitchCmd = this.pitch
    glider.rollCmd = this.roll
    glider.launching = this.state === 'LAUNCHING'
    rider.leanCmd = this.roll
    rider.rollCmd = this.roll
    rider.pitchCmd = -this.pitch // + = trailing edge down; nose up needs the elevons up

    // ---- rope winch (TOWED only)
    tow.winchCmd = this.state === 'TOWED' ? clamp(inp.winch, -1, 1) : 0

    this.stateTime += dt
    // the boat is under water ("boatUnder", the same notion as the glider's): the rider on the deck folds and may launch folded
    const under = boat.deep > c.glider.underwater.auto.boatUnderDeep
    this.canLaunch = this.state === 'RIDING' && boat.speed > (under ? c.game.launchSpeedUnder : c.game.launchSpeed)
    this.dockAvailable = false

    switch (this.state) {
      case 'RIDING': {
        // riding under water: the rider on the deck folds into the dive pose while the boat is under and opens again once it is up
        // (hysteresis: folds above boatUnderDeep, opens below half of it)
        if (under) rider.diveTarget = 1
        else if (boat.deep < 0.5 * c.glider.underwater.auto.boatUnderDeep) rider.diveTarget = 0
        if (inp.action && this.canLaunch) this.launch()
        break
      }
      case 'LAUNCHING': {
        if (glider.crashed) this.crash()
        else if (rider.fold >= 0.999 && this.stateTime > 0.3) this.enter('TOWED')
        break
      }
      case 'TOWED': {
        if (glider.crashed) {
          this.crash()
          break
        }
        // dock conditions: short rope, close to the plate, slow relative to it
        const g = c.game
        if (tow.rope.L <= g.dockMaxLength && this.stateTime >= g.dockDelay) {
          glider.standingHips(boat, _a)
          boat.body.pointVelocity(_a, _b)
          _c.copy(glider.body.vel).sub(_b)
          this.dockAvailable = glider.body.pos.distanceTo(_a) <= g.dockDistance && _c.length() < g.dockRelSpeed
        }
        if (this.dockAvailable && inp.action) {
          rider.foldTarget = 0
          rider.poseTarget = 0
          glider.kinematic = true
          this.updateDockTarget()
          this.enter('DOCKING')
        }
        break
      }
      case 'DOCKING': {
        this.updateDockTarget()
        if (this.stateTime >= c.game.dockTime) {
          tow.detachGlider()
          this.enter('RIDING')
        }
        break
      }
      case 'CRASHED': {
        if (this.stateTime >= c.game.respawnDelay) this.respawn()
        break
      }
    }
  }

  private updateDockTarget() {
    const glider = this.tow.glider
    const bb = this.boat.body
    glider.standingHips(this.boat, glider.dockPos)
    glider.hipsToCg(_a).applyQuaternion(bb.quat)
    glider.dockPos.add(_a)
    this.boat.body.pointVelocity(glider.dockPos, glider.dockVel)
    glider.dockQuat.copy(bb.quat)
  }

  /**
   * Launch. Decided from the boat alone, so it is deterministic while the boat crosses the surface: boat.deep above boatUnderDeep (the same
   * "boat under" as the glider's) = the rider leaves FOLDED (dive pose, no jump, no wing-open sequence; autoDive reopens it once it is out
   * of the water). Otherwise the normal launch (jump, wings open over `foldTime`, launch assist), and a dive pose left over from riding
   * under water is opened.
   */
  private launch() {
    const tow = this.tow
    const folded = this.boat.deep > config.glider.underwater.auto.boatUnderDeep
    if (!folded) {
      this.rider.foldTarget = 1
      this.rider.poseTarget = 1
      this.rider.diveTarget = 0
    }
    tow.glider.spawn(this.boat, folded)
    // folded under water: no slack (a slack line would be snapped taut by the hull drag, which brakes the rider at once)
    tow.attachGlider(folded ? config.game.launchSlackFolded : config.game.launchSlack)
    tow.rope.targetLength = Math.max(tow.rope.L, config.game.launchRope)
    if (folded) tow.rope.EAEff = config.rope.EAWet // the soft line from the first step (tow.ts keeps it while the line is short)
    this.enter('LAUNCHING')
  }

  private crash() {
    this.crashPos.copy(this.tow.glider.body.pos)
    this.pitch = this.roll = 0
    this.enter('CRASHED')
  }

  /** Back on the boat: boat state is kept, only the throttle is reset. */
  private respawn() {
    this.tow.detachGlider()
    this.rider.reset()
    this.throttle = 0
    this.pitch = this.roll = 0
    this.enter('RIDING')
  }
}
