import { Quaternion, Vector3 } from 'three'
import { config } from '../game/config'
import { makeHit } from './collide'
import type { Collision } from './collide'
import { BOB, targetsFor } from './maps/targets'
import type { TargetDef } from './maps/targets'
import type { MapDef } from './maps/types'

/** what the shooter needs of a body (structural, so tests can pass plain objects) */
export interface ShotBody {
  pos: Vector3
  quat: Quaternion
  vel: Vector3
}
export interface ShooterDeps {
  boat: { body: ShotBody }
  glider: { active: boolean; crashed: boolean; body: ShotBody }
  game: { state: string; input: { fire: boolean } }
  collision: Collision
}

export interface LiveTarget {
  x: number
  y: number
  z: number
  r: number
  kind: 'air' | 'water'
  alive: boolean
  /** rest height and bob phase */
  y0: number
  phase: number
}

export const MAX_BOLTS = 32
const HIT_RING = 8
/** bolt sub-step length (m): terrain / colliders are tested at least this often */
const SUBSTEP = 1
const MUZZLE = 1.5
const BOLT_R = 0.15
const LOS_STEP = 3
/** a shooter below this height is under water (the boat's centre bobs around 0 on the surface) */
const UNDER_Y = -0.8
const BOB_RATE = 1.2

const _f = new Vector3()
const _d = new Vector3()
const _hit = makeHit()

/**
 * Shooting (docs/MAPS_PLAN.md section 5). Pure, allocation-free per step, never touches a body.
 * Who fires: the glider while it is active and not crashed, else the boat; the boat also fires when the glider has no lock but the boat has.
 * Aim assist: the lock is the live target with the best angle to the body's forward (-Z) + distance score inside a cone and range, with a clear line of sight;
 * with a lock the bolt flies straight at it, else straight ahead. Bolts are swept against the targets and stopped by the terrain / colliders.
 */
export class Shooter {
  targets: LiveTarget[] = []
  /** bolt pool (struct of arrays); `bAlive[i]` marks the live ones */
  readonly bx = new Float32Array(MAX_BOLTS)
  readonly by = new Float32Array(MAX_BOLTS)
  readonly bz = new Float32Array(MAX_BOLTS)
  readonly bvx = new Float32Array(MAX_BOLTS)
  readonly bvy = new Float32Array(MAX_BOLTS)
  readonly bvz = new Float32Array(MAX_BOLTS)
  readonly blife = new Float32Array(MAX_BOLTS)
  readonly bAlive = new Uint8Array(MAX_BOLTS)
  /** index of the locked target, -1 none */
  lock = -1
  /** the shooter body is the boat (else the glider) */
  srcBoat = true
  /** where a shot leaves and its direction (the lock direction when locked), refreshed every step */
  readonly muzzle = new Vector3()
  readonly aim = new Vector3(0, 0, -1)
  score = 0
  airDown = 0
  waterDown = 0
  airTotal = 0
  waterTotal = 0
  shots = 0
  /** recent hits (ring), `hitSerial` counts them all: the renderer spawns a burst per new serial */
  readonly hitX = new Float32Array(HIT_RING)
  readonly hitY = new Float32Array(HIT_RING)
  readonly hitZ = new Float32Array(HIT_RING)
  readonly hitWater = new Uint8Array(HIT_RING)
  hitSerial = 0
  private cooldown = 0
  private tick = 0
  private lockBoat = false

  constructor(private readonly d: ShooterDeps) {}

  /** load a map's targets (all alive) */
  setMap(map: MapDef) {
    this.setTargets(targetsFor(map.id))
  }

  /** load a target list (tests, or `setMap`); resets the counters */
  setTargets(defs: TargetDef[]) {
    this.targets = defs.map((t, i) => ({ ...t, alive: true, y0: t.y, phase: i * 1.7 }))
    this.airTotal = defs.filter((t) => t.kind === 'air').length
    this.waterTotal = defs.length - this.airTotal
    this.reset()
  }

