import { Vector3 } from 'three'
import { config } from '../game/config'
import type { Glider } from './glider'
import type { Collider, MapBounds, MapDef } from './maps/types'
import type { TowBoat } from './towboat'

/**
 * Static-obstacle collision (docs/MAPS_PLAN.md 2.3). Pure and allocation-free after construction.
 * Everything is a sphere test: `Collision.sphere(p, r, out)` finds the deepest penetration of a sphere against the
 * ground height field (banks above the waterline are walls) and every collider near it (uniform XZ grid).
 *  - boat: hull sample points -> positional push-out + impulse (restitution, friction). A hit is a bump, never a crash.
 *  - glider: rider body + both wingtips -> `glider.hitObstacle()` (crash reason 'obstacle'); a diving rider slides along the bed instead.
 */
export interface Hit {
  /** unit normal pointing out of the solid */
  n: Vector3
  /** penetration depth along n (m) */
  depth: number
}
export const makeHit = (): Hit => ({ n: new Vector3(0, 1, 0), depth: 0 })

const GRID_CELL = 16
/** colliders are listed in every cell within this margin (m) of their box: >= the largest sphere radius */
const GRID_MARGIN = 3
/** the push-out along a shallow bank wall is capped (m per step) */
const MAX_PUSH = 2
const GRAD_EPS = 0.5
/** below this horizontal slope a bank above the waterline is treated as flat ground (vertical normal) */
const WALL_SLOPE = 0.35

/** Uniform XZ grid over the map bounds. Query with `find(x, z)`, then read `items[lo..hi)` (collider indices). */
export class ColliderGrid {
  readonly items: Int32Array
  lo = 0
  hi = 0
  private readonly start: Int32Array
  private readonly minX: number
  private readonly minZ: number
  private readonly nx: number
  private readonly nz: number

  constructor(colliders: Collider[], bounds: MapBounds) {
    this.minX = bounds.minX
    this.minZ = bounds.minZ
    this.nx = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / GRID_CELL))
    this.nz = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ) / GRID_CELL))
    const cells = this.nx * this.nz
    this.start = new Int32Array(cells + 1)
    const each = (fn: (cell: number, i: number) => void) => {
      for (let i = 0; i < colliders.length; i++) {
        const [x0, x1, z0, z1] = colliderAabbXZ(colliders[i])
        const ix0 = this.cx(x0 - GRID_MARGIN)
        const ix1 = this.cx(x1 + GRID_MARGIN)
        const iz0 = this.cz(z0 - GRID_MARGIN)
        const iz1 = this.cz(z1 + GRID_MARGIN)
        for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) fn(iz * this.nx + ix, i)
      }
    }
    each((c) => this.start[c + 1]++)
    for (let c = 0; c < cells; c++) this.start[c + 1] += this.start[c]
    this.items = new Int32Array(this.start[cells])
    const fill = this.start.slice(0, cells)
    each((c, i) => (this.items[fill[c]++] = i))
  }

  private cx(x: number) {
    const i = Math.floor((x - this.minX) / GRID_CELL)
    return i < 0 ? 0 : i >= this.nx ? this.nx - 1 : i
  }
  private cz(z: number) {
    const i = Math.floor((z - this.minZ) / GRID_CELL)
    return i < 0 ? 0 : i >= this.nz ? this.nz - 1 : i
  }

  /** Select the cell holding (x, z): sets lo / hi. Points outside the bounds use the nearest edge cell. */
  find(x: number, z: number) {
    const c = this.cz(z) * this.nx + this.cx(x)
    this.lo = this.start[c]
    this.hi = this.start[c + 1]
  }
}

/** [minX, maxX, minZ, maxZ] (setup only, may allocate) */
function colliderAabbXZ(c: Collider): [number, number, number, number] {
  switch (c.kind) {
    case 'box': {
      const cs = Math.abs(Math.cos(c.yaw))
      const sn = Math.abs(Math.sin(c.yaw))
      const ex = c.hx * cs + c.hz * sn
      const ez = c.hx * sn + c.hz * cs
      return [c.cx - ex, c.cx + ex, c.cz - ez, c.cz + ez]
    }
    case 'cyl':
      return [c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r]
    case 'capsule':
      return [Math.min(c.ax, c.bx) - c.r, Math.max(c.ax, c.bx) + c.r, Math.min(c.az, c.bz) - c.r, Math.max(c.az, c.bz) + c.r]
  }
}

