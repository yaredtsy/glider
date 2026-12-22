import { MathUtils, Quaternion, Vector3 } from 'three'
import { config } from '../game/config'
import { effectiveWingFactor, featherDiveBlend } from './gliderKinematics'
import type { RiderState } from './rider'
import { RigidBody } from './rigidBody'
import type { TowBoat } from './towboat'
import type { TowedBody } from './towedBody'
import { heightAt, waterVelocityAt } from './waves'

const clamp = MathUtils.clamp
const DEG = Math.PI / 180
const smooth01 = (x: number) => {
  const t = clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}

const _wv = { x: 0, y: 0, z: 0 }
const _vb = new Vector3()
const _wl = new Vector3()
const _fl = new Vector3()
const _tl = new Vector3()
const _fw = new Vector3()
const _tw = new Vector3()
const _up = new Vector3()
const _p = new Vector3()
const _r = new Vector3()
const _vp = new Vector3()
const _f = new Vector3()
const _qi = new Quaternion()
const _m = new Vector3()
const _hv = new Vector3()
const _hf = new Vector3()
const _hw = new Vector3()

export type CrashReason = '' | 'impact' | 'tumble' | 'wing' | 'obstacle'

/** water contact points in the rig (hips) frame, with the share of the support each carries */
const CONTACT: { x: number; y: number; z: number; w: number; tip: boolean }[] = [
  { x: 0, y: -0.15, z: -0.55, w: 0.45, tip: false },
  { x: 0, y: -0.15, z: -0.15, w: 0.45, tip: false },
  { x: -1.3, y: 0.15, z: 0.1, w: 0.05, tip: true },
  { x: 1.3, y: 0.15, z: 0.1, w: 0.05, tip: true },
]

/**
 * The flying rider + angel-jet glider. One 6-DOF body (origin = centre of mass). Body frame: forward -Z,
 * up +Y, right +X, the same as the rider rig, so the mesh takes the quaternion directly.
 *
 * Aero (PLAN 4.4): alpha / beta from the air-relative velocity in the body frame; CL linear to the stall,
 * then a soft blend to a flat-plate curve; CD = CD0 + k CL^2 with the same blend; a side force from beta.
 * Wing area scales with `effectiveWingFactor(fold)`, so a packed or folding wing gives little lift.
 * Torques (q = 1/2 rho V^2, all scaled by the fold factor): pitch stiffness toward the trim alpha, yaw
 * weathervane, roll auto-level spring + dihedral, damping on all axes; W/S, A/D add elevon torques.
 * Because the roll spring is always on, A/D command a bank angle (bank = rollControl / rollLevel * input).
 */
export class Glider implements TowedBody {
  active = false
  readonly body = new RigidBody(config.glider.flight.mass, new Vector3(35, 40, 15))
  readonly attach = new Vector3()
  /** pitch / roll commands (-1..1, smoothed by the game): W = +pitch (nose up), D = +roll (right bank) */
  pitchCmd = 0
  rollCmd = 0
  /** true while LAUNCHING: arcade lift assist (fraction of weight, fading out as the wings open) */
  launching = false

  /** held non-rope force / torque (world) for the current step */
  readonly force = new Vector3()
  readonly torque = new Vector3()
  /** CG -> rope mount, glider frame */
  readonly mountLocal = new Vector3()
  /** CG offset from the rig origin, glider frame */
  readonly cg = new Vector3()

  // kinematic docking
  kinematic = false
  readonly dockPos = new Vector3()
  readonly dockVel = new Vector3()
  readonly dockQuat = new Quaternion()
  dockRate = 6

  // telemetry
  airspeed = 0
  /** angle of attack / sideslip (rad) */
  alpha = 0
  beta = 0
  /** bank, + = right wing down (rad); pitch attitude, + = nose up (rad) */
  bank = 0
  pitchAngle = 0
  altitude = 0
  /** vertical speed (m/s, + up) */
  climb = 0
  stalled = false
  stallWarn = false
  foldFactor = 0
  cl = 0
  wet = 0
  /** rope elevation above the boat's horizontal plane and azimuth off the wake (rad), set by the tow system */
  ropeElevation = 0
  ropeAzimuth = 0
  /** 0 (slack) .. 1 (taut) */
  ropeTaut = 0
  /** winch pay-out speed (m/s, + = paying out), set by the tow system */
  ropeLenRate = 0
  /** winch -> mount distance (m) */
  ropeDist = 10
  /** rope length minus winch -> mount distance (m, + = slack) */
  ropeSlack = 0
  /** boat horizontal velocity (set by the tow system) */
  boatVelX = 0
  boatVelY = 0
  boatVelZ = 0
  /** boat position (world x, z), set by the tow system */
  boatPosX = 0
  boatPosZ = 0
  /** unit vector winch -> mount */
  ropeDirX = 0
  ropeDirY = 0
  ropeDirZ = 0
  /** 0..1 how far past the kite window edge (0 = inside, 1 = at the edge limit); telemetry */
  windowEdge = 0
  /** altitude hold (autopilot on the commanded alpha while there is no W/S input): held altitude (m, world y), integral term (rad) */
  holdY = 0
  holdI = 0
  /** true while the autopilot is in charge (no pitch input) */
  holdActive = false
  /** boat speed (m/s) below which this glider can no longer carry its weight at the autopilot's alpha limit (set each step) */
  minTowSpeed = 18
  /** HUD hint: the autopilot is out of alpha and the glider is still sinking (the tow is too slow to carry it) */
  lowSpeed = false
  private lowTimer = 0
  /** depth of the tow boat's centre below the surface (m, set by the tow system): the dive rules key off it */
  boatDepth = 0
  /** the tow boat is under water (its hull top is below the surface, tanks flooded), set by the tow system */
  boatUnder = false
  /** rider is in the dive pose (rider.dive above underwater.foldedDive): no planing, no splashdown, no crash test */
  folded = false
  /** 0..1 how far the dive pose has switched the medium-aware forces on */
  diveGate = 0
  /** density of the medium at the centre (kg/m3), telemetry */
  rho = 1.2
  /** SELF-DIVE: seconds S has been held in the commit zone (low, sinking, fast), and the latch once it is committed (the wings fold, the S helpers stand down) */
  selfTimer = 0
  selfDive = false
  /** floating / skimming on the water (a gentle splashdown, not a crash) */
  splashed = false
  private splashTime = 0
  crashed = false
  crashReason: CrashReason = ''