  /** all targets back, bolts and score cleared */
  reset() {
    for (const t of this.targets) {
      t.alive = true
      t.y = t.y0
    }
    this.bAlive.fill(0)
    this.lock = -1
    this.lockBoat = false
    this.cooldown = 0
    this.tick = 0
    this.score = this.airDown = this.waterDown = this.shots = 0
  }

  get done() {
    return this.targets.length > 0 && this.airDown + this.waterDown >= this.targets.length
  }

  /** the glider is the primary shooter while it flies */
  private get gliderOn() {
    return this.d.glider.active && !this.d.glider.crashed
  }

  step(dt: number, time: number) {
    const crashed = this.d.game.state === 'CRASHED'
    for (const t of this.targets) if (t.alive) t.y = t.y0 + (t.kind === 'air' ? BOB.air : BOB.water) * Math.sin(time * BOB_RATE + t.phase)
    if (this.cooldown > 0) this.cooldown -= dt
    if (crashed) {
      this.lock = -1
      this.lockBoat = false
    } else {
      if (++this.tick >= config.shooting.lockEvery) {
        this.tick = 0
        this.refreshLock()
      } else if (this.lock >= 0 && !this.targets[this.lock].alive) this.lock = -1
      if (this.d.game.input.fire && this.cooldown <= 0) {
        this.refreshLock()
        this.tick = 0
        this.fire()
        this.cooldown = config.shooting.fireInterval
      }
    }
    this.updateAim()
    this.stepBolts(dt)
  }

  private body(): ShotBody {
    return this.gliderOn && !this.lockBoat ? this.d.glider.body : this.d.boat.body
  }

  private updateAim() {
    const b = this.body()
    this.srcBoat = b === this.d.boat.body
    _f.set(0, 0, -1).applyQuaternion(b.quat)
    this.muzzle.copy(b.pos).addScaledVector(_f, MUZZLE)
    const l = this.lock >= 0 ? this.targets[this.lock] : null
    if (l) {
      _d.set(l.x, l.y, l.z).sub(this.muzzle)
      this.aim.copy(_d.lengthSq() > 1e-6 ? _d.normalize() : _f)
    } else this.aim.copy(_f)
  }

  private refreshLock() {
    this.lockBoat = false
    this.lock = -1
    if (!this.gliderOn) {
      this.lock = this.findLock(this.d.boat.body)
      return
    }
    this.lock = this.findLock(this.d.glider.body)
    if (this.lock < 0) {
      const l = this.findLock(this.d.boat.body)
      if (l >= 0) {
        this.lock = l
        this.lockBoat = true
      }
    }
  }

