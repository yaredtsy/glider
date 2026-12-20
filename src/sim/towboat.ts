import { Quaternion, Vector3 } from 'three'
import { config } from '../game/config'
import { applyBuoyancy, buoyancyParamsFor, hullPoints, type BuoyancyParams } from './buoyancy'
import { RigidBody } from './rigidBody'
import { heightAt, waterVelocityAt } from './waves'

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x)
const smooth01 = (x: number) => {
  const t = clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}
/** Move `cur` toward `target` by at most `rate * dt`. */
const approach = (cur: number, target: number, rate: number, dt: number) => {
  const d = target - cur
  const m = rate * dt
  return Math.abs(d) <= m ? target : cur + Math.sign(d) * m
}

/** half-count of the along-heading taps the planing hull averages the surface over (2 * taps + 1 samples) */
const FILTER_TAPS = 2

/** depth over which a point/nozzle counts as fully wet (m) */
const WET_RAMP = 0.1

const _wv = { x: 0, y: 0, z: 0 }
const _vRel = new Vector3()
const _vLoc = new Vector3()
const _wLoc = new Vector3()
const _f = new Vector3()
const _fw = new Vector3()
const _p = new Vector3()
const _t = new Vector3()
const _g = new Vector3()
const _dir = new Vector3()
const _pt = new Vector3()
const AXIS_Y = new Vector3(0, 1, 0)

/**
 * Unmanned remote-controlled tow boat: rounded pod hull, water-jet nozzle at the stern,
 * standing plate off the stern (Phase 3) and a winch dome on the top-rear (Phase 4).
 * Body axes: forward = -Z, up = +Y, right = +X. Origin is the center of mass.
 */
export class TowBoat {
  readonly body: RigidBody
  /** Input targets in [-1, 1]. The sim reads these every step (throttle: +W / -S, steer: +right). */
  readonly controls = { throttle: 0, steer: 0 }

  /** Smoothed values actually applied (also used by the mesh/HUD). */
  throttle = 0
  steer = 0

  // Local attachment points for later phases.
  readonly nozzlePoint = new Vector3()
  readonly plateStandPoint = new Vector3(0, 0.0, 2.0)
  readonly winchPoint = new Vector3(0, 0.55, 1.15)

  // Telemetry (read by HUD / FX / tests)
  speed = 0
  forwardSpeed = 0
  yawRate = 0
  /** 0..1 average wetness of the hull points */
  submerged = 0
  /** 0..1 planing factor */
  planing = 0
  /** 0..1 nozzle immersion */
  nozzleWet = 0
  /** low-passed hull immersion (0..1): what the hydrodynamic drag / planing lift act on, so momentary wave contact of the
   *  point samples cannot make the hull skip or the speed surge */
  immersion = 0
  private immersionInit = false
  /** the same immersion, slowly averaged: a deeply heeled turn wets more hull than the straight-run reference */
  private immersionSlow = 0

  readonly points: Vector3[]
  private buoyancy: BuoyancyParams = { k: 0, dampingVertical: 0, dampingHorizontal: 0, maxDepth: 0 }
  private dimKey = ''
  private pts: Vector3[] = []
  /** per-step scratch: filtered surface height under each hull point */
  private readonly surfH = new Float64Array(16)

  constructor() {
    const c = config.towboat
    this.body = new RigidBody(c.mass, new Vector3(1, 1, 1))
    this.points = this.pts
    this.refreshGeometry()
    this.reset()
  }

  /** Rebuild the buoyancy points / inertia when the tunable dimensions change. */
  private refreshGeometry() {
    const c = config.towboat
    const key = `${c.mass}|${c.width}|${c.length}|${c.height}|${c.bottomY}|${c.inertiaScale}|${c.nozzleY}|${c.nozzleZ}`
    if (key === this.dimKey) return
    this.dimKey = key
    this.pts.length = 0
    for (const p of hullPoints(c.width - 0.2, c.length - 0.2, c.bottomY)) this.pts.push(p)
    this.body.mass = c.mass
    this.body.invMass = 1 / c.mass
    RigidBody.boxInertia(c.mass, c.width, c.height, c.length, this.body.inertia).multiplyScalar(c.inertiaScale)
    this.nozzlePoint.set(0, c.nozzleY, c.nozzleZ)
  }