  private lastFold = -1
  private readonly p0 = new Vector3()
  private readonly q0 = new Quaternion()

  constructor(readonly rider: RiderState) {
    this.refreshGeometry()
  }

  get pos() {
    return this.body.pos
  }

  private refreshGeometry() {
    const c = config.glider.flight
    const b = this.body
    b.mass = c.mass
    b.invMass = 1 / c.mass
    b.inertia.set(c.inertia[0], c.inertia[1], c.inertia[2])
    this.cg.fromArray(c.cg)
    this.mountLocal.copy(this.rider.mountPoint).sub(this.cg)
  }

  /** Visual hips -> CG offset in the rig's (blended) glider frame: the glider frame is pitched up by (1 - pose) * 90 deg. */
  hipsToCg(out: Vector3): Vector3 {
    const th = (1 - this.rider.poseEased) * Math.PI * 0.5
    const s = Math.sin(th)
    const c = Math.cos(th)
    // Rx(th) * cg
    return out.set(this.cg.x, this.cg.y * c - this.cg.z * s, this.cg.y * s + this.cg.z * c)
  }

  /** World position of the standing hips on the boat plate. */
  standingHips(boat: TowBoat, out: Vector3): Vector3 {
    const ps = boat.plateStandPoint
    _m.set(ps.x, ps.y + this.rider.pelvisHeight(), ps.z)
    return boat.body.localToWorld(_m, out)
  }

  /**
   * Spawn at the rider's current world transform with the boat's velocity plus the jump impulse.
   * `folded`: an under-water launch. The rider leaves the plate already in the dive pose (wings folded, prone, dive = 1): no jump, no launch assist.
   */
  spawn(boat: TowBoat, folded = false) {
    this.refreshGeometry()
    const bb = boat.body
    const c = config.game
    this.active = true
    this.kinematic = false
    this.launching = false
    this.crashed = false
    this.splashed = false
    this.splashTime = 0
    this.crashReason = ''
    this.ropeElevation = this.ropeAzimuth = this.windowEdge = this.ropeTaut = 0
    this.holdI = 0
    this.holdActive = false
    this.lowSpeed = false
    this.lowTimer = 0
    this.folded = false
    this.diveGate = 0
    this.selfTimer = 0
    this.selfDive = false
    this.holdY = this.body.pos.y
    this.pitchCmd = this.rollCmd = 0
    this.standingHips(boat, _p)
    this.hipsToCg(_r).applyQuaternion(bb.quat)
    this.body.reset(_p.add(_r), bb.quat)
    bb.pointVelocity(_p.copy(this.body.pos), _vp)
    this.body.vel.copy(_vp)
    if (!folded) {
      this.body.vel.y += c.jumpUp
      _r.set(0, 0, 1).applyQuaternion(bb.quat)
      this.body.vel.addScaledVector(_r, c.jumpBack)
    } else {
      // leaves the plate in the dive pose: wings folded (fold 1 = the flying shape the dive planes work from), prone, dive 1
      const rd = this.rider
      rd.fold = rd.foldTarget = 1
      rd.pose = rd.poseTarget = 1
      rd.dive = rd.diveTarget = 1
      rd.updateAttachments()
      this.folded = true
      this.diveGate = 1
    }
    this.body.angVel.set(0, 0, 0)
    this.updateAttach()
    this.altitude = this.body.pos.y
    this.p0.copy(this.body.pos)
    this.q0.copy(this.body.quat)
    this.lastFold = -1
  }

  despawn() {
    this.active = false
    this.launching = false
    this.kinematic = false
  }

  /**
   * CG -> rope mount in the body frame. The rig's glider frame is pitched up by (1 - pose) * 90 deg relative to
   * the body while the rider is still standing, so the mount follows the rig (no pop at launch / landing).
   */
  mountOffset(out: Vector3): Vector3 {
    const th = (1 - this.rider.poseEased) * Math.PI * 0.5
    const s = Math.sin(th)
    const c = Math.cos(th)
    const m = this.mountLocal
    return out.set(m.x, m.y * c - m.z * s, m.y * s + m.z * c)
  }

  /** Rope mount in world space. */
  updateAttach() {
    this.body.dirToWorld(this.mountOffset(_r), _r)
    this.attach.copy(this.body.pos).add(_r)
  }

  beginStep() {
    this.p0.copy(this.body.pos)
    this.q0.copy(this.body.quat)
  }

  finishStep(_dt: number) {
    this.body.prevPos.copy(this.p0)
    this.body.prevQuat.copy(this.q0)
  }

