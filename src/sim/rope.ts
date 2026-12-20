import { Vector3 } from 'three'
import { config } from '../game/config'
import { heightAt, waterVelocityAt } from './waves'

export type ReelState = 'OUT' | 'IN' | 'HOLD'

const _wv = { x: 0, y: 0, z: 0 }
/** fraction of the rest length below which a (slightly slack) segment still joins the taut chain solve */
const ACTIVE_TOL = 2e-3
const STAB_SAFETY = 1.5
/** above this height (m) nothing can be in the water, skip the wave lookups */
const waterCeiling = () => config.waves.seaState * 2.4 + 0.4

/**
 * XPBD particle rope with a winch. Particles 0 and N are kinematic (the two attachment points);
 * the interior is simulated with gravity, air drag, water buoyancy/drag and one-sided distance
 * constraints (resist stretch only, so slack is allowed).
 *
 * Usage per 60 Hz step: `updateWinch(dt)`, `beginStep()`, then `substep(h, t, a, b)` x S (the caller
 * moves the attachment bodies between substeps and reads `lastForceA/B`), then `endStep()`.
 *
 * Constraint-force estimate: for an XPBD constraint the force is lambda / h^2 (lambda <= 0 means tension here).
 */
export class Rope {
  readonly n: number
  /** particle positions / velocities, interleaved xyz (n + 1 particles) */
  readonly x: Float64Array
  readonly v: Float64Array
  private readonly xp: Float64Array
  /** positions at the start of the latest step, for render interpolation */
  readonly prev: Float32Array
  /** current positions as float32, for render */
  readonly cur: Float32Array
  private readonly lam: Float64Array
  // chain-solver scratch
  private readonly nx: Float64Array
  private readonly ny: Float64Array
  private readonly nz: Float64Array
  private readonly diag: Float64Array
  private readonly off: Float64Array
  private readonly rhs: Float64Array
  private readonly cp: Float64Array
  private readonly act: Uint8Array

  /** effective axial stiffness (N): config.rope.EA, lowered by the tow system while the glider is wet (a soft start from the water) */
  EAEff = config.rope.EA
  /** true while the tow system drives EAEff (glider mode); otherwise config.rope.EA is used directly */
  softEA = false
  /** cap on the reel-in speed (m/s); the tow system lowers it while nobody is reeling, so line paid out by the soft-to-stiff change winds back gently */
  reelCap = Infinity

  /** current rope length (m), changes with the winch */
  L = 25
  targetLength = 25
  reelState: ReelState = 'HOLD'
  /** 0..1 scale on the pay-out rate (the tow system brakes the winch when too much slack has built up) */
  payScale = 1
  /** signed winch speed (m/s, + = paying out) */
  winchSpeed = 0
  /** low-passed tension at the winch (N) used by the power limit */
  winchTension = 0
  /** largest tension (N) the lateral-stability mass floor is sized for; docked ropes never see much load */
  stabilityTension = config.rope.maxTension

  /** step-averaged raw (unclamped) end tensions (N) */
  tensionA = 0
  tensionB = 0
  /** step-averaged applied force on the body at each end (N), clamped to maxTension; points along the rope */
  readonly forceA = new Vector3()
  readonly forceB = new Vector3()
  /** latest per-substep forces, used for coupling */
  readonly lastForceA = new Vector3()
  readonly lastForceB = new Vector3()
  pathLength = 0
  isTaut = false
  /** largest end tension seen this step (N) */
  peakTension = 0

  private segLen = 1
  private sumA = 0
  private sumB = 0
  private subCount = 0

  constructor(segments = config.rope.segments) {
    this.n = segments
    const m = (segments + 1) * 3
    this.x = new Float64Array(m)
    this.v = new Float64Array(m)
    this.xp = new Float64Array(m)
    this.prev = new Float32Array(m)
    this.cur = new Float32Array(m)
    this.lam = new Float64Array(segments)
    this.nx = new Float64Array(segments)
    this.ny = new Float64Array(segments)
    this.nz = new Float64Array(segments)
    this.diag = new Float64Array(segments)
    this.off = new Float64Array(segments)
    this.rhs = new Float64Array(segments)
    this.cp = new Float64Array(segments)
    this.act = new Uint8Array(segments)
    this.setLength(this.L)
  }