const _t = makeHit()

export class Collision {
  map: MapDef | null = null
  private grid: ColliderGrid | null = null
  private colliders: Collider[] = []
  private ground: (x: number, z: number) => number = () => -1e9

  setMap(map: MapDef) {
    this.map = map
    this.colliders = map.colliders
    this.ground = map.groundHeightAt
    this.grid = new ColliderGrid(map.colliders, map.bounds)
  }

  /** Deepest penetration of the sphere (p, r) against the terrain and the colliders. Fills `out`; returns true when depth > 0. */
  sphere(p: Vector3, r: number, out: Hit): boolean {
    out.depth = 0
    this.terrain(p, r, out)
    return this.solids(p, r, out)
  }

  /** The terrain only (bed and banks). */
  bed(p: Vector3, r: number, out: Hit): boolean {
    out.depth = 0
    this.terrain(p, r, out)
    return out.depth > 0
  }

  /** The colliders only; keeps `out` when it is already deeper. */
  solids(p: Vector3, r: number, out: Hit): boolean {
    const grid = this.grid
    if (!grid) return out.depth > 0
    grid.find(p.x, p.z)
    for (let k = grid.lo; k < grid.hi; k++) {
      const c = this.colliders[grid.items[k]]
      _t.depth = 0
      if (c.kind === 'box') hitBox(c, p, r, _t)
      else if (c.kind === 'cyl') hitCyl(c, p, r, _t)
      else hitCapsule(c, p, r, _t)
      if (_t.depth > out.depth) {
        out.depth = _t.depth
        out.n.copy(_t.n)
      }
    }
    return out.depth > 0
  }

  /** The ground as a height field. Banks above `collision.landLevel` push horizontally (a wall); the bed and flat ground push up. */
  private terrain(p: Vector3, r: number, out: Hit) {
    const g = this.ground(p.x, p.z)
    const vd = g + r - p.y
    if (vd <= 0) return
    const gx = (this.ground(p.x + GRAD_EPS, p.z) - this.ground(p.x - GRAD_EPS, p.z)) / (2 * GRAD_EPS)
    const gz = (this.ground(p.x, p.z + GRAD_EPS) - this.ground(p.x, p.z - GRAD_EPS)) / (2 * GRAD_EPS)
    const gh = Math.hypot(gx, gz)
    if (g > config.collision.landLevel && gh > WALL_SLOPE) {
      out.n.set(-gx / gh, 0, -gz / gh)
      out.depth = Math.min(vd / gh, MAX_PUSH)
    } else {
      const inv = 1 / Math.sqrt(gx * gx + gz * gz + 1)
      out.n.set(-gx * inv, inv, -gz * inv)
      out.depth = vd * inv
    }
  }
}

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x)

function hitBox(c: Extract<Collider, { kind: 'box' }>, p: Vector3, r: number, out: Hit) {
  const dx = p.x - c.cx
  const dz = p.z - c.cz
  const cs = Math.cos(c.yaw)
  const sn = Math.sin(c.yaw)
  const lx = dx * cs - dz * sn
  const ly = p.y - c.cy
  const lz = dx * sn + dz * cs
  const ox = lx - clamp(lx, -c.hx, c.hx)
  const oy = ly - clamp(ly, -c.hy, c.hy)
  const oz = lz - clamp(lz, -c.hz, c.hz)
  const d2 = ox * ox + oy * oy + oz * oz
  if (d2 > r * r) return
  let nx: number
  let ny: number
  let nz: number
  if (d2 > 1e-12) {
    const d = Math.sqrt(d2)
    out.depth = r - d
    nx = ox / d
    ny = oy / d
    nz = oz / d
  } else {
    // the centre is inside: leave through the nearest face
    const px = c.hx - Math.abs(lx)
    const py = c.hy - Math.abs(ly)
    const pz = c.hz - Math.abs(lz)
    nx = ny = nz = 0
    if (px <= py && px <= pz) {
      nx = lx < 0 ? -1 : 1
      out.depth = r + px
    } else if (py <= pz) {
      ny = ly < 0 ? -1 : 1
      out.depth = r + py
    } else {
      nz = lz < 0 ? -1 : 1
      out.depth = r + pz
    }
  }
  out.n.set(nx * cs + nz * sn, ny, -nx * sn + nz * cs)
}