  /** Lift coefficient and drag coefficient for the (zero-lift shifted) angle `a` (rad, wrapped to +-pi). Writes cl / cd. */
  private curve(a: number, out: { cl: number; cd: number; stall: number }) {
    const c = config.glider.flight
    const x = Math.abs(a)
    const sgn = a < 0 ? -1 : 1
    const aS = c.stallDeg * DEG
    const lin = c.CLalpha * Math.min(x, aS)
    const clMax = c.CLalpha * aS
    let cl: number
    let cd: number
    const pre = c.CD0 + c.k * lin * lin
    if (x <= aS) {
      cl = lin
      cd = pre
      out.stall = 0
    } else {
      const s = smooth01((x - aS) / (c.stallWidthDeg * DEG))
      const post = c.CLpost * Math.sin(2 * x)
      cl = clMax * (1 - s) + post * s
      cd = pre * (1 - s) + (c.CD0 + c.CDpost * Math.sin(x) * Math.sin(x)) * s
      out.stall = s
    }
    out.cl = sgn * cl
    out.cd = cd
  }
  private readonly cv = { cl: 0, cd: 0, stall: 0 }

  /** Gravity + aero + control torques + water contact, held over the step. Writes force / torque. */
  computeForces(t: number, _dt = 1 / 60) {
    this.refreshGeometry()
    const c = config.glider.flight
    const b = this.body
    const g = config.sim.gravity
    const F = this.force
    const T = this.torque
    F.set(0, -b.mass * g, 0)
    T.set(0, 0, 0)
    const uw = config.glider.underwater
    const dv = this.rider.dive
    this.folded = dv > uw.foldedDive
    const gate = smooth01((dv - uw.gateStart) / Math.max(1e-3, uw.foldedDive - uw.gateStart))
    this.diveGate = gate
    this.autoDive(_dt)
    // medium at the centre: air -> water over `band`, only for the dive pose
    // (sampled at the dive planes: the hand tips hang below the belly, so they stay wet until the body is well out)
    let wm = 0
    if (gate > 0) {
      _r.set(0, -uw.planeDrop, 0).applyQuaternion(b.quat)
      wm = clamp((heightAt(b.pos.x + _r.x, b.pos.z + _r.z, t) - b.pos.y - _r.y) / uw.band + 0.5, 0, 1) * gate
    }
    const rho = MathUtils.lerp(c.airDensity, uw.rhoWater, wm)
    this.rho = rho
    if (this.launching) F.y += c.launchAssist * b.mass * g * (1 - smooth01(this.rider.fold))

    if (this.rider.fold !== this.lastFold) {
      this.lastFold = this.rider.fold
      this.foldFactor = effectiveWingFactor(this.rider.fold)
    }
    const fold = this.foldFactor

    // body-frame kinematics
    b.worldToLocalDir(b.vel, _vb)
    _qi.copy(b.quat).invert()
    _wl.copy(b.angVel).applyQuaternion(_qi)
    _up.set(0, 1, 0).applyQuaternion(_qi) // world up in the body frame
    this.bank = Math.asin(clamp(-_up.x, -1, 1))
    this.pitchAngle = Math.asin(clamp(-_up.z, -1, 1))
    this.climb = b.vel.y

    const V = _vb.length()
    this.airspeed = V
    // kite window edge: progressively less lift and a nose-down trim as the rope nears the top of the window
    // (elevation) or the side of it (azimuth off the wake), so the glider settles back behind the boat
    const tw = config.tow
    const edge = this.ropeTaut * smooth01((this.ropeElevation - tw.windowStartDeg * DEG) / Math.max(1e-3, (tw.maxElevationDeg - tw.windowStartDeg) * DEG))
    // sideways / overtaking edge: no lift penalty (a sinking glider only speeds up), but its motion relative to
    // the boat is damped so it falls back into the wake
    const edgeAz = smooth01((this.ropeAzimuth - tw.azimuthStartDeg * DEG) / Math.max(1e-3, (tw.azimuthEndDeg - tw.azimuthStartDeg) * DEG))
    this.windowEdge = Math.max(edge, edgeAz)
    if (edgeAz > 0) {
      // only the part of the relative motion that carries the glider forward past the boat (overtaking) is damped
      const bs = Math.hypot(this.boatVelX, this.boatVelZ)
      if (bs > 1) {
        const rel = ((b.vel.x - this.boatVelX) * this.boatVelX + (b.vel.z - this.boatVelZ) * this.boatVelZ) / bs
        if (rel > 0) {
          const k = (edgeAz * tw.windowDamp * b.mass * rel) / bs
          F.x -= k * this.boatVelX
          F.z -= k * this.boatVelZ
        }
      }
    }
    // airbrake (legs / empennage spread): a glider that is gaining on the boat while it is near abreast of it brakes along the
    // boat's heading, in proportion to the closing speed. Horizontal drag only (no lift change, no push forward), so a boat that
    // slows down never leaves the glider flying past it.
    {
      const bs = Math.hypot(this.boatVelX, this.boatVelZ)
      if (bs > 1) {
        const fx = this.boatVelX / bs
        const fz = this.boatVelZ / bs
        const rel = (b.vel.x - this.boatVelX) * fx + (b.vel.z - this.boatVelZ) * fz
        const ahead = (b.pos.x - this.boatPosX) * fx + (b.pos.z - this.boatPosZ) * fz
        const Lr = Math.max(this.ropeDist, 3)
        const near = smooth01((ahead + tw.overrunStart * Lr) / ((tw.overrunStart - tw.overrunFull) * Lr))
        if (rel > 0 && near > 0) {
          const k = tw.overrunBrake * (this.splashed || this.wet > 0.05 ? tw.overrunWetBoost : 1) * near * b.mass * rel
          F.x -= k * fx
          F.z -= k * fz
        }
      }
    }
    // tow damper: while the line is tight, the glider's velocity relative to the boat along the rope is damped,
    // which kills the surge (moves forward, goes slack, gets snatched) cycle
    // the dampers only kill unwanted oscillation: they fade out while the pilot dives (S): a commanded descent is not oscillation
    const damperGain = 1 - smooth01((-this.pitchCmd - 0.1) / 0.5)
    if (this.ropeTaut > 0 && (tw.towDamp > 0 || tw.towCloseDamp > 0 || tw.towSwingDamp > 0)) {
      // (minus the rate the winch is paying line out: that motion is wanted)
      const rv = -this.ropeLenRate + (b.vel.x - this.boatVelX) * this.ropeDirX + (b.vel.y - this.boatVelY) * this.ropeDirY + (b.vel.z - this.boatVelZ) * this.ropeDirZ
      const k = this.ropeTaut * (tw.towDamp + (rv < 0 ? tw.towCloseDamp * damperGain * smooth01((this.altitude - 0.8) / 1.5) : 0)) * b.mass * rv
      F.x -= k * this.ropeDirX
      F.y -= k * this.ropeDirY
      F.z -= k * this.ropeDirZ
      // and the vertical swing across the line (the elevation pendulum / phugoid): damp the relative velocity
      // component along "up" projected perpendicular to the rope
      const ry = this.ropeDirY
      const un = Math.sqrt(Math.max(1e-6, 1 - ry * ry))
      const ux = (-ry * this.ropeDirX) / un
      const uy = (1 - ry * ry) / un
      const uz = (-ry * this.ropeDirZ) / un
      const pv = (b.vel.x - this.boatVelX) * ux + (b.vel.y - this.boatVelY) * uy + (b.vel.z - this.boatVelZ) * uz
      // fades out near the water, so it never holds a diving glider off the surface (the fade zone shrinks on a very
      // short line, whose whole swing happens within a metre or two of the surface)
      const fadeLo = Math.min(2, 0.1 * this.ropeDist)
      const fadeW = Math.min(4, 0.3 * this.ropeDist)
      const kp = this.ropeTaut * tw.towSwingDamp * damperGain * smooth01((this.altitude - fadeLo) / fadeW) * b.mass * pv
      F.x -= kp * ux
      F.y -= kp * uy
      F.z -= kp * uz
    }
    // winch pay-out follow (arcade): the drum lets line out faster than a 24 m/s glider can shed speed with drag alone.
    // While it pays out, the glider is pushed away from the winch until it keeps up with the line (so the line does not
    // go slack), and a share of its weight is carried while its airspeed is bled off. One-sided: a taut line stops it.
    if (this.ropeLenRate > 0.5) {
      const u = this.ropeLenRate
      const rr = (b.vel.x - this.boatVelX) * this.ropeDirX + (b.vel.y - this.boatVelY) * this.ropeDirY + (b.vel.z - this.boatVelZ) * this.ropeDirZ
      if (rr < u) {
        const f = Math.min(tw.payFollowGain * (u - rr), tw.payFollowMaxG * g) * b.mass
        F.x += f * this.ropeDirX
        F.y += f * this.ropeDirY
        F.z += f * this.ropeDirZ
      }
      F.y += tw.payLiftAssist * b.mass * g * clamp(u / tw.payAssistRate, 0, 1)
    }
    // line-end snubber (arcade shock absorber): a glider that is still drifting away from the winch faster than the line
    // runs out is braked over the last bit of slack, so the line stops it softly instead of snatching it
    {
      const rrr = (b.vel.x - this.boatVelX) * this.ropeDirX + (b.vel.y - this.boatVelY) * this.ropeDirY + (b.vel.z - this.boatVelZ) * this.ropeDirZ - Math.max(0, this.ropeLenRate)
      if (rrr > 0.5) {
        const engage = 1 - smooth01((this.ropeSlack - tw.snubTime * rrr - 0.3) / 1.5)
        const f = engage * Math.min(tw.snubGain * rrr, tw.snubMaxG * g) * b.mass
        F.x -= f * this.ropeDirX
        F.y -= f * this.ropeDirY
        F.z -= f * this.ropeDirZ
      }
    }
    const liftScale = 1 - edge * (1 - tw.windowLiftMin)
    // the kite also sinks back a little at the edge (arcade: keeps it from hovering over the boat)
    const over = this.ropeTaut * clamp((this.ropeElevation - tw.maxElevationDeg * DEG) / (8 * DEG), 0, 1)
    F.y -= (edge * edge * tw.windowSinkG + over * tw.windowHardG) * b.mass * g
    // dive pose: only the hand tips work (area blends to underwater.diveArea as the feathers close)
    const diveBlend = dv > 0 ? featherDiveBlend(dv) : 0
    const S0 = c.wingArea * c.liftBoost * fold
    const S = diveBlend > 0 ? MathUtils.lerp(S0, uw.diveArea * fold, diveBlend) : S0
    // control torque authority follows the lifting area (and the medium: the torques are per unit q)
    const areaR = S0 > 1e-6 ? S / S0 : 1
    const dampScale = Math.min(areaR * (rho / c.airDensity), Math.max(1, uw.dampMax))
    // slowest tow speed at which the autopilot's alpha limit still carries the weight (HUD low-speed warning)
    this.minTowSpeed = Math.sqrt((2 * b.mass * g) / Math.max(1e-3, c.airDensity * Math.max(S0, 1e-3) * c.CLalpha * ((c.maxAlphaDeg - 2 + c.alpha0Deg) * DEG)))
    _fl.set(0, 0, 0)
    _tl.set(0, 0, 0)
    this.stalled = false
    this.stallWarn = false
    this.cl = 0
    if (V > 0.5) {
      const q = 0.5 * rho * V * V
      const alpha = Math.atan2(-_vb.y, -_vb.z)
      const beta = Math.asin(clamp(_vb.x / V, -1, 1))
      this.alpha = alpha
      this.beta = beta
      let a = alpha + c.alpha0Deg * DEG
      a = Math.atan2(Math.sin(a), Math.cos(a))
      this.curve(a, this.cv)
      const cl = this.cv.cl
      this.cl = cl
      const aAbs = Math.abs(a)
      this.stalled = aAbs > c.stallDeg * DEG && fold > 0.5
      this.stallWarn = aAbs > c.stallDeg * DEG * c.stallWarnFrac && fold > 0.5
      const ivx = _vb.x / V
      const ivy = _vb.y / V
      const ivz = _vb.z / V
      // lift: perpendicular to the velocity and the span axis (x): xhat cross vhat = (0, -vz, vy)
      const ln = Math.hypot(ivy, ivz)
      if (ln > 1e-3) {
        // lift builds with V^2 only up to liftRefSpeed; faster than that it grows at liftOverRate of the excess speed
        // (a fast tow must not rocket the glider up), so the strong boat speed buys range, not climb
        const ve = V <= c.liftRefSpeed ? V : c.liftRefSpeed + (V - c.liftRefSpeed) * c.liftOverRate
        const lm = clamp(0.5 * rho * ve * ve * S * cl, -c.maxG * b.mass * g, c.maxG * b.mass * g) * liftScale
        _fl.y += (lm * -ivz) / ln
        _fl.z += (lm * ivy) / ln
      }
      // drag along -v, plus the fold-independent body drag area
      const dm = q * (S * this.cv.cd + c.bodyCdA * (1 - wm))
      _fl.x -= dm * ivx
      _fl.y -= dm * ivy
      _fl.z -= dm * ivz
      // side force from sideslip
      _fl.x -= q * S * c.CYbeta * beta

      // ---- torques (body frame; + x = nose up, + y = nose left, + z = right wing up)
      const auth = c.minAuthority + (1 - c.minAuthority) * fold
      const qT = q * areaR
      const pc = this.pitchCmd
      // the pilot does not bank a wingtip into the water: roll authority toward the low wing fades as the tip clearance
      // (altitude - span/2 * sin(bank)) runs out
      const bankLim = Math.max(Math.asin(clamp((this.altitude - c.tipClearance) / c.tipHalfSpan, 0, 1)), gate * 1.5)
      const bankSame = this.bank * this.rollCmd > 0 ? Math.abs(this.bank) : 0
      const rc = this.rollCmd * (1 - smooth01((bankSame - 0.7 * bankLim) / (0.3 * bankLim + 0.04)))
      // W / S command the angle of attack the pitch stiffness drives toward
      // plus a little flight-path feedback (stability augmentation): climbing lowers the commanded alpha, sinking raises
      // it, which damps the long-period (phugoid) altitude swing on a short rope
      const gamma = Math.atan2(b.vel.y, Math.hypot(b.vel.x, b.vel.z))
      // dive authority (S) fades out near the water (flare): holding S skims down to the surface instead of slamming in
      // ... until the player commits to a self-dive (S held while low, see autoDive): the fold then runs (the flare keeps the sink gentle while the
      // wings close) and `gate` switches these helpers off as the dive pose completes; a tap never commits, so it only skims
      const sdCfg = uw.auto.self
      const diveAuth = Math.max(smooth01((this.altitude - c.flareLoAlt) / Math.max(0.1, c.flareHiAlt - c.flareLoAlt)), gate)
      const trimDeg = MathUtils.lerp(c.trimDeg, uw.trimDeg, gate) // folded: trim for no lift, so the rider is neutral under water
      let pcEff = pc >= 0 ? pc : pc * diveAuth
      // soft depth limit of a self-dived rider (nothing else limits its depth: the boat is on the surface): S fades out and the planes pull up, no clamp
      const rd = this.folded && this.selfDive ? Math.max(0, -this.altitude) : 0
      const dl = smooth01((rd - sdCfg.softDepth0) / Math.max(0.1, sdCfg.softDepth1 - sdCfg.softDepth0))
      if (dl > 0) pcEff = Math.max(pcEff, -(1 - dl))
      const pullUp = dl * sdCfg.pullDeg + clamp((rd - sdCfg.softDepth1) * 2, 0, 8)
      // ... and (while S is held) a sink-rate flare: pulling more nose-up the faster it sinks close to the water
      const flareFade = 1 - smooth01((this.altitude - c.flareLoAlt) / Math.max(0.1, c.flareHiAlt - c.flareLoAlt))
      const flare = (1 - gate) * clamp(-pc, 0, 1) * c.flareGain * clamp(-b.vel.y - c.flareSink, 0, 8) * flareFade
      const aManual =
        (pcEff >= 0 ? trimDeg + pcEff * (c.maxAlphaDeg - trimDeg) : trimDeg + pcEff * (trimDeg - c.minAlphaDeg)) * DEG +
        flare * DEG +
        pullUp * DEG +
        // lift-limited dive: S asks for a steady descent of about diveGammaDeg, so the nose-down attitude (alpha + path angle)
        // settles instead of the dive steepening without limit; the further past that angle, the more alpha is pulled in
        clamp(c.diveHold * (-gamma - -pcEff * Math.min(c.diveGammaDeg * DEG, Math.asin(Math.min(1, c.diveMaxSink / V)))), 0, 12 * DEG) * (pcEff < 0 ? 1 : 0) -
        clamp(c.pathDamp * gamma, -6 * DEG, 6 * DEG)
      // ---- altitude hold: with no W/S input a PI loop (altitude error -> climb-rate target -> alpha) holds the altitude.
      // While there is input the held altitude follows the glider (plus where its climb rate will carry it), so on release it
      // captures and holds the new altitude smoothly.
      const mw = smooth01(Math.abs(pc) / 0.15)
      // the altitude hold stands down while dived (it would hold a folded rider out of the water) ...
      // ... except to BREACH: folded with the boat back near the surface, it climbs the rider to breachAlt over the water. That is the
      // HANDS-OFF assist only: it is blended out by the pitch input (mw: full manual authority above 0.15), so a player holding S
      // stays under and W climbs by itself; a self-dived rider (boat on the surface) that lets go is brought out automatically
      const breach = this.folded && this.boatDepth < uw.auto.reopenBoatDepth + 1
      const hold = (fold > 0.9 && !this.launching && dv < 0.05 && !this.selfDive) || breach
      const ay = b.pos.y
      if (!hold || mw > 0 || !this.holdActive) {
        this.holdY = ay + b.vel.y * c.holdLead
        this.holdI = 0
      }
      this.holdActive = hold && mw < 1
      let aTarget = aManual
      if (hold && mw < 1) {
        // kite window: never hold above the rope elevation limit (settle at its edge); never below holdMinAlt over the water
        let hy = this.holdY
        if (this.ropeDist > 2) {
          const winchY = this.attach.y - this.ropeDirY * this.ropeDist
          hy = Math.min(hy, winchY + this.ropeDist * Math.sin(c.holdWindowDeg * DEG))
        }
        hy = Math.max(hy, c.holdMinAlt + config.waves.seaState * 1.5) // a fixed floor (not the local wave height: that would chase the chop)
        if (breach) hy = b.pos.y - this.altitude + uw.auto.breachAlt // breach: climb to breachAlt over the local water
        const maxClimb = breach ? uw.auto.breachClimb : c.holdMaxClimb
        const vzT = clamp(c.holdKp * (hy - ay), -maxClimb, maxClimb)
        const ev = vzT - b.vel.y
        const ve = V <= c.liftRefSpeed ? V : c.liftRefSpeed + (V - c.liftRefSpeed) * c.liftOverRate
        const qe = 0.5 * rho * ve * ve
        // feed-forward: the alpha that carries the weight at this airspeed
        const aff = clamp((b.mass * g) / Math.max(1, qe * S * c.CLalpha) - c.alpha0Deg * DEG, -4 * DEG, c.maxAlphaDeg * DEG)
        const lo = c.minAlphaDeg * DEG
        const hi = (c.maxAlphaDeg - 2) * DEG // the autopilot keeps a stall margin: it never asks for the stall alpha
        let aHold = aff + c.holdKv * ev + this.holdI
        // integral with anti-windup (the rope pull, the wing's real lift slope and the wind of the waves show up as an offset)
        if ((aHold < hi || ev < 0) && (aHold > lo || ev > 0)) this.holdI = clamp(this.holdI + c.holdKi * ev * _dt, -10 * DEG, 10 * DEG)
        aHold = clamp(aHold, lo, hi)
        // out of alpha and still sinking: the tow is too slow to hold altitude
        this.lowTimer = aHold >= hi - 0.5 * DEG && b.vel.y < -c.lowSpeedSink ? this.lowTimer + _dt : Math.max(0, this.lowTimer - 2 * _dt)
        aTarget = aManual * mw + aHold * (1 - mw)
      } else {
        this.lowTimer = Math.max(0, this.lowTimer - 2 * _dt)
      }
      this.lowSpeed = this.lowTimer > 0.6
      // under water the plane (and the hull cross-flow) force grows with V^2: above planeRefSpeed the planes are limited to the deflection that gives the
      // force they give at planeRefSpeed (the pilot's alpha swing from the trim shrinks with (ref / V)^2), so a fast tow is not twitchy or over-stressed
      if (gate > 0 && V > uw.planeRefSpeed) {
        const trimR = trimDeg * DEG
        aTarget = trimR + (aTarget - trimR) * (1 - gate * (1 - (uw.planeRefSpeed * uw.planeRefSpeed) / (V * V)))
      }
      aTarget -= edge * tw.windowNoseDownDeg * DEG
      let tx = -qT * c.pitchStiff * (alpha - aTarget) - c.pitchLevel * this.pitchAngle * (1 - Math.abs(pc))
      let tz = -qT * c.rollControl * rc + qT * c.rollLevel * this.bank + qT * c.dihedral * beta
      let ty = -qT * c.yawStiff * beta - qT * c.yawCoord * rc
      tx = tx * auth - c.pitchDamp * V * auth * dampScale * _wl.x
      tz = tz * auth - c.rollDamp * V * auth * dampScale * _wl.z
      ty = ty * auth - c.yawDamp * V * auth * dampScale * _wl.y
      // slow and nearly out of aerodynamic authority: hold the attitude level (nose a little up) so a glider that runs out of speed
      // settles onto the water roughly level instead of tipping nose-first
      tx += c.slowLevelK * (1 - smooth01((V - c.slowLevelV0) / (c.slowLevelV1 - c.slowLevelV0))) * (c.skimTrimDeg * DEG - this.pitchAngle) * fold * (1 - gate)
      _tl.set(tx, ty, tz)
    } else {
      this.alpha = this.beta = 0
    }
    // airspeed-independent damping (keeps a packed / slow body from spinning)
    _tl.x -= c.baseDamp[0] * _wl.x
    _tl.y -= c.baseDamp[1] * _wl.y
    _tl.z -= c.baseDamp[2] * _wl.z

    F.add(b.dirToWorld(_fl, _fw))
    T.add(b.dirToWorld(_tl, _tw))

    if (gate > 0) this.hullForces(t)
    this.waterContact(t, _dt)
  }

