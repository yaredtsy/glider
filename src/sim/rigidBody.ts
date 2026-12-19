import { Quaternion, Vector3 } from 'three'

/** Generic 6-DOF rigid body. Local axes: forward = -Z, up = +Y, right = +X. */
export class RigidBody {
  pos = new Vector3()
  vel = new Vector3()
  quat = new Quaternion()
  /** world-space angular velocity */
  angVel = new Vector3()
  prevPos = new Vector3()
  prevQuat = new Quaternion()

  mass: number
  invMass: number
  /** diagonal body-frame inertia (Ixx, Iyy, Izz) */
  inertia = new Vector3(1, 1, 1)

  force = new Vector3()
  torque = new Vector3()

  // scratch
  private _a = new Vector3()
  private _b = new Vector3()
  private _c = new Vector3()
  private _qi = new Quaternion()

  constructor(mass: number, inertia: Vector3 | { x: number; y: number; z: number }) {
    this.mass = mass
    this.invMass = 1 / mass
    this.inertia.set(inertia.x, inertia.y, inertia.z)
  }

  /** Solid box inertia helper (sizes: x width, y height, z length). */
  static boxInertia(mass: number, w: number, h: number, l: number, out = new Vector3()): Vector3 {
    return out.set((mass / 12) * (h * h + l * l), (mass / 12) * (w * w + l * l), (mass / 12) * (w * w + h * h))
  }

  /** Set pose and zero motion; also resets the interpolation snapshot. */
  reset(pos: Vector3, quat?: Quaternion) {
    this.pos.copy(pos)
    if (quat) this.quat.copy(quat)
    else this.quat.identity()
    this.vel.set(0, 0, 0)
    this.angVel.set(0, 0, 0)
    this.force.set(0, 0, 0)
    this.torque.set(0, 0, 0)
    this.prevPos.copy(this.pos)
    this.prevQuat.copy(this.quat)
  }

  addForce(f: Vector3) {
    this.force.add(f)
  }
  addTorque(t: Vector3) {
    this.torque.add(t)
  }
  /** Apply world force `f` at world point `p`. */
  addForceAtPoint(f: Vector3, p: Vector3) {
    this.force.add(f)
    this._a.subVectors(p, this.pos).cross(f)
    this.torque.add(this._a)
  }

  localToWorld(local: Vector3, out: Vector3): Vector3 {
    return out.copy(local).applyQuaternion(this.quat).add(this.pos)
  }
  dirToWorld(local: Vector3, out: Vector3): Vector3 {
    return out.copy(local).applyQuaternion(this.quat)
  }
  worldToLocalDir(world: Vector3, out: Vector3): Vector3 {
    return out.copy(world).applyQuaternion(this._qi.copy(this.quat).invert())
  }
  /** Velocity of the material point at world position `p`. */
  pointVelocity(p: Vector3, out: Vector3): Vector3 {
    return out.subVectors(p, this.pos).cross(this.angVel).negate().add(this.vel)
    // ω × r  ==  -(r × ω)
  }

  /** Semi-implicit Euler. Clears accumulators. */
  integrate(dt: number) {
    this.prevPos.copy(this.pos)
    this.prevQuat.copy(this.quat)

    // linear
    this.vel.addScaledVector(this.force, this.invMass * dt)
    this.pos.addScaledVector(this.vel, dt)

    // angular: ω̇ = Iw⁻¹ (τ − ω × Iw ω), Iw = R I Rᵀ
    const qi = this._qi.copy(this.quat).invert()
    const I = this.inertia
    const wl = this._a.copy(this.angVel).applyQuaternion(qi) // ω in body frame
    const Iwl = this._b.set(wl.x * I.x, wl.y * I.y, wl.z * I.z)
    const gyro = this._c.copy(Iwl).applyQuaternion(this.quat) // Iw ω (world)
    gyro.crossVectors(this.angVel, gyro) // ω × Iw ω
    const tau = this._a.copy(this.torque).sub(gyro).applyQuaternion(qi) // body frame
    tau.set(tau.x / I.x, tau.y / I.y, tau.z / I.z).applyQuaternion(this.quat)
    this.angVel.addScaledVector(tau, dt)

    // q += 0.5 * dt * (0, ω) * q
    const w = this.angVel
    const q = this.quat
    const hx = 0.5 * dt
    const dqx = hx * (w.x * q.w + w.y * q.z - w.z * q.y)
    const dqy = hx * (w.y * q.w + w.z * q.x - w.x * q.z)
    const dqz = hx * (w.z * q.w + w.x * q.y - w.y * q.x)
    const dqw = hx * (-w.x * q.x - w.y * q.y - w.z * q.z)
    q.set(q.x + dqx, q.y + dqy, q.z + dqz, q.w + dqw).normalize()

    this.force.set(0, 0, 0)
    this.torque.set(0, 0, 0)
  }
}
