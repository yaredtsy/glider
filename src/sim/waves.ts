import { config } from '../game/config'

/**
 * Gerstner waves. Per wave (k = 2π/λ, ω = sqrt(g k), θ = k·(D·x0) − ω t):
 *   x = x0 − Dx·A·sin θ ,  z = z0 − Dz·A·sin θ ,  y = A·cos θ
 * Steepness (k·A) summed over waves must stay <= 0.85 to avoid looping crests.
 * Base amplitudes below are for seaState = 1; the max seaState (1.5) gives sum = 0.85.
 */
export interface WaveParam {
  /** direction angle (rad) in the XZ plane */
  angle: number
  wavelength: number
  /** k·A at seaState = 1 */
  steepness: number
  // derived
  dx: number
  dz: number
  k: number
  omega: number
  /** c = sqrt(g/k) phase speed */
  c: number
  /** base amplitude at seaState = 1 */
  amp: number
}

const G = 9.81
export const MAX_SEA_STATE = 1.5

function make(angleDeg: number, wavelength: number, steepness: number): WaveParam {
  const angle = (angleDeg * Math.PI) / 180
  const k = (2 * Math.PI) / wavelength
  return {
    angle,
    wavelength,
    steepness,
    dx: Math.cos(angle),
    dz: Math.sin(angle),
    k,
    omega: Math.sqrt(G * k),
    c: Math.sqrt(G / k),
    amp: steepness / k,
  }
}

// Steepness sum = 0.566; x1.5 (max sea state) = 0.85
export const WAVES: readonly WaveParam[] = [
  make(20, 60, 0.1),
  make(-35, 31, 0.14),
  make(75, 18, 0.16),
  make(-100, 9, 0.166),
]
export const NUM_WAVES = WAVES.length

export interface V3Like {
  x: number
  y: number
  z: number
}

/** Displaced position of undisplaced grid point (x0, z0) at time t. */
export function displace(x0: number, z0: number, t: number, out: V3Like): V3Like {
  const s = config.waves.seaState
  let x = x0
  let y = 0
  let z = z0
  for (let i = 0; i < NUM_WAVES; i++) {
    const w = WAVES[i]
    const a = w.amp * s
    const th = w.k * (w.dx * x0 + w.dz * z0) - w.omega * t
    const sn = Math.sin(th)
    x -= w.dx * a * sn
    z -= w.dz * a * sn
    y += a * Math.cos(th)
  }
  out.x = x
  out.y = y
  out.z = z
  return out
}

const _inv = { x: 0, z: 0 }
/** diagnostics: invert() evaluations (cache misses) and cache hits since the last reset */
export const waveStats = { invert: 0, hits: 0 }
/** one-entry cache: heightAt / waterVelocityAt / normalAt at the same point and time share one inversion */
let _cx = NaN
let _cz = NaN
let _ct = NaN
let _cs = NaN
let _ci = 0
/** stop iterating once the fixed point moves less than this (m) */
const INVERT_TOL = 2e-4

/** Invert horizontal displacement: find (x0, z0) whose displaced position is (x, z). Writes to _inv. */
function invert(x: number, z: number, t: number) {
  const s = config.waves.seaState
  const iters = config.waves.iterations
  if (x === _cx && z === _cz && t === _ct && s === _cs && iters === _ci) {
    waveStats.hits++
    return
  }
  waveStats.invert++
  let x0 = x
  let z0 = z
  for (let it = 0; it < iters; it++) {
    let hx = 0
    let hz = 0
    for (let i = 0; i < NUM_WAVES; i++) {
      const w = WAVES[i]
      const a = w.amp * s
      const sn = Math.sin(w.k * (w.dx * x0 + w.dz * z0) - w.omega * t)
      hx -= w.dx * a * sn
      hz -= w.dz * a * sn
    }
    const nx = x - hx
    const nz = z - hz
    const moved = Math.abs(nx - x0) + Math.abs(nz - z0)
    x0 = nx
    z0 = nz
    if (moved < INVERT_TOL) break // converged: calm seas need 1-2 passes instead of the full count
  }
  _inv.x = x0
  _inv.z = z0
  _cx = x
  _cz = z
  _ct = t
  _cs = s
  _ci = iters
}