  /**
   * AUTO-FOLD / REOPEN (pilot layer: it only moves rider.diveTarget). While the boat is under water the rider folds so that the dive pose is
   * done before contact: the time to contact (centre altitude / sink rate) is compared with dive.time + margin, and a low glider folds
   * regardless. A folded rider that has breached (centre above the water, climbing) with the boat back near the surface reopens.
   */
  private autoDive(dt: number) {
    const a = config.glider.underwater.auto
    const r = this.rider
    if (!a.enabled || this.crashed || this.launching || this.kinematic) return
    const b = this.body
    const sd = a.self
    if (this.boatUnder) {
      this.selfTimer = 0
      this.selfDive = false
      const sink = Math.max(0, -b.vel.y)
      const tc = sink > 0.1 ? Math.max(0, this.altitude - 0.3) / sink : Infinity
      if (tc < config.glider.dive.time + a.margin || this.altitude < a.lowAlt) r.diveTarget = 1
    } else {
      // SELF-DIVE commit: S held while low and sinking fast enough. A tap never gets there (the timer decays when S is let go).
      const want =
        this.pitchCmd < -sd.sHeld && this.altitude < sd.alt && b.vel.y < -sd.minSink && this.airspeed > sd.minSpeed &&
        r.fold > 0.9 && r.diveTarget < 0.5 && !this.splashed
      this.selfTimer = want ? this.selfTimer + dt : Math.max(0, this.selfTimer - 2 * dt)
      // ... or sooner when the water is about to arrive (time to contact below fastTc): the fold takes dive.time, so waiting the full commitTime would enter open
      const sink = Math.max(0, -b.vel.y)
      const tc = sink > 0.1 ? Math.max(0, this.altitude - 0.3) / sink : Infinity
      if (this.selfTimer > sd.commitTime || (this.selfTimer > sd.fastTime && tc < sd.fastTc)) {
        r.diveTarget = 1
        this.selfDive = true
      }
      // reopen: not while the player is still pushing S
      if (r.diveTarget > 0.5 && this.altitude > a.reopenAbove && b.vel.y > 0 && this.boatDepth < a.reopenBoatDepth && this.pitchCmd > -sd.sHeld) {
        r.diveTarget = 0
        this.selfDive = false
        this.selfTimer = 0
      }
    }
  }