  get maxTension() {
    return config.rope.maxTension
  }

  /**
   * Kelvin-Voigt damping time (s) of every segment, c / k. With dampRatio > 0 it is set so that a body of dampMass at the rope's end
   * is damped at that ratio of critical (zeta = tau * omega / 2, omega = sqrt(EA / (L m))): a long soft line does not rebound
   * (no slingshot) and a short stiff one is not hit by an absurd damper force. With dampRatio 0 the fixed dampTime is used.
   */
  dampTau(): number {
    const c = config.rope
    if (c.dampRatio <= 0) return c.dampTime
    // a soft (wet) line also gets a proportionally lower damping ratio: a stiff damper would turn the soft start back into a snatch
    const ea = this.softEA ? this.EAEff : c.EA
    const ratio = c.dampRatio * Math.sqrt(ea / c.EA)
    return Math.min(c.dampMax, ratio * 2 * Math.sqrt((c.dampMass * this.L) / ea))
  }

  /** Change the rope length; rest length per segment and particle mass follow. */
  setLength(L: number) {
    this.L = Math.max(0.2, L)
    this.segLen = this.L / this.n
  }

  /** Lay the rope on a straight line between A and B with length `L`, at rest. */
  init(L: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    this.setLength(L)
    this.targetLength = this.L
    const n = this.n
    for (let i = 0; i <= n; i++) {
      const f = i / n
      this.x[3 * i] = ax + (bx - ax) * f
      this.x[3 * i + 1] = ay + (by - ay) * f
      this.x[3 * i + 2] = az + (bz - az) * f
    }
    this.v.fill(0)
    this.lam.fill(0)
    this.winchSpeed = 0
    this.winchTension = 0
    this.reelState = 'HOLD'
    this.tensionA = this.tensionB = 0
    this.forceA.set(0, 0, 0)
    this.forceB.set(0, 0, 0)
    this.lastForceA.set(0, 0, 0)
    this.lastForceB.set(0, 0, 0)
    this.pathLength = this.measure()
    this.isTaut = false
    this.snapshot()
    this.copyCur()
  }

  private snapshot() {
    const x = this.x
    const p = this.prev
    for (let i = 0; i < x.length; i++) p[i] = x[i]
  }
  private copyCur() {
    const x = this.x
    const c = this.cur
    for (let i = 0; i < x.length; i++) c[i] = x[i]
  }

  private measure(): number {
    const x = this.x
    let s = 0
    for (let i = 0; i < this.n; i++) {
      const k = 3 * i
      s += Math.hypot(x[k + 3] - x[k], x[k + 4] - x[k + 1], x[k + 5] - x[k + 2])
    }
    return s
  }

  /**
   * Winch: L moves toward `targetLength`. Paying out is at most maxPayRate. Reeling in is limited by power:
   * rate = min(maxReelRate, winchPower / max(T, eps)). The winch speed is acceleration-limited (smooth).
   */
  updateWinch(dt: number) {
    const c = config.rope
    this.targetLength = Math.min(c.maxLength, Math.max(c.minLength, this.targetLength))
    const dL = this.targetLength - this.L
    const dir = Math.sign(dL)
    let vTarget = 0
    if (Math.abs(dL) > 1e-4) {
      const rate = dL > 0 ? c.maxPayRate * this.payScale : Math.min(this.reelCap, c.maxReelRate, c.winchPower / Math.max(this.winchTension, 100))
      vTarget = dir * Math.min(rate, Math.sqrt(2 * c.winchBrake * Math.abs(dL)))
    }
    const dv = vTarget - this.winchSpeed
    // speeding up is limited by winchAccel, slowing down by the (gentler) winchBrake
    const slowing = Math.abs(vTarget) < Math.abs(this.winchSpeed) || vTarget * this.winchSpeed < 0
    const maxDv = (slowing ? c.winchBrake : c.winchAccel) * dt
    this.winchSpeed += Math.abs(dv) <= maxDv ? dv : Math.sign(dv) * maxDv
    // never overshoot the target
    let step = this.winchSpeed * dt
    if (Math.abs(step) > Math.abs(dL)) {
      step = dL
      this.winchSpeed = 0
    }
    if (step !== 0) this.setLength(this.L + step)
    this.reelState = this.winchSpeed > 0.02 ? 'OUT' : this.winchSpeed < -0.02 ? 'IN' : 'HOLD'
  }