  private findLock(b: ShotBody): number {
    const c = config.shooting
    const cosCone = Math.cos((c.lockConeDeg * Math.PI) / 180)
    _f.set(0, 0, -1).applyQuaternion(b.quat)
    let best = -1
    let bestScore = Infinity
    for (let i = 0; i < this.targets.length; i++) {
      const t = this.targets[i]
      if (!t.alive) continue
      const dx = t.x - b.pos.x
      const dy = t.y - b.pos.y
      const dz = t.z - b.pos.z
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz)
      const range = b.pos.y < UNDER_Y ? c.lockRangeWater : t.y < 0 ? c.lockRangeIntoWater : c.lockRange
      if (dist < 1e-3 || dist > range) continue
      const cs = (dx * _f.x + dy * _f.y + dz * _f.z) / dist
      if (cs <= cosCone) continue
      // off-axis angle and distance both count: a near target slightly to the side beats a far one dead ahead
      const score = Math.acos(Math.min(1, cs)) / ((c.lockConeDeg * Math.PI) / 180) + (c.lockDistWeight * dist) / c.lockRange
      if (score >= bestScore) continue
      if (this.blocked(b.pos, dx / dist, dy / dist, dz / dist, dist - t.r - 1)) continue
      best = i
      bestScore = score
    }
    return best
  }

  /** terrain / collider on the line from p along (ux, uy, uz) within `len` m */
  private blocked(p: Vector3, ux: number, uy: number, uz: number, len: number): boolean {
    for (let s = 2; s < len; s += LOS_STEP) {
      _d.set(p.x + ux * s, p.y + uy * s, p.z + uz * s)
      if (this.d.collision.sphere(_d, 0.25, _hit)) return true
    }
    return false
  }

  private fire() {
    let k = 0
    while (k < MAX_BOLTS && this.bAlive[k]) k++
    if (k === MAX_BOLTS) return
    const b = this.body()
    const c = config.shooting
    const under = this.muzzle.y < UNDER_Y
    const dir = this.aim
    const sp = (under ? c.muzzleSpeedWater : c.muzzleSpeed) + Math.max(0, b.vel.dot(dir))
    this.bx[k] = this.muzzle.x
    this.by[k] = this.muzzle.y
    this.bz[k] = this.muzzle.z
    this.bvx[k] = dir.x * sp
    this.bvy[k] = dir.y * sp
    this.bvz[k] = dir.z * sp
    this.blife[k] = c.boltLife
    this.bAlive[k] = 1
    this.shots++
  }

  private stepBolts(dt: number) {
    const c = config.shooting
    const col = this.d.collision
    for (let i = 0; i < MAX_BOLTS; i++) {
      if (!this.bAlive[i]) continue
      this.blife[i] -= dt * (this.by[i] < 0 ? c.boltLifeWaterRate : 1)
      if (this.blife[i] <= 0) {
        this.bAlive[i] = 0
        continue
      }
      const len = Math.hypot(this.bvx[i], this.bvy[i], this.bvz[i]) * dt
      const n = Math.max(1, Math.ceil(len / SUBSTEP))
      const sdt = dt / n
      for (let k = 0; k < n; k++) {
        const ax = this.bx[i]
        const ay = this.by[i]
        const az = this.bz[i]
        const wasUnder = ay < 0
        this.bx[i] = ax + this.bvx[i] * sdt
        this.by[i] = ay + this.bvy[i] * sdt
        this.bz[i] = az + this.bvz[i] * sdt
        if (this.sweep(ax, ay, az, this.bx[i], this.by[i], this.bz[i])) {
          this.bAlive[i] = 0
          break
        }
        if (col.sphere(_d.set(this.bx[i], this.by[i], this.bz[i]), BOLT_R, _hit)) {
          this.bAlive[i] = 0
          break
        }
        if (!wasUnder && this.by[i] < 0) {
          this.bvx[i] *= c.waterEntryKeep
          this.bvy[i] *= c.waterEntryKeep
          this.bvz[i] *= c.waterEntryKeep
        }
      }
    }
  }

  /** segment a -> b against the live targets; pops the first one hit */
  private sweep(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const ex = bx - ax
    const ey = by - ay
    const ez = bz - az
    const l2 = ex * ex + ey * ey + ez * ez || 1e-9
    for (let i = 0; i < this.targets.length; i++) {
      const t = this.targets[i]
      if (!t.alive) continue
      const u = Math.max(0, Math.min(1, ((t.x - ax) * ex + (t.y - ay) * ey + (t.z - az) * ez) / l2))
      const dx = ax + ex * u - t.x
      const dy = ay + ey * u - t.y
      const dz = az + ez * u - t.z
      const R = t.r + config.shooting.hitMargin
      if (dx * dx + dy * dy + dz * dz > R * R) continue
      t.alive = false
      if (t.kind === 'air') {
        this.airDown++
        this.score += config.shooting.scoreAir
      } else {
        this.waterDown++
        this.score += config.shooting.scoreWater
      }
      if (this.lock === i) this.lock = -1
      const h = this.hitSerial++ % HIT_RING
      this.hitX[h] = t.x
      this.hitY[h] = t.y
      this.hitZ[h] = t.z
      this.hitWater[h] = t.kind === 'water' ? 1 : 0
      return true
    }
    return false
  }
}