  /**
   * Hull of the folded body in water: drag (forward Cd * frontal area, cross-flow Cd * projected area) and buoyancy, shared by a few
   * points along the body. Each point has its own medium blend from its own depth, so a half-out body feels it in proportion.
   */
  private hullForces(t: number) {
    const uw = config.glider.underwater
    const b = this.body
    const g = config.sim.gravity
    const n = uw.hullZ.length
    const gate = this.diveGate
    const kf = 0.5 * uw.rhoWater * uw.hullCd * uw.hullArea
    const kc = 0.5 * uw.rhoWater * uw.crossCd * uw.crossArea
    for (let i = 0; i < n; i++) {
      _r.set(0, 0, uw.hullZ[i]).sub(_m.set(this.cg.x, this.cg.y, this.cg.z)).applyQuaternion(b.quat)
      _p.copy(b.pos).add(_r)
      const depth = heightAt(_p.x, _p.z, t) - _p.y
      const w = clamp(depth / uw.band + 0.5, 0, 1) * gate
      if (w <= 0) continue
      waterVelocityAt(_p.x, _p.z, t, _wv)
      b.pointVelocity(_p, _vp)
      _hv.set(_vp.x - _wv.x, _vp.y - _wv.y, _vp.z - _wv.z)
      b.worldToLocalDir(_hv, _hw)
      const s = w / n
      _hf.set(-kc * Math.abs(_hw.x) * _hw.x * s, -kc * Math.abs(_hw.y) * _hw.y * s, -kf * Math.abs(_hw.z) * _hw.z * s)
      b.dirToWorld(_hf, _hf)
      _hf.y += uw.buoyancy * b.mass * g * s
      this.force.add(_hf)
      this.torque.add(_m.crossVectors(_r, _hf))
    }
  }

