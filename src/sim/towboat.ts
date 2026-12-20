import { Quaternion, Vector3 } from 'three'
import { config } from '../game/config'
import { applyBuoyancy, buoyancyParamsFor, hullPoints, type BuoyancyParams } from './buoyancy'
import { RigidBody } from './rigidBody'
import { seabed, seabedHeightAt } from './seabed'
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
const _pf = new Vector3()
const _pv = new Vector3()
const _pl = new Vector3()
const DEG = Math.PI / 180

/**
 * Unmanned remote-controlled tow boat: rounded pod hull, water-jet nozzle at the stern,
 * standing plate off the stern (Phase 3) and a winch dome on the top-rear (Phase 4).
 * Body axes: forward = -Z, up = +Y, right = +X. Origin is the center of mass.
 */
export class TowBoat {
  readonly body: RigidBody
  /** Input targets in [-1, 1]. The sim reads these every step (throttle: +W / -S, steer: +right). */
  readonly controls = { throttle: 0, steer: 0, /** pitch axis: -1 nose down (ArrowDown), +1 nose up (ArrowUp): a pitch RATE command like the glider's stick; 0 = level, hold depth */ depthCmd: 0, /** the jet gives no thrust above this forward speed (m/s); the tow system sets it while a diver is on the line */ speedLimit: Infinity }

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