/** Water surface height at world (x, z). */
export function heightAt(x: number, z: number, t: number): number {
  invert(x, z, t)
  const s = config.waves.seaState
  let y = 0
  for (let i = 0; i < NUM_WAVES; i++) {
    const w = WAVES[i]
    y += w.amp * s * Math.cos(w.k * (w.dx * _inv.x + w.dz * _inv.z) - w.omega * t)
  }
  return y
}

/** Unit surface normal at world (x, z). Exact cross product of the surface tangents. */
export function normalAt(x: number, z: number, t: number, out: V3Like): V3Like {
  invert(x, z, t)
  const s = config.waves.seaState
  let xx = 0 // Σ Dx² kA cos
  let zz = 0 // Σ Dz² kA cos
  let xz = 0 // Σ DxDz kA cos
  let sx = 0 // Σ Dx kA sin
  let sz = 0 // Σ Dz kA sin
  for (let i = 0; i < NUM_WAVES; i++) {
    const w = WAVES[i]
    const ka = w.k * w.amp * s
    const th = w.k * (w.dx * _inv.x + w.dz * _inv.z) - w.omega * t
    const c = Math.cos(th) * ka
    const sn = Math.sin(th) * ka
    xx += w.dx * w.dx * c
    zz += w.dz * w.dz * c
    xz += w.dx * w.dz * c
    sx += w.dx * sn
    sz += w.dz * sn
  }
  // dP/dx0 = (1 - xx, -sx, -xz) ; dP/dz0 = (-xz, -sz, 1 - zz) ; N = dPdz0 × dPdx0
  const ax = -xz, ay = -sz, az = 1 - zz
  const bx = 1 - xx, by = -sx, bz = -xz
  let nx = ay * bz - az * by
  let ny = az * bx - ax * bz
  let nz = ax * by - ay * bx
  const l = Math.hypot(nx, ny, nz) || 1
  nx /= l
  ny /= l
  nz /= l
  out.x = nx
  out.y = ny
  out.z = nz
  return out
}

/** Velocity of the water surface particle at world (x, z). */
export function waterVelocityAt(x: number, z: number, t: number, out: V3Like): V3Like {
  invert(x, z, t)
  const s = config.waves.seaState
  let vx = 0
  let vy = 0
  let vz = 0
  for (let i = 0; i < NUM_WAVES; i++) {
    const w = WAVES[i]
    const a = w.amp * s
    const th = w.k * (w.dx * _inv.x + w.dz * _inv.z) - w.omega * t
    const wa = w.omega * a
    const c = Math.cos(th)
    vx += w.dx * wa * c
    vz += w.dz * wa * c
    vy += wa * Math.sin(th)
  }
  out.x = vx
  out.y = vy
  out.z = vz
  return out
}

/**
 * Pack wave params for shaders. Two vec4 per wave:
 *   A = (dx, dz, k, omega), B = (amplitude * seaState, 0, 0, 0)
 * `out` must have length >= NUM_WAVES * 8. Layout: [A0, B0, A1, B1, ...].
 */
export function packWaves(out: Float32Array | number[]): void {
  const s = config.waves.seaState
  for (let i = 0; i < NUM_WAVES; i++) {
    const w = WAVES[i]
    const o = i * 8
    out[o] = w.dx
    out[o + 1] = w.dz
    out[o + 2] = w.k
    out[o + 3] = w.omega
    out[o + 4] = w.amp * s
    out[o + 5] = 0
    out[o + 6] = 0
    out[o + 7] = 0
  }
}

/** Write packed wave params into two arrays of THREE.Vector4-like objects (uniform vec4 arrays). */
export function writeWaveUniforms(
  a: { set(x: number, y: number, z: number, w: number): unknown }[],
  b: { set(x: number, y: number, z: number, w: number): unknown }[],
): void {
  const s = config.waves.seaState
  for (let i = 0; i < NUM_WAVES; i++) {
    const w = WAVES[i]
    a[i].set(w.dx, w.dz, w.k, w.omega)
    b[i].set(w.amp * s, 0, 0, 0)
  }
}