  /** Buoyancy + planing skim + drag at the contact points; also the crash tests. */
  private waterContact(t: number, dt = 1 / 60) {
    const c = config.glider.flight
    const b = this.body
    const g = config.sim.gravity
    const F = this.force
    const T = this.torque
    this.wet = 0
    // altitude of the centre above the local water surface
    this.altitude = b.pos.y - heightAt(b.pos.x, b.pos.z, t)
    if (this.altitude > 3) return
    if (this.folded) {
      // the dive pose is a hull, not a floating wing: no planing skim, no splashdown latch, no crash test (see hullForces)
      this.splashTime = 0
      this.splashed = false
      return
    }

    const K = (b.mass * g) / c.draft
    const crit = 2 * c.contactDamping * Math.sqrt(K * b.mass)
    waterVelocityAt(b.pos.x, b.pos.z, t, _wv)
    const wcy = _wv.y
    const rvx = b.vel.x - _wv.x
    const rvz = b.vel.z - _wv.z
    const rs = Math.hypot(rvx, rvz)
    const sp01 = clamp((rs - c.planeStart) / (c.planeFull - c.planeStart), 0, 1)
    const plane = sp01 * sp01 * (3 - 2 * sp01)
    let anyWet = false
    let tipWet = false
    for (let i = 0; i < CONTACT.length; i++) {
      const cp = CONTACT[i]
      // point relative to the CG, rotated to world
      _r.set(cp.x - this.cg.x, cp.y - this.cg.y, cp.z - this.cg.z).applyQuaternion(b.quat)
      _p.copy(b.pos).add(_r)
      const depth = heightAt(_p.x, _p.z, t) - _p.y
      if (depth <= 0) continue
      anyWet = true
      if (cp.tip) tipWet = true
      waterVelocityAt(_p.x, _p.z, t, _wv)
      b.pointVelocity(_p, _vp)
      const vx = _vp.x - _wv.x
      const vy = _vp.y - _wv.y
      const vz = _vp.z - _wv.z
      const s = Math.min(depth, 1)
      const wet = clamp(depth / (2 * c.draft), 0, 1)
      this.wet = Math.max(this.wet, wet)
      let fy = cp.w * K * s * (1 + 4 * s) - cp.w * crit * vy
      if (fy < 0) fy = 0
      fy += c.planeLift * b.mass * g * plane * wet * cp.w
      const dr = (c.waterLin + c.waterQuad * rs) * (1 - c.planeDragCut * plane) * wet * cp.w
      _f.set(-dr * vx, fy, -dr * vz)
      F.add(_f)
      T.add(_m.crossVectors(_r, _f))
    }
    // SPLASHDOWN: wet for a moment = floating / skimming on the water with the wings open (not a wipeout); clears once airborne again
    if (anyWet && this.wet > c.splashWet) this.splashTime += dt
    else if (!anyWet) this.splashTime = Math.max(0, this.splashTime - 2 * dt)
    this.splashed = this.splashTime > c.splashDelay
    if (this.splashTime <= 0) this.splashed = false
    if (anyWet) {
      // a wetted glider settles at a planing trim (like a sled / ski) instead of noseing over while it is dragged
      const wetK = clamp(this.wet, 0, 1)
      T.addScaledVector(_m.set(1, 0, 0).applyQuaternion(b.quat), c.skimTrimK * wetK * (c.skimTrimDeg * DEG - this.pitchAngle) - c.skimTrimDamp * wetK * _wl.x)
    }
    // the player is diving (S held, or the boat is under water) and the wings are already folding: never a wipeout, however fast the entry.
    // At speed the water arrives before the fold (dive.time) is done.
    if (anyWet && !this.crashed && !this.diving) {
      const vRelY = b.vel.y - wcy
      const speed = Math.hypot(rvx, vRelY, rvz)
      // only a HARD entry is a wipeout: a fast sink, a nose-first dive, a steep bank with a wingtip in, or going under.
      // A glider that settles roughly level (any speed, even stopped) just floats: SPLASHDOWN
      if (vRelY < -c.crashVy) this.crash('impact')
      else if (this.pitchAngle < -c.crashNoseDeg * DEG && speed > 3) this.crash('tumble')
      else if (tipWet && Math.abs(this.bank) > c.crashBankDeg * DEG && speed > c.crashWingSpeed) this.crash('wing')
      else if (this.altitude < -c.crashSubmerge) this.crash('impact')
      // boat under water with the fold not started, or the wings still reopening: an open wing slamming in is a wipeout at a lower sink rate
      else if ((this.boatUnder || this.rider.dive > 0.05) && vRelY < -config.glider.underwater.crashEntrySink) this.crash('impact')
    }
  }