  // --- DIVE telemetry / pilot state (stage 2)
  /** ballast tank fill 0..1 (water adds weight, see config.towboat.ballast) */
  ballast = 0
  /** depth of the centre of mass below the water surface (m, negative = above it) */
  depth = 0
  /** 0..1: how far under the hull is (planing off, drag fully wetted, planes live) */
  deep = 0
  /** the depth command after the surface gate and the soft depth floor, -1..1 */
  depthCmdEff = 0
  /** plane deflection (rad, + = leading edge up on the bow pair; the stern pair is driven the opposite way) */
  planeAngle = 0
  /** pitch attitude (rad, + = nose up) and the target the pilot is flying to */
  pitch = 0
  pitchTarget = 0
  /** true while the pilot is holding the pitch attitude (under water, no key) */
  holding = false
  /** the hull is out of the water (no pilot authority at all) */
  airborne = false
  private lastCmd = 0
  /** the boat went under and has not yet been back on the surface for dwellMax s: it is a projectile when out of the water (no air-control assist) */
  dived = false
  private dwell = 0
  /** the lowest pitch the depth limits allow (rad, soft floor / max depth) */
  pitchLimit = -Math.PI / 2
  /** metres of water under the hull bottom (sea bed under and ahead of the boat) */
  seabedGap = 99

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
    this.ballast = 0
    this.depth = 0
    this.deep = 0
    this.depthCmdEff = 0
    this.planeAngle = 0
    this.pitch = 0
    this.pitchTarget = 0
    this.holding = false
    this.airborne = false
    this.lastCmd = 0
    this.dived = false
    this.dwell = 0
    this.pitchLimit = -Math.PI / 2
    this.seabedGap = 99
    this.controls.depthCmd = 0
    this.controls.speedLimit = Infinity
  }

  /** Ballast fill at which the fully submerged hull is exactly neutral (see config.towboat.ballast). */
  get neutralFill() {
    const c = config.towboat
    const bMax = (c.mass * c.hullMaxDepth) / config.buoyancy.draft // kg of water the saturated buoyancy supports
    return clamp((bMax - c.mass) / c.ballast.mass, 0, 1)
  }

  /**
   * PILOT LAYER, pitch: ATTITUDE HOLD. ArrowDown / ArrowUp move the pitch TARGET at pitchRateDeg (like the glider's W / S), clamped to
   * +-pitchMaxDeg; the dive planes fly the boat to that attitude and the boat goes where its nose points (hull alignment + cross-flow
   * drag). On release the pilot HOLDS the pitch the hull has at that moment: no levelling, no depth hold. The only things that override
   * the player are the soft depth limits below and the surface:
   *  - On the surface (centre shallower than surfaceDepth) Up does nothing. Out of the water (hull dry) NOTHING works: no plane
   *    authority, no attitude hold; the target just follows the attitude so it carries no stored torque into the landing.
   *  - The DEPTH LIMITS pull up: the descent rate is limited to margin / limitTau, where margin is the smaller of the water under the
   *    hull above `seabed.clearance` (looking ahead along the velocity) and the room above maxDepth. The lowest allowed pitch rises
   *    from steep-down through level to nose-up as the margin runs out, and the target is pushed up to it (a firm pull-up, then the
   *    player's pitch is whatever the pull-up left).
   */
  private pilotPitch(dt: number) {
    const c = config.towboat
    const dv = c.dive
    const b = this.body
    const maxP = dv.pitchMaxDeg * DEG
    const U = Math.max(this.forwardSpeed, 0)
    const Ue = Math.max(U, 4)
    const onSurface = this.depth < dv.surfaceDepth
    this.airborne = this.submerged < 0.05
    let cmd = clamp(this.controls.depthCmd, -1, 1)
    if (cmd > 0 && onSurface) cmd = 0 // on the surface only ArrowDown does anything
    if (this.airborne) cmd = 0 // out of the water nothing steers the boat
    this.depthCmdEff = cmd

    // --- soft depth limits: the lowest pitch the boat may fly
    const lowest = b.pos.y - 0.45 // hull bottom
    let gap = lowest - seabedHeightAt(b.pos.x, b.pos.z)
    const la = dv.lookAhead
    if (Math.abs(b.vel.x) + Math.abs(b.vel.z) > 0.5) {
      for (let k = 1; k <= 2; k++) {
        const f = k * 0.5 * la
        gap = Math.min(gap, lowest - seabedHeightAt(b.pos.x + b.vel.x * f, b.pos.z + b.vel.z * f))
      }
    }
    this.seabedGap = gap
    const margin = Math.min(gap - seabed.clearance, dv.maxDepth - this.depth)
    const allowed = margin / dv.limitTau // m/s the boat may still sink
    const sMax = Math.sin(maxP)
    this.pitchLimit = -Math.asin(clamp(allowed / Ue, -sMax, sMax))

    // --- the target
    if (cmd !== 0) {
      this.pitchTarget += cmd * dv.pitchRateDeg * DEG * dt
    } else if (this.deep < 0.5 || this.airborne) {
      this.pitchTarget = this.pitch // no hold at the surface or in the air: it follows the hull
    } else if (this.lastCmd !== 0) {
      this.pitchTarget = this.pitch // released: hold the attitude the hull has now
    }
    this.lastCmd = cmd
    this.holding = this.deep >= 0.5 && !this.airborne && cmd === 0
    this.pitchTarget = clamp(this.pitchTarget, -maxP, maxP)
    // the pull-up (only under water)
    if (!this.airborne && this.deep > 0.3 && this.pitchTarget < this.pitchLimit) this.pitchTarget = this.pitchLimit
  }

  /**
   * PILOT LAYER, tank valves. The player never drives the ballast. The valves only make the hull neutral:
   *  - dive intent on the surface (nose commanded below floodPitchDeg) or the centre under water: flood toward neutral buoyancy;
   *  - surfaced with no dive intent: blow the tanks back to empty;
   *  - surfacing (nose up, shallower than blowDepth) or out of the water: blow (compressed air), so the hull arrives at the surface
   *    light enough to float, plane or fly a clean arc;
   *  - LOW SPEED (below about lowSpeed m/s the planes cannot fly the boat): a trim around neutral from the pitch the boat is held
   *    at (nose down = a little heavy), so a standstill boat still sinks slowly or rises slowly. It fades out above lowSpeed + band.
   */
  private pilotBallast(dt: number) {
    const c = config.towboat
    const dv = c.dive
    const bl = c.ballast
    const maxP = dv.pitchMaxDeg * DEG
    if (this.airborne) {
      this.ballast = approach(this.ballast, 0, bl.blowRate, dt)
      return
    }
    const intentDown = this.pitchTarget < -bl.floodPitchDeg * DEG && this.controls.depthCmd < 0
    // flooding is started by Down on the surface only (waves wash a surface boat 0.3 m under all the time); once the tanks hold water
    // the centre under water keeps them flooding toward neutral
    const under = this.depth > 0.3 && this.ballast > 0.05
    if (!under && !intentDown) {
      this.ballast = approach(this.ballast, 0, bl.surfaceBlowRate, dt)
      return
    }
    if (this.depth < bl.blowDepth && this.pitchTarget > bl.surfaceBlowPitchDeg * DEG) {
      this.ballast = approach(this.ballast, 0, bl.blowRate, dt)
      return
    }
    const U = Math.max(this.forwardSpeed, 0)
    const slow = 1 - smooth01((U - bl.lowSpeed) / bl.lowSpeedBand)
    const target = clamp(this.neutralFill + slow * ((-bl.intentFill * this.pitchTarget) / maxP), 0, 1)
    this.ballast = approach(this.ballast, target, target > this.ballast ? bl.floodRate : bl.blowRate, dt)
  }

  /**
   * DIVE PLANES. Pilot layer: a PD loop (gain-scheduled by (refSpeed / v)^schedPow) turns the error to the pitch target into a plane deflection. The
   * planes themselves are real hydrofoils: lift = 1/2 rho V^2 S CL(alpha) at the plane's point, perpendicular to the water-relative
   * velocity there. Bow pair deflected up, stern pair down = nose up. They are wet-gated by their own depth, and they act when the hull
   * is deep OR Down is held (so a planing boat can be pitched into the water).
   */
  private divePlanes(dt: number, t: number) {
    const c = config.towboat
    const dv = c.dive
    const pc = c.planes
    const b = this.body
    // pitch attitude (nose up +) and pitch rate (about the body x axis)
    _dir.set(0, 0, -1).applyQuaternion(b.quat)
    this.pitch = Math.asin(clamp(_dir.y, -1, 1))
    const dMax = (pc.maxDeg * Math.PI) / 180
    const u = Math.max(this.forwardSpeed, 0)
    const sched = u > dv.refSpeed ? Math.pow(dv.refSpeed / u, dv.schedPow) : 1
    const cmd = clamp((dv.pitchKp * (this.pitchTarget - this.pitch) - dv.pitchKd * _wLoc.x) * sched, -dMax, dMax)
    this.planeAngle = approach(this.planeAngle, cmd, pc.rate, dt)
    const auth = Math.max(this.deep, clamp(-this.depthCmdEff, 0, 1)) // on the surface only while Down is held
    if (auth < 0.001) return
    for (let k = 0; k < 2; k++) {
      const delta = k === 0 ? this.planeAngle : -this.planeAngle // bow, stern
      _pl.set(0, pc.y, k === 0 ? pc.bowZ : pc.sternZ)
      b.localToWorld(_pl, _p)
      const wet = clamp((heightAt(_p.x, _p.z, t) - _p.y) / pc.wetRamp, 0, 1) * auth
      if (wet <= 0) continue
      b.pointVelocity(_p, _pv)
      waterVelocityAt(_p.x, _p.z, t, _wv)
      _pv.x -= _wv.x
      _pv.y -= _wv.y
      _pv.z -= _wv.z
      b.worldToLocalDir(_pv, _pf)
      const pu = -_pf.z // forward flow speed over the plane
      const pw = _pf.y // vertical (+ up)
      if (pu < 0.2) continue
      const q2 = pu * pu + pw * pw
      const alpha = delta - Math.atan2(pw, pu)
      const cl = pc.clMax * Math.tanh((pc.clAlpha * alpha) / pc.clMax)
      const lift = 0.5 * pc.rho * q2 * pc.area * cl * wet
      const inv = 1 / Math.sqrt(q2)
      // perpendicular to the velocity, upward: (0, u, w) / |V| in the local frame (velocity direction is (0, w, -u))
      _t.set(0, pu * inv * lift, pw * inv * lift)
      b.addForceAtPoint(b.dirToWorld(_t, _fw), _p)
    }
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

    // --- how deep (centre of mass below the unfiltered surface) and the pilot's tank valves
    const dv = c.dive
    this.depth = heightAt(b.pos.x, b.pos.z, t) - b.pos.y
    // "deep" = the hull TOP is under (mean over four top corners, unfiltered surface): a boat riding waves never trips it
    let topUnder = 0
    for (let i = 0; i < 4; i++) {
      _pt.set(i < 2 ? -0.5 * (c.width - 0.2) : 0.5 * (c.width - 0.2), c.bottomY + c.height, i % 2 === 0 ? -0.5 * (c.length - 0.4) : 0.5 * (c.length - 0.4))
      b.localToWorld(_pt, _p)
      topUnder += clamp((heightAt(_p.x, _p.z, t) - _p.y - dv.deepStart) / dv.deepRamp, 0, 1)
    }
    // ... and only with flooded tanks: an empty boat is a surface craft, however much green water crosses its deck
    this.deep = smooth01(topUnder / 4) * smooth01(this.ballast / dv.deepMinFill)
    // a boat that has been under (a projectile that lands, see `dived`) with its top under again is a submerged hull whatever its tanks hold:
    // its centre of buoyancy is the hull volume centre (a righting moment), so a nose-first landing does not tumble
    const cbDeep = Math.max(this.deep, this.dived ? smooth01(topUnder / 4) : 0)
    this.pilotPitch(dt)
    this.pilotBallast(dt)
    const deep = this.deep

    // --- gravity (hull + ballast water) + buoyancy
    b.addForce(_g.set(0, -(b.mass + this.ballast * c.ballast.mass) * g, 0))
    buoyancyParamsFor(b.mass, this.pts.length, { ...config.buoyancy, dampingRatio: c.hullDampingRatio, maxDepth: c.hullMaxDepth }, g, this.buoyancy)
    this.buoyancy.dampingHorizontal = 0 // horizontal water forces come from the hull drag model below
    // the surface-wave heave dashpot is radiation damping: it is gone when fully under (cross-flow drag takes over)
    // ... and a projectile leaving the water keeps its momentum: the dashpots are wave damping (small waves, small speeds), not a brake
    //     on a 10 m/s exit (they would be 20+ kN)
    const exitK = this.dived ? dv.exitDampFactor : 1
    this.buoyancy.dampingVertical *= (1 - deep) * exitK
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
    applyBuoyancy(b, this.pts, this.buoyancy, t, () => this.surfH[surfIdx++], cbDeep * (dv.centreOfBuoyancyY - c.bottomY))

    // wetness (smooth 0..1)
    let wet = 0
    for (let i = 0; i < np; i++) {
      b.localToWorld(this.pts[i], _p)
      const d = this.surfH[i] - _p.y
      wet += clamp(d / WET_RAMP, 0, 1)
    }
    const s = wet / this.pts.length
    // PROJECTILE flag: a boat that has been under water leaves the surface as a ballistic body (no air-control assist, no smoothed
    // hydrodynamic forces lingering in the air) until it has been floating on the surface for dwellMax s
    if (this.deep > 0.5) {
      this.dived = true
      this.dwell = 0
    } else if (this.dived) {
      this.dwell = s > 0.5 ? this.dwell + dt : 0
      if (this.dwell > dv.dwellMax) this.dived = false
    }
    this.submerged = s
    if (!this.immersionInit) {
      this.immersion = s
      this.immersionSlow = s
      this.immersionInit = true
    }
    this.immersion += (s - this.immersion) * (1 - Math.exp(-dt / c.immersionTau))
    this.immersionSlow += (s - this.immersionSlow) * (1 - Math.exp(-dt / 1.5))
    // hydrodynamic forces act on the smoothed immersion; `s` stays instantaneous for the air-time stabilizer
    const sw = this.dived ? Math.min(s, this.immersion) : this.immersion // a projectile feels the water only where it actually is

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
    // no planing lift once the hull is under
    const plane = smooth01((fwd - c.planeStart) / (c.planeFull - c.planeStart)) * (1 - deep)
    // planing state: on plane and recently in the water (the smoothed immersion fades it out over a long flight)
    const pl = plane * smooth01(sw / 0.4)
    this.planing = pl

    // a planing hull keeps a roughly constant wetted area: its drag / lift / rudder follow speed and trim, not the
    // momentary wave contact of the point samples (which made the hull skip and the speed surge)
    let wd = sw + (Math.max(c.planeWetFraction, this.immersionSlow) - sw) * pl
    wd += (1 - wd) * deep // fully under: the whole hull is wet

    // --- hydrodynamic drag (body frame, water only)
    if (wd > 0) {
      let qf = c.dragForward * (1 - (1 - c.planeDragFactor) * plane)
      qf += (dv.dragForwardSub - qf) * deep
      const fz = -(c.dragForwardLinear + qf * Math.abs(_vLoc.z)) * _vLoc.z
      const dragV = c.dragVertical + (dv.dragVerticalSub - c.dragVertical) * deep
      const fy = -dragV * Math.abs(_vLoc.y) * _vLoc.y
      _f.set(0, fy * (1 - deep), fz).multiplyScalar(wd)
      b.addForce(b.dirToWorld(_f, _fw))
      if (deep > 0) {
        // HULL ALIGNMENT: under water the cross-flow force acts aft of the centre, so a velocity off the nose weathervanes the hull
        // onto it (and the velocity follows the nose)
        _f.set(0, fy * deep * wd, 0)
        _p.set(0, 0, dv.alignOffset)
        b.localToWorld(_p, _pt)
        b.addForceAtPoint(b.dirToWorld(_f, _fw), _pt)
      }
      // heave damping: a dashpot at every hull point against the water's vertical motion (world axis, so the planing trim
      // angle cannot feed it; per point, so it also damps pitch/roll and cannot pitch-pole the hull)
      const cp = (c.heaveDamp * sw * (1 - deep) * exitK) / this.pts.length
      for (let i = 0; i < this.pts.length; i++) {
        b.localToWorld(this.pts[i], _p)
        b.pointVelocity(_p, _t)
        b.addForceAtPoint(_f.set(0, -cp * (_t.y - _wv.y), 0), _p)
      }
      // keel: lateral force at an aft center of pressure (weathervane stability)
      const latQ = c.dragLateral + (dv.dragLateralSub - c.dragLateral) * deep
      const fx = -(c.dragLateralLinear + latQ * Math.abs(_vLoc.x)) * _vLoc.x * Math.max(sw, deep)
      _f.set(fx, 0, 0)
      b.dirToWorld(_f, _fw)
      _p.set(0, 0, c.keelOffset + (dv.alignOffset - c.keelOffset) * deep)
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
      const tauZ = c.lean * _wLoc.y * speedAbs * sw * (1 - deep) // the scripted lean fades out when submerged
      // angular water damping
      _t.set(-c.pitchDamp * _wLoc.x * sw, tauY - c.yawDamp * _wLoc.y * s, tauZ - c.rollDamp * _wLoc.z * sw)
      b.addTorque(b.dirToWorld(_t, _fw))
    }
    if (s < 1 && !this.dived) {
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

    // --- dive planes (pilot PD + real hydrofoil lift)
    this.divePlanes(dt, t)

    // --- thrust at the nozzle (only while the nozzle is below the surface)
    b.localToWorld(this.nozzlePoint, _p)
    const nd = surface(_p.x, _p.z, t) - _p.y
    const nwNow = clamp(nd / WET_RAMP, 0, 1)
    // the jet's intake keeps feeding for a moment after the nozzle skims a wave top (no thrust flicker)
    this.nozzleWet = nwNow >= this.nozzleWet || this.dived ? nwNow : this.nozzleWet + (nwNow - this.nozzleWet) * (1 - Math.exp(-dt / c.nozzleTau))
    // a planing hull keeps its stern jet fed through a short flight, matching the drag it keeps (steady speed)
    // (not when heeled over: a stern that lifts out in a hard turn really does lose its thrust, which eases the hull back up)
    _dir.set(0, 1, 0).applyQuaternion(b.quat)
    const nw = Math.max(this.nozzleWet, this.deep, this.planing * c.planeNozzleWet * clamp((_dir.y - 0.85) / 0.1, 0, 1))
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
      mag *= clamp(1 - (this.forwardSpeed - this.controls.speedLimit), 0, 1) // tow speed cap (dive pose on the line)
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