  /** Rest pose on calm water at (x, z), heading -Z. */
  reset(pos?: Vector3, quat?: Quaternion) {
    const c = config.towboat
    const p = _pt.set(pos?.x ?? 0, 0, pos?.z ?? 0)
    p.y = pos ? pos.y : heightAt(p.x, p.z, 0) - c.bottomY - config.buoyancy.draft
    this.body.reset(p, quat)
    this.throttle = 0
    this.steer = 0
    this.speed = this.forwardSpeed = this.yawRate = 0
    this.submerged = this.planing = this.nozzleWet = 0
    this.immersion = 0
    this.immersionInit = false
    this.immersionSlow = 0
  }

  /** Advance one fixed step including integration. `t` is world time. */
  step(dt: number, t: number) {
    this.applyForces(dt, t)
    this.body.integrate(dt)
  }

  /**
   * Smooth the inputs and accumulate every force/torque (gravity, buoyancy, hydro, thrust) into the body,
   * WITHOUT integrating. The tow system holds these constant and substeps the integration with the rope.
   */
  applyForces(dt: number, t: number) {
    this.refreshGeometry()
    const c = config.towboat
    const b = this.body
    const g = config.sim.gravity

    // --- input smoothing
    const tt = clamp(this.controls.throttle, -1, 1)
    const st = clamp(this.controls.steer, -1, 1)
    const rising = Math.abs(tt) > Math.abs(this.throttle)
    this.throttle = approach(this.throttle, tt, rising ? c.throttleRise : c.throttleFall, dt)
    this.steer = approach(this.steer, st, c.steerRate, dt)

    // --- gravity + buoyancy
    b.addForce(_g.set(0, -b.mass * g, 0))
    buoyancyParamsFor(b.mass, this.pts.length, { ...config.buoyancy, dampingRatio: c.hullDampingRatio, maxDepth: c.hullMaxDepth }, g, this.buoyancy)
    this.buoyancy.dampingHorizontal = 0 // horizontal water forces come from the hull drag model below
    // a planing hull rides the swell, not the chop: its footprint averages the surface along its heading
    _dir.set(0, 0, -1).applyQuaternion(b.quat)
    const hx = _dir.x
    const hz = _dir.z
    const hl = Math.hypot(hx, hz) || 1
    const reach = c.planeFilterLen * smooth01((this.forwardSpeed - c.planeStart) / (c.planeFull - c.planeStart))
    const surface = (x: number, z: number, tt: number) => {
      if (reach < 0.05) return heightAt(x, z, tt)
      let h = 0
      for (let k = -FILTER_TAPS; k <= FILTER_TAPS; k++) h += heightAt(x + (hx / hl) * reach * (k / FILTER_TAPS), z + (hz / hl) * reach * (k / FILTER_TAPS), tt)
      return h / (2 * FILTER_TAPS + 1)
    }
    // the (filtered) surface under every hull point is evaluated ONCE per step and shared by the buoyancy and the wetness
    // pass (it used to be sampled twice: 2 x 8 points x 9 taps)
    const np = this.pts.length
    for (let i = 0; i < np; i++) {
      b.localToWorld(this.pts[i], _p)
      this.surfH[i] = surface(_p.x, _p.z, t)
    }
    let surfIdx = 0
    applyBuoyancy(b, this.pts, this.buoyancy, t, () => this.surfH[surfIdx++])

    // wetness (smooth 0..1)
    let wet = 0
    for (let i = 0; i < np; i++) {
      b.localToWorld(this.pts[i], _p)
      const d = this.surfH[i] - _p.y
      wet += clamp(d / WET_RAMP, 0, 1)
    }
    const s = wet / this.pts.length
    this.submerged = s
    if (!this.immersionInit) {
      this.immersion = s
      this.immersionSlow = s
      this.immersionInit = true
    }
    this.immersion += (s - this.immersion) * (1 - Math.exp(-dt / c.immersionTau))
    this.immersionSlow += (s - this.immersionSlow) * (1 - Math.exp(-dt / 1.5))
    // hydrodynamic forces act on the smoothed immersion; `s` stays instantaneous for the air-time stabilizer
    const sw = this.immersion

    // --- velocities relative to the water, in the body frame
    waterVelocityAt(b.pos.x, b.pos.z, t, _wv)
    _vRel.set(b.vel.x - _wv.x, b.vel.y - _wv.y, b.vel.z - _wv.z)
    b.worldToLocalDir(_vRel, _vLoc)
    b.worldToLocalDir(b.angVel, _wLoc)
    const fwd = -_vLoc.z
    this.forwardSpeed = fwd
    this.speed = b.vel.length()
    this.yawRate = b.angVel.y

    // planing factor
    const plane = smooth01((fwd - c.planeStart) / (c.planeFull - c.planeStart))
    // planing state: on plane and recently in the water (the smoothed immersion fades it out over a long flight)
    const pl = plane * smooth01(sw / 0.4)
    this.planing = pl

    // a planing hull keeps a roughly constant wetted area: its drag / lift / rudder follow speed and trim, not the
    // momentary wave contact of the point samples (which made the hull skip and the speed surge)
    const wd = sw + (Math.max(c.planeWetFraction, this.immersionSlow) - sw) * pl

    // --- hydrodynamic drag (body frame, water only)
    if (wd > 0) {
      const qf = c.dragForward * (1 - (1 - c.planeDragFactor) * plane)
      const fz = -(c.dragForwardLinear + qf * Math.abs(_vLoc.z)) * _vLoc.z
      const fy = -c.dragVertical * Math.abs(_vLoc.y) * _vLoc.y
      _f.set(0, fy, fz).multiplyScalar(wd)
      b.addForce(b.dirToWorld(_f, _fw))
      // heave damping: a dashpot at every hull point against the water's vertical motion (world axis, so the planing trim
      // angle cannot feed it; per point, so it also damps pitch/roll and cannot pitch-pole the hull)
      const cp = (c.heaveDamp * sw) / this.pts.length
      for (let i = 0; i < this.pts.length; i++) {
        b.localToWorld(this.pts[i], _p)
        b.pointVelocity(_p, _t)
        b.addForceAtPoint(_f.set(0, -cp * (_t.y - _wv.y), 0), _p)
      }
      // keel: lateral force at an aft center of pressure (weathervane stability)
      const fx = -(c.dragLateralLinear + c.dragLateral * Math.abs(_vLoc.x)) * _vLoc.x * sw
      _f.set(fx, 0, 0)
      b.dirToWorld(_f, _fw)
      _p.set(0, 0, c.keelOffset)
      b.localToWorld(_p, _p)
      b.addForceAtPoint(_fw, _p)
    }
    if (sw > 0) {
      // planing dynamic lift + bow-up pitch
      if (plane > 0) {
        b.addForce(_f.set(0, c.planeLiftFrac * b.mass * g * plane * sw, 0))
        b.addTorque(b.dirToWorld(_t.set(c.planePitchTorque * plane * sw, 0, 0), _fw))
      }

      // rudder/keel yaw (turns slowly with no throttle) and scripted lean into the turn
      const tauY = -c.rudder * this.steer * fwd * sw
      const speedAbs = Math.hypot(_vLoc.x, _vLoc.z)
      const tauZ = c.lean * _wLoc.y * speedAbs * sw
      // angular water damping
      _t.set(-c.pitchDamp * _wLoc.x * sw, tauY - c.yawDamp * _wLoc.y * s, tauZ - c.rollDamp * _wLoc.z * sw)
      b.addTorque(b.dirToWorld(_t, _fw))
    }
    if (s < 1) {
      const air = 1 - s
      _t.copy(b.angVel).multiplyScalar(-c.airAngDamp * air)
      // arcade air control: weathervane the hull along its flight path and level it out,
      // so crest jumps land bow-down-ish instead of tumbling
      if (this.speed > 3) {
        _dir.set(0, 0, -1).applyQuaternion(b.quat)
        _f.copy(b.vel).divideScalar(this.speed)
        _fw.crossVectors(_dir, _f)
        _t.addScaledVector(_fw, c.airAlign * air * Math.min(1, this.speed / 10))
      }
      _dir.set(0, 1, 0).applyQuaternion(b.quat)
      _fw.crossVectors(_dir, AXIS_Y)
      _t.addScaledVector(_fw, c.airLevel * air)
      b.addTorque(_t)
    }

    // --- thrust at the nozzle (only while the nozzle is below the surface)
    b.localToWorld(this.nozzlePoint, _p)
    const nd = surface(_p.x, _p.z, t) - _p.y
    const nwNow = clamp(nd / WET_RAMP, 0, 1)
    // the jet's intake keeps feeding for a moment after the nozzle skims a wave top (no thrust flicker)
    this.nozzleWet = nwNow >= this.nozzleWet ? nwNow : this.nozzleWet + (nwNow - this.nozzleWet) * (1 - Math.exp(-dt / c.nozzleTau))
    // a planing hull keeps its stern jet fed through a short flight, matching the drag it keeps (steady speed)
    // (not when heeled over: a stern that lifts out in a hard turn really does lose its thrust, which eases the hull back up)
    _dir.set(0, 1, 0).applyQuaternion(b.quat)
    const nw = Math.max(this.nozzleWet, this.planing * c.planeNozzleWet * clamp((_dir.y - 0.85) / 0.1, 0, 1))
    if (nw > 0 && this.throttle !== 0) {
      const ang = this.steer * ((c.nozzleMaxAngleDeg * Math.PI) / 180)
      _dir.set(0, 0, -1).applyAxisAngle(AXIS_Y, ang)
      let mag = (this.throttle >= 0 ? this.throttle : this.throttle * c.reverseFactor) * c.maxThrust
      // speed hold: a governor for the CURRENT (ramped) throttle. Extra thrust (up to speedHoldMax) holds throttle * speedHoldTarget
      // so towing does not slow the boat, and thrust fades out above that speed (top speed ~100 km/h). With the key
      // released the throttle, hence the target, ramps to 0 and the boat coasts on drag.
      if (this.throttle > 0) {
        const vTarget = this.throttle * c.speedHoldTarget
        mag += clamp(c.speedHoldGain * (vTarget - this.forwardSpeed), 0, c.speedHoldMax)
        mag *= clamp(1 - (this.forwardSpeed - vTarget) / c.speedHoldFade, 0, 1)
      }
      mag *= nw
      b.dirToWorld(_dir.multiplyScalar(mag), _f)
      // the thrust line passes through the centre-of-mass height (trim-compensated jet): a big thrust at a low nozzle
      // would otherwise pitch the bow up and launch the hull off the water at high speed
      _pt.copy(this.nozzlePoint)
      _pt.y = c.thrustLineY
      b.localToWorld(_pt, _p)
      b.addForceAtPoint(_f, _p)
    }
  }

  /** World position of the rider stand point. */
  plateWorld(out: Vector3): Vector3 {
    return this.body.localToWorld(this.plateStandPoint, out)
  }
  /** World position of the winch cable exit. */
  winchWorld(out: Vector3): Vector3 {
    return this.body.localToWorld(this.winchPoint, out)
  }
}