  /** Call once at the start of each 60 Hz step (before the substeps). */
  beginStep() {
    this.snapshot()
    this.sumA = this.sumB = 0
    this.subCount = 0
    this.forceA.set(0, 0, 0)
    this.forceB.set(0, 0, 0)
    this.peakTension = 0
  }

  /**
   * One XPBD substep of length `h` at world time `t`. A and B are the attachment positions at the END of
   * the substep (the ends move kinematically there). Afterwards `lastForceA/B` hold the force the rope
   * exerts on the body at each end (pointing along the rope into the line), clamped to maxTension.
   */
  substep(h: number, t: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    const c = config.rope
    const N = this.n
    const x = this.x
    const v = this.v
    const xp = this.xp
    const lam = this.lam
    const g = config.sim.gravity
    const rest = this.segLen
    // Lateral (geometric) stiffness T/l of a taut chain is treated explicitly by position-based solvers, so a
    // particle needs m >= T h^2 / (2 l) to stay stable at the largest tension. Short ropes get lighter
    // particles than their real mass would give, so floor the mass (a few kg of rope at 3 m: irrelevant
    // next to the 95 kg kite and 350 kg boat).
    const mass = Math.max(c.density * rest, (STAB_SAFETY * this.stabilityTension * h * h) / (2 * rest))
    const invM = 1 / mass
    const inv_h = 1 / h

    // --- kinematic ends
    const kb = 3 * N
    v[0] = (ax - x[0]) * inv_h
    v[1] = (ay - x[1]) * inv_h
    v[2] = (az - x[2]) * inv_h
    v[kb] = (bx - x[kb]) * inv_h
    v[kb + 1] = (by - x[kb + 1]) * inv_h
    v[kb + 2] = (bz - x[kb + 2]) * inv_h
    xp[0] = x[0]
    xp[1] = x[1]
    xp[2] = x[2]
    xp[kb] = x[kb]
    xp[kb + 1] = x[kb + 1]
    xp[kb + 2] = x[kb + 2]
    x[0] = ax
    x[1] = ay
    x[2] = az
    x[kb] = bx
    x[kb + 1] = by
    x[kb + 2] = bz

    // --- predict: gravity, air drag (wind = 0), water
    const ceil = waterCeiling()
    // quadratic air drag per unit mass: 0.5 rho Cd d / density
    // (drag rates are per unit mass; scale them down when the stability floor made the particles heavier,
    // so a short rope does not get absurd drag forces)
    const ms = (c.density * rest) / mass
    const airK = ((0.5 * c.airDensity * c.airCd * c.diameter) / c.density) * ms
    const lin = c.airDamp * ms
    for (let i = 1; i < N; i++) {
      const k = 3 * i
      let vx = v[k]
      let vy = v[k + 1] - g * h
      let vz = v[k + 2]
      const sp = Math.sqrt(vx * vx + vy * vy + vz * vz)
      const f = 1 / (1 + (airK * sp + lin) * h)
      vx *= f
      vy *= f
      vz *= f
      const px = x[k]
      const py = x[k + 1]
      const pz = x[k + 2]
      if (py < ceil) {
        const d = heightAt(px, pz, t) - py
        if (d > 0) {
          const wet = d >= c.wetDepth ? 1 : d / c.wetDepth
          vy += g * h * c.buoyancy * wet
          waterVelocityAt(px, pz, t, _wv)
          const rx = vx - _wv.x
          const ry = vy - _wv.y
          const rz = vz - _wv.z
          const rate = (c.waterLin + c.waterQuad * Math.sqrt(rx * rx + ry * ry + rz * rz)) * wet * ms
          const fw = 1 / (1 + rate * h)
          vx = _wv.x + rx * fw
          vy = _wv.y + ry * fw
          vz = _wv.z + rz * fw
        }
      }
      v[k] = vx
      v[k + 1] = vy
      v[k + 2] = vz
      xp[k] = px
      xp[k + 1] = py
      xp[k + 2] = pz
      x[k] = px + vx * h
      x[k + 1] = py + vy * h
      x[k + 2] = pz + vz * h
    }

    // --- solve: one-sided XPBD distance constraints. Instead of slow Gauss-Seidel sweeps (which make a
    //     light 32-link chain feel ~10x softer than EA), the linearised constraint system is solved
    //     exactly per iteration with a tridiagonal (Thomas) solve over each run of active constraints.
    lam.fill(0)
    const alphaT = rest / (this.softEA ? this.EAEff : c.EA) / (h * h)
    for (let it = 0; it < c.iterations; it++) this.solveChain(rest, invM, alphaT, this.dampTau() / h)

    // --- update velocities (interior)
    for (let i = 1; i < N; i++) {
      const k = 3 * i
      v[k] = (x[k] - xp[k]) * inv_h
      v[k + 1] = (x[k + 1] - xp[k + 1]) * inv_h
      v[k + 2] = (x[k + 2] - xp[k + 2]) * inv_h
    }

    // --- end forces
    const h2 = h * h
    const tA = Math.max(0, -lam[0] / h2)
    const tB = Math.max(0, -lam[N - 1] / h2)
    this.sumA += tA
    this.sumB += tB
    this.subCount++
    if (tA > this.peakTension) this.peakTension = tA
    if (tB > this.peakTension) this.peakTension = tB
    const fa = Math.min(tA, c.maxTension)
    const fb = Math.min(tB, c.maxTension)
    // A: toward particle 1; B: toward particle N-1
    this.endDir(0, 3, this.lastForceA, fa)
    this.endDir(kb, kb - 3, this.lastForceB, fb)
    this.forceA.add(this.lastForceA)
    this.forceB.add(this.lastForceB)
  }

