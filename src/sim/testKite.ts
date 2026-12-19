import { Matrix4, Quaternion, Vector3 } from 'three'
import { config } from '../game/config'
import type { TowedBody } from './towedBody'
import { heightAt, waterVelocityAt } from './waves'

const _wv = { x: 0, y: 0, z: 0 }
const _f = new Vector3()
const _vh = new Vector3()
const _up = new Vector3(0, 1, 0)
const _r = new Vector3()
const _u = new Vector3()
const _m = new Matrix4()
const _qb = new Quaternion()
const _axis = new Vector3()
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x)

/**
 * Phase 4 test body: a towed lifting point mass (placeholder for the glider). Forces that do not
 * depend on the rope (gravity, aero, water) are computed once per 60 Hz step and held; the tow system
 * integrates it at the rope substep rate. Orientation is purely kinematic (visual).
 */
export class TestKite implements TowedBody {
  active = false
  readonly pos = new Vector3()
  /** the rope attaches at the kite centre */
  readonly attach = this.pos
  readonly vel = new Vector3()
  readonly prevPos = new Vector3()
  readonly quat = new Quaternion()
  readonly prevQuat = new Quaternion()
  /** held non-rope force for the current step (N) */
  readonly force = new Vector3()
  /** visual bank (rad) */
  bank = 0
  // telemetry
  airspeed = 0
  /** height above the local water surface (m) */
  altitude = 0
  /** 0..1 */
  wet = 0
  /** lift coefficient in use */
  cl = 0

  private prevVel = new Vector3()
  private lat = 0

  get mass() {
    return config.kite.mass
  }

  /** Place on the water at (x, z), moving with velocity (vx, vz), facing along it. */
  spawn(x: number, z: number, t: number, vx: number, vz: number) {
    this.active = true
    this.pos.set(x, heightAt(x, z, t) + 0.05, z)
    this.vel.set(vx, 0, vz)
    this.prevVel.copy(this.vel)
    this.bank = 0
    this.lat = 0
    this.updateOrientation(1 / 60, true)
    this.prevPos.copy(this.pos)
    this.prevQuat.copy(this.quat)
  }

  despawn() {
    this.active = false
  }

  beginStep() {
    this.prevPos.copy(this.pos)
  }

  finishStep(dt: number) {
    this.updateOrientation(dt)
  }

  /** Gravity + aero + floating, held constant over the step. Writes `force`. */
  computeForces(t: number, _dt = 1 / 60) {
    const c = config.kite
    const g = config.sim.gravity
    const f = this.force
    f.set(0, -c.mass * g, 0)

    // aero: air-relative velocity (wind = 0)
    const sp = this.vel.length()
    this.airspeed = sp
    if (sp > 0.3) {
      const q = 0.5 * c.airDensity * sp * sp * c.area
      // drag opposes the velocity
      f.addScaledVector(this.vel, (-q * c.CD) / sp)
      // lift along the world-up component perpendicular to the velocity (shrinks in steep dives)
      const d = _up.y * this.vel.y / sp
      _f.set(0, 1, 0).addScaledVector(this.vel, -d / sp)
      // fixed trim CL, minus a lift-slope term on the flight-path angle: climbing lowers the angle of
      // attack and sinks the lift (and vice versa), the heave damping a real wing has
      const gamma = Math.atan2(this.vel.y, Math.hypot(this.vel.x, this.vel.z))
      this.cl = clamp(c.CL - c.liftSlope * gamma, 0, 1.8)
      f.addScaledVector(_f, q * this.cl)
    }

    // floating: a light skimming / planing body. One buoyancy spring limits how deep it sits, vertical
    // motion is damped hard (no bobbing), horizontal drag is modest and falls with speed as it planes,
    // and a planing lift term pushes it out of the water with speed^2.
    const w = heightAt(this.pos.x, this.pos.z, t)
    this.altitude = this.pos.y - w
    const depth = -this.altitude + c.draft // the buoyancy point sits `draft` below the centre
    this.wet = 0
    if (depth > 0) {
      waterVelocityAt(this.pos.x, this.pos.z, t, _wv)
      const k = (c.mass * g) / c.draft
      const damp = 2 * 0.7 * Math.sqrt(k * c.mass)
      // stiffens when deeply submerged so it rides on top instead of plowing
      const sub = Math.min(depth, 1.0)
      let fy = k * sub * (1 + 4 * sub) - damp * (this.vel.y - _wv.y)
      if (fy < 0) fy = 0
      f.y += fy
      this.wet = clamp(depth / (2 * c.draft), 0, 1)
      const rx = this.vel.x - _wv.x
      const rz = this.vel.z - _wv.z
      const rs = Math.hypot(rx, rz)
      const sp01 = clamp((rs - c.planeStart) / (c.planeFull - c.planeStart), 0, 1)
      const plane = sp01 * sp01 * (3 - 2 * sp01)
      const dr = (c.waterLin + c.waterQuad * rs) * (1 - c.planeDragCut * plane) * this.wet
      f.x -= dr * rx
      f.z -= dr * rz
      f.y += c.planeLift * c.mass * g * plane * this.wet
    }
  }

  /** Semi-implicit Euler with the held force plus the rope force. */
  integrate(h: number, ropeForce: Vector3) {
    const im = h / config.kite.mass
    this.vel.x += (this.force.x + ropeForce.x) * im
    this.vel.y += (this.force.y + ropeForce.y) * im
    this.vel.z += (this.force.z + ropeForce.z) * im
    this.pos.addScaledVector(this.vel, h)
  }

  /** Kinematic orientation: nose along the velocity, banked by lateral acceleration. */
  updateOrientation(dt: number, snap = false) {
    const c = config.kite
    this.prevQuat.copy(this.quat)
    const sp = this.vel.length()
    if (sp > 1.5) {
      _f.copy(this.vel).divideScalar(sp) // forward
      _r.crossVectors(_f, _up)
      if (_r.lengthSq() < 1e-4) _r.set(1, 0, 0)
      _r.normalize()
      _u.crossVectors(_r, _f).normalize()
      // lateral acceleration (horizontal, perpendicular to the heading)
      _vh.subVectors(this.vel, this.prevVel).divideScalar(dt)
      const aLat = _vh.dot(_r)
      this.lat += (aLat - this.lat) * Math.min(1, dt * 4)
      const maxB = (c.bankMaxDeg * Math.PI) / 180
      const target = clamp(this.lat * c.bankPerAccel, -maxB, maxB)
      this.bank = snap ? 0 : this.bank + (target - this.bank) * Math.min(1, dt * 3)
      // local axes: right +X, up +Y, forward -Z  ->  columns (r, u, -f)
      _m.makeBasis(_r, _u, _vh.copy(_f).negate())
      this.quat.setFromRotationMatrix(_m)
      _qb.setFromAxisAngle(_axis.set(0, 0, -1), this.bank)
      this.quat.multiply(_qb)
    } else if (snap) {
      this.quat.identity()
    }
    this.prevVel.copy(this.vel)
    if (snap) this.prevQuat.copy(this.quat)
  }
}