function hitCyl(c: Extract<Collider, { kind: 'cyl' }>, p: Vector3, r: number, out: Hit) {
  const dx = p.x - c.x
  const dz = p.z - c.z
  const dh = Math.hypot(dx, dz)
  if (dh <= c.r && p.y >= c.y0 && p.y <= c.y1) {
    // inside: radial, or out through the end caps
    const pr = c.r - dh
    const pb = p.y - c.y0
    const pt = c.y1 - p.y
    if (pr <= pb && pr <= pt) {
      if (dh > 1e-6) out.n.set(dx / dh, 0, dz / dh)
      else out.n.set(1, 0, 0)
      out.depth = r + pr
    } else if (pb <= pt) {
      out.n.set(0, -1, 0)
      out.depth = r + pb
    } else {
      out.n.set(0, 1, 0)
      out.depth = r + pt
    }
    return
  }
  const qh = Math.min(dh, c.r)
  const k = dh > 1e-9 ? qh / dh : 0
  const ox = dx - dx * k
  const oy = p.y - clamp(p.y, c.y0, c.y1)
  const oz = dz - dz * k
  const d2 = ox * ox + oy * oy + oz * oz
  if (d2 >= r * r) return
  const d = Math.sqrt(d2)
  if (d < 1e-9) return
  out.depth = r - d
  out.n.set(ox / d, oy / d, oz / d)
}

function hitCapsule(c: Extract<Collider, { kind: 'capsule' }>, p: Vector3, r: number, out: Hit) {
  const abx = c.bx - c.ax
  const aby = c.by - c.ay
  const abz = c.bz - c.az
  const l2 = abx * abx + aby * aby + abz * abz
  const t = l2 > 1e-12 ? clamp(((p.x - c.ax) * abx + (p.y - c.ay) * aby + (p.z - c.az) * abz) / l2, 0, 1) : 0
  const ox = p.x - (c.ax + abx * t)
  const oy = p.y - (c.ay + aby * t)
  const oz = p.z - (c.az + abz * t)
  const R = r + c.r
  const d2 = ox * ox + oy * oy + oz * oz
  if (d2 >= R * R) return
  const d = Math.sqrt(d2)
  out.depth = R - d
  if (d > 1e-6) out.n.set(ox / d, oy / d, oz / d)
  else out.n.set(0, 1, 0)
}

// ------------------------------------------------------------------------------------------------------------------
// bodies
// ------------------------------------------------------------------------------------------------------------------
const _w = new Vector3()
const _r = new Vector3()
const _vp = new Vector3()
const _rxn = new Vector3()
const _l = new Vector3()
const _iw = new Vector3()
const _tg = new Vector3()
const _hp = new Vector3()
const _hit = makeHit()
const _worst = makeHit()

const BOAT_ITERATIONS = 3
/** closing speed (m/s) under which a contact does not bounce (resting contact stays quiet) */
const BOUNCE_MIN = 0.5

let boatKey = ''
/** hull sample points (boat frame): 4 bottom corners, 4 top corners, bow tip and stern centre at mid height */
const boatPts: Vector3[] = Array.from({ length: 10 }, () => new Vector3())
function refreshBoatPoints() {
  const c = config.towboat
  const key = `${c.width}|${c.length}|${c.height}|${c.bottomY}`
  if (key === boatKey) return
  boatKey = key
  const hw = c.width / 2
  const hl = c.length / 2
  const yb = c.bottomY
  const yt = c.bottomY + c.height
  let i = 0
  for (const y of [yb, yt]) for (const x of [-hw, hw]) for (const z of [-hl, hl]) boatPts[i++].set(x, y, z)
  boatPts[i++].set(0, 0.5 * (yb + yt), -hl)
  boatPts[i].set(0, 0.5 * (yb + yt), hl)
}