  private endDir(from: number, to: number, out: Vector3, mag: number) {
    const x = this.x
    const dx = x[to] - x[from]
    const dy = x[to + 1] - x[from + 1]
    const dz = x[to + 2] - x[from + 2]
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (l < 1e-9) out.set(0, 0, 0)
    else out.set(dx, dy, dz).multiplyScalar(mag / l)
  }

  /**
   * One Newton iteration of the XPBD system (J M^-1 J^T + alpha~) dlam = -C - alpha~ lam, restricted to the
   * active constraints (stretched, or already carrying tension). Constraint s couples only with s +- 1
   * through the shared particle, so each run of active constraints is a tridiagonal system.
   */
  private solveChain(rest: number, invM: number, alphaT: number, g: number) {
    const x = this.x
    const N = this.n
    const lam = this.lam
    const nx = this.nx
    const ny = this.ny
    const nz = this.nz
    const diag = this.diag
    const off = this.off
    const rhs = this.rhs
    const cp = this.cp
    const act = this.act
    // a segment at (almost exactly) its rest length belongs to the taut chain: include it, so strain
    // waves cross the whole rope in one solve instead of one segment per iteration
    const tol = ACTIVE_TOL * rest
    for (let s = 0; s < N; s++) {
      const i = 3 * s
      const dx = x[i + 3] - x[i]
      const dy = x[i + 4] - x[i + 1]
      const dz = x[i + 5] - x[i + 2]
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
      const C = len - rest
      if (len < 1e-9 || (C <= -tol && lam[s] >= 0)) {
        act[s] = 0
        continue
      }
      act[s] = 1
      nx[s] = dx / len
      ny[s] = dy / len
      nz[s] = dz / len
      const wi = s === 0 ? 0 : invM
      const wj = s === N - 1 ? 0 : invM
      diag[s] = (1 + g) * (wi + wj) + alphaT
      // Kelvin-Voigt damping (implicit): force = -(k C + c dC/dt), tau = c / k, dC/dt ~ n . (dx_j - dx_i) / h
      const xp = this.xp
      const rate = (x[i + 3] - xp[i + 3] - x[i] + xp[i]) * nx[s] + (x[i + 4] - xp[i + 4] - x[i + 1] + xp[i + 1]) * ny[s] + (x[i + 5] - xp[i + 5] - x[i + 2] + xp[i + 2]) * nz[s]
      rhs[s] = -C - alphaT * lam[s] - g * rate
    }
    // couplings between neighbours: -w_shared * (n_s . n_s+1)
    for (let s = 0; s < N - 1; s++) {
      off[s] = act[s] && act[s + 1] ? -(1 + g) * invM * (nx[s] * nx[s + 1] + ny[s] * ny[s + 1] + nz[s] * nz[s + 1]) : 0
    }
    // Thomas algorithm per run; solution (dlam) is left in rhs
    let s = 0
    while (s < N) {
      if (!act[s]) {
        s++
        continue
      }
      let e = s
      while (e + 1 < N && act[e + 1]) e++
      // forward elimination
      let denom = diag[s]
      cp[s] = off[s] / denom
      rhs[s] = rhs[s] / denom
      for (let k = s + 1; k <= e; k++) {
        denom = diag[k] - off[k - 1] * cp[k - 1]
        cp[k] = k < e ? off[k] / denom : 0
        rhs[k] = (rhs[k] - off[k - 1] * rhs[k - 1]) / denom
      }
      for (let k = e - 1; k >= s; k--) rhs[k] -= cp[k] * rhs[k + 1]
      s = e + 1
    }
    // clamp (one-sided), apply position corrections
    for (let k = 0; k < N; k++) {
      if (!act[k]) continue
      let l1 = lam[k] + rhs[k]
      if (l1 > 0) l1 = 0
      const dl = l1 - lam[k]
      lam[k] = l1
      const wi = k === 0 ? 0 : invM
      const wj = k === N - 1 ? 0 : invM
      const i = 3 * k
      x[i] -= wi * nx[k] * dl
      x[i + 1] -= wi * ny[k] * dl
      x[i + 2] -= wi * nz[k] * dl
      x[i + 3] += wj * nx[k] * dl
      x[i + 4] += wj * ny[k] * dl
      x[i + 5] += wj * nz[k] * dl
    }
  }