  /** a dive the player asked for is on: the wings are folding or folded */
  get diving() {
    return this.rider.diveTarget > 0.5 && this.rider.dive > 0.05
  }

  /** Hit a map obstacle (collide.ts): a wipeout. */
  hitObstacle() {
    if (!this.crashed) this.crash('obstacle')
  }

  private crash(why: CrashReason) {
    this.crashed = true
    this.crashReason = why
  }

  /** Semi-implicit Euler with the held force / torque plus the rope force at the mount. */
  integrate(h: number, ropeForce: Vector3) {
    const b = this.body
    if (this.kinematic) {
      // docking: converge on the (moving) dock target
      const k = 1 - Math.exp(-this.dockRate * h)
      this.dockPos.addScaledVector(this.dockVel, h)
      b.prevPos.copy(b.pos)
      b.pos.addScaledVector(b.vel, h)
      b.pos.lerp(this.dockPos, k)
      b.quat.slerp(this.dockQuat, k)
      b.vel.lerp(this.dockVel, k)
      b.angVel.multiplyScalar(1 - k)
      this.updateAttach()
      return
    }
    b.force.copy(this.force).add(ropeForce)
    b.torque.copy(this.torque)
    // rope torque about the CG at the mount
    b.dirToWorld(this.mountOffset(_r), _r)
    b.torque.add(_m.crossVectors(_r, ropeForce))
    b.integrate(h)
    this.updateAttach()
  }
}