/**
 * Push the boat out of the terrain / colliders and remove the closing velocity (restitution, friction). Call once per
 * sim step after the boat is integrated. Banks above the waterline are walls; the boat is never crashed by a hit.
 */
export function collideBoat(col: Collision, boat: TowBoat): void {
  refreshBoatPoints()
  const b = boat.body
  const cc = config.collision
  for (let it = 0; it < BOAT_ITERATIONS; it++) {
    _worst.depth = 0
    for (let i = 0; i < boatPts.length; i++) {
      b.localToWorld(boatPts[i], _w)
      if (col.sphere(_w, cc.boatRadius, _hit) && _hit.depth > _worst.depth) {
        _worst.depth = _hit.depth
        _worst.n.copy(_hit.n)
        _hp.copy(_w)
      }
    }
    if (_worst.depth <= 0) return
    const n = _worst.n
    b.pos.addScaledVector(n, _worst.depth)
    _hp.addScaledVector(n, _worst.depth)
    _r.subVectors(_hp, b.pos)
    b.pointVelocity(_hp, _vp)
    const vn = _vp.dot(n)
    if (vn >= 0) continue
    // impulse j along n: the linear response is the whole body (a bump stops the boat), the torque of the contact point is
    // only taken in part (`spin`), so a corner hit does not spin the boat round
    _rxn.crossVectors(_r, n)
    b.worldToLocalDir(_rxn, _l)
    _l.set(_l.x / b.inertia.x, _l.y / b.inertia.y, _l.z / b.inertia.z)
    b.dirToWorld(_l, _iw) // I^-1 (r x n) in the world frame
    const denom = b.invMass
    const e = vn < -BOUNCE_MIN ? cc.restitution : 0
    const j = (-(1 + e) * vn) / denom
    b.vel.addScaledVector(n, j * b.invMass)
    b.angVel.addScaledVector(_iw, j * cc.spin)
    // tangential friction (Coulomb, linear): at most the whole tangential speed
    _tg.copy(_vp).addScaledVector(n, -vn)
    const vt = _tg.length()
    if (vt > 1e-4) {
      const jt = Math.min(cc.friction * j, vt / denom)
      b.vel.addScaledVector(_tg, (-jt * b.invMass) / vt)
    }
  }
}

/** a diving rider below this height (m) slides along the ground instead of crashing on it (the water surface plus a wave) */
const SLED_TOP = 0.8
/** a glider sphere against the world; `solidsOnly` skips the terrain */
function hits(col: Collision, p: Vector3, r: number, solidsOnly: boolean): boolean {
  if (!solidsOnly) return col.sphere(p, r, _hit)
  _hit.depth = 0
  return col.solids(p, r, _hit)
}

/** Rider body + both wingtips against the world. Returns true when the glider hit something (and crashes it). */
export function collideGlider(col: Collision, g: Glider): boolean {
  if (!g.active || g.crashed || g.kinematic) return false
  const b = g.body
  const cc = config.collision
  // a diving rider is a sled on the bed and the banks: it slides along them, no wipeout. Solids (piers, poles, trunks) still are one.
  const sled = g.diving && b.pos.y < SLED_TOP
  if (sled && col.bed(b.pos, cc.riderRadius, _hit)) {
    const n = _hit.n
    b.pos.addScaledVector(n, _hit.depth)
    const vn = b.vel.dot(n)
    if (vn < 0) b.vel.addScaledVector(n, -vn)
  }
  if (hits(col, b.pos, cc.riderRadius, sled)) {
    g.hitObstacle()
    return true
  }
  // wingtips in the rig frame (like the water contact points), pulled in as the wing folds / the dive shape closes
  const f = Math.max(0.15, g.rider.fold * (1 - 0.7 * g.rider.dive))
  for (let s = -1; s <= 1; s += 2) {
    _r.set(s * cc.wingHalfSpan * f - g.cg.x, 0.15 - g.cg.y, 0.1 - g.cg.z).applyQuaternion(b.quat)
    _w.copy(b.pos).add(_r)
    if (hits(col, _w, cc.wingtipRadius, sled)) {
      g.hitObstacle()
      return true
    }
  }
  return false
}