  /** Call after the last substep of a 60 Hz step. */
  endStep() {
    const c = this.subCount || 1
    this.tensionA = this.sumA / c
    this.tensionB = this.sumB / c
    this.forceA.multiplyScalar(1 / c)
    this.forceB.multiplyScalar(1 / c)
    this.winchTension += (this.tensionA - this.winchTension) * 0.25
    this.pathLength = this.measure()
    this.isTaut = Math.max(this.tensionA, this.tensionB) > 25 && this.pathLength > this.L * 0.999
    this.copyCur()
  }

  /**
   * Standalone 60 Hz step for ends that are NOT coupled to bodies (docked mode, tests): winch, then
   * `substeps` substeps with both ends linearly interpolated from their previous to their current pose.
   */
  stepFree(dt: number, t: number, a0: Vector3, a1: Vector3, b0: Vector3, b1: Vector3, runWinch = true) {
    if (runWinch) this.updateWinch(dt)
    this.beginStep()
    const S = config.rope.substeps
    const h = dt / S
    for (let k = 1; k <= S; k++) {
      const f = k / S
      this.substep(
        h,
        t + k * h,
        a0.x + (a1.x - a0.x) * f,
        a0.y + (a1.y - a0.y) * f,
        a0.z + (a1.z - a0.z) * f,
        b0.x + (b1.x - b0.x) * f,
        b0.y + (b1.y - b0.y) * f,
        b0.z + (b1.z - b0.z) * f,
      )
    }
    this.endStep()
  }

  /** Interpolated particle position (render) into out, by loop alpha. */
  renderPoint(i: number, alpha: number, out: Vector3): Vector3 {
    const k = 3 * i
    return out.set(
      this.prev[k] + (this.cur[k] - this.prev[k]) * alpha,
      this.prev[k + 1] + (this.cur[k + 1] - this.prev[k + 1]) * alpha,
      this.prev[k + 2] + (this.cur[k + 2] - this.prev[k + 2]) * alpha,
    )
  }
}
