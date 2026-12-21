import { channelTerrain } from './channel'
import type { Collider, Gate, MapDef } from './types'

/**
 * Amazon River: a ~120 m wide brown river (bed -15 m) meandering ~1.2 km through jungle, three sandbar islands, and a
 * 25 m tributary that leaves the main river on the west bank and rejoins it (bed -9 m) with a fallen trunk across it.
 * Pure data: `amazonScene` (trees, branches, trunk) is what AmazonScenery renders; the colliders are derived from it.
 */
type P = { x: number; z: number }

const MAIN: P[] = [
  { x: 0, z: 300 },
  { x: 0, z: 100 },
  { x: -30, z: -50 },
  { x: -80, z: -200 },
  { x: -70, z: -350 },
  { x: -10, z: -480 },
  { x: 60, z: -620 },
  { x: 80, z: -780 },
  { x: 30, z: -920 },
  { x: -40, z: -1060 },
  { x: -60, z: -1400 },
]
const TRIB: P[] = [
  { x: -80, z: -210 },
  { x: -160, z: -240 },
  { x: -230, z: -300 },
  { x: -260, z: -400 },
  { x: -230, z: -500 },
  { x: -150, z: -560 },
  { x: -80, z: -585 },
  { x: -10, z: -590 },
]
/** sandbar islands (axis-aligned ellipses in xz) */
const ISLANDS = [
  { x: -40, z: -330, rx: 18, rz: 55, peak: 2.6 },
  { x: 108, z: -700, rx: 26, rz: 70, peak: 2.4 },
  { x: 20, z: -1000, rx: 16, rz: 45, peak: 2.2 },
]
const MAIN_BED = -15
const TRIB_BED = -9
const BANK_Y = 4

const mainGround = channelTerrain({ path: MAIN, width: 120, bedY: MAIN_BED, bankY: BANK_Y, slope: 14, bankRise: 0.05, riseRange: 60, noise: 0.9 })
const tribGround = channelTerrain({ path: TRIB, width: 25, bedY: TRIB_BED, bankY: BANK_Y, slope: 8, bankRise: 0.05, riseRange: 60, noise: 0.9 })
const sm = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))

function ground(x: number, z: number): number {
  let h = Math.min(mainGround(x, z), tribGround(x, z))
  for (const i of ISLANDS) {
    const dx = (x - i.x) / i.rx
    const dz = (z - i.z) / i.rz
    const q = dx * dx + dz * dz
    if (q < 1) {
      const t = sm((1 - Math.sqrt(q)) / 0.55)
      const g = MAIN_BED + (i.peak - MAIN_BED) * t
      if (g > h) h = g
    }
  }
  return h
}

// ---- deterministic scenery data ----
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface AmazonTree {
  x: number
  /** ground y at the base */
  y: number
  z: number
  /** trunk top / canopy centre height above the base */
  h: number
  /** trunk radius at the base */
  tr: number
  /** canopy radius (ellipsoid, y squashed to 0.75) */
  cr: number
  shade: number
  giant: boolean
  /** has colliders (trunk cylinder + canopy capsule) */
  solid: boolean
}

const BOUNDS = { minX: -460, maxX: 460, minZ: -1320, maxZ: 320 }
const MAX_SOLID = 190

function waterDist(x: number, z: number, max: number): number {
  for (let d = 8; d <= max; d += 8) {
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4
      if (ground(x + Math.cos(a) * d, z + Math.sin(a) * d) < -0.3) return d
    }
  }
  return Infinity
}

function pointAt(path: P[], s: number): { x: number; z: number; tx: number; tz: number } {
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]
    const b = path[i + 1]
    const l = Math.hypot(b.x - a.x, b.z - a.z)
    if (s <= l || i === path.length - 2) {
      const t = Math.min(1, s / l)
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, tx: (b.x - a.x) / l, tz: (b.z - a.z) / l }
    }
    s -= l
  }
  throw new Error('unreachable')
}

function buildScene() {
  const r = rng(7)
  const trees: AmazonTree[] = []
  const structures: Collider[] = []
  const colliders: Collider[] = []

  // giant emergent trees on both banks with a branch reaching over the water
  const giants: { s: number; side: number; branchY: number }[] = [
    { s: 330, side: 1, branchY: 20 },
    { s: 420, side: -1, branchY: 26 },
    { s: 600, side: 1, branchY: 9 },
    { s: 760, side: -1, branchY: 22 },
    { s: 900, side: 1, branchY: 24 },
    { s: 1050, side: -1, branchY: 14 },
    { s: 1250, side: 1, branchY: 21 },
    { s: 1450, side: -1, branchY: 25 },
    { s: 1650, side: 1, branchY: 18 },
    { s: 1800, side: -1, branchY: 23 },
  ]
  for (const g of giants) {
    const p = pointAt(MAIN, g.s)
    const nx = -p.tz * g.side
    const nz = p.tx * g.side
    let d = 40
    while (ground(p.x + nx * d, p.z + nz * d) < 2.5 && d < 200) d += 2
    d += 4
    const x = p.x + nx * d
    const z = p.z + nz * d
    const y = ground(x, z)
    const h = 58 + r() * 8
    trees.push({ x, y, z, h, tr: 2.2, cr: 15 + r() * 3, shade: 2, giant: true, solid: true })
    const len = Math.min(d - 14, 46)
    const by = y + g.branchY
    structures.push({ kind: 'capsule', ax: x, ay: by, az: z, bx: x - nx * len, by: by + 5, bz: z - nz * len, r: 1.0 })
    if (g.branchY > 15) structures.push({ kind: 'capsule', ax: x, ay: by + 12, az: z, bx: x - nx * len * 0.55 + nz * 8, by: by + 15, bz: z - nz * len * 0.55 - nx * 8, r: 0.7 })
  }

  // jungle: jittered grid over everything that is dry land
  const CELL = 16
  const cand: AmazonTree[] = []
  for (let gz = BOUNDS.minZ; gz < BOUNDS.maxZ; gz += CELL) {
    for (let gx = BOUNDS.minX; gx < BOUNDS.maxX; gx += CELL) {
      const x = gx + r() * CELL
      const z = gz + r() * CELL
      const y = ground(x, z)
      if (y < 1.4) continue
      let small = false
      for (const i of ISLANDS) {
        const dx = (x - i.x) / i.rx
        const dz = (z - i.z) / i.rz
        if (dx * dx + dz * dz < 1) small = true
      }
      if (small && r() < 0.6) continue
      let tooClose = false
      for (const t of trees) {
        if (t.giant && Math.hypot(t.x - x, t.z - z) < t.cr + 4) {
          tooClose = true
          break
        }
      }
      if (tooClose) continue
      const k = small ? 0.35 : 1
      const h = (22 + r() * 11) * k
      cand.push({ x, y, z, h, tr: (0.55 + r() * 0.4) * (small ? 0.7 : 1), cr: (6.5 + r() * 4.5) * (small ? 0.7 : 1), shade: Math.floor(r() * 3), giant: false, solid: false })
    }
  }
  // collider trees: those near the water, nearest first, capped
  const scored = cand.map((t) => ({ t, d: waterDist(t.x, t.z, 40) })).filter((e) => e.d <= 40)
  scored.sort((a, b) => a.d - b.d)
  let solid = trees.length
  for (const e of scored) {
    if (solid >= MAX_SOLID) break
    e.t.solid = true
    solid++
  }
  trees.push(...cand)

  for (const t of trees) {
    if (!t.solid) continue
    colliders.push({ kind: 'cyl', x: t.x, z: t.z, r: t.tr, y0: t.y - 1, y1: t.y + t.h })
    colliders.push({ kind: 'capsule', ax: t.x, ay: t.y + t.h - 0.1 * t.cr, az: t.z, bx: t.x, by: t.y + t.h + 0.1 * t.cr, bz: t.z, r: 0.75 * t.cr })
  }

  // fallen trunk across the tributary, top ~1.5 m above the water
  const fallen: Collider = { kind: 'capsule', ax: -292, ay: 0.6, az: -402, bx: -228, by: 0.6, bz: -398, r: 0.9 }
  structures.push(fallen)
  colliders.push(...structures)
  return { trees, structures, colliders, fallen }
}

export const amazonScene = buildScene()
export const AMAZON_MAIN = MAIN
export const AMAZON_TRIB = TRIB
export const AMAZON_ISLANDS = ISLANDS

// ---------- gates (ordered along the route: main river, tributary with the fallen trunk, main river again) ----------
function amazonGates(): Gate[] {
  const out: Gate[] = []
  const yawOf = (tx: number, tz: number) => Math.atan2(-tx, -tz)
  const onMain = (s: number, kind: Gate['kind'], y: number, w: number, h: number) => {
    const p = pointAt(MAIN, s)
    out.push({ x: p.x, y, z: p.z, yaw: yawOf(p.tx, p.tz), w, h, kind })
  }
  onMain(340, 'boat', 1.5, 70, 5) // start
  onMain(420, 'fly', 14, 50, 12) // under the high branch of a giant tree
  const tp = pointAt(TRIB, 120)
  out.push({ x: tp.x, y: 9, z: tp.z, yaw: yawOf(tp.tx, tp.tz), w: 22, h: 10, kind: 'fly' }) // up the tributary
  out.push({ x: -260, y: -4.5, z: -405, yaw: 0, w: 16, h: 3, kind: 'dive' }) // under the fallen trunk
  const tq = pointAt(TRIB, 420)
  out.push({ x: tq.x, y: 9, z: tq.z, yaw: yawOf(tq.tx, tq.tz), w: 22, h: 10, kind: 'fly' }) // out of the tributary
  onMain(1050, 'fly', 8, 50, 8) // under the low branch
  onMain(1350, 'fly', 26, 70, 20) // between the emergent giants
  onMain(1600, 'boat', 1.5, 60, 5) // finish
  return out
}

export const amazon: MapDef = {
  id: 'amazon',
  name: 'Amazon River',
  spawn: { x: 0, z: 0, yaw: 0 },
  groundHeightAt: ground,
  bounds: BOUNDS,
  terrainStep: 5,
  colliders: amazonScene.colliders,
  env: {
    fogColor: '#9fae95',
    fogDensity: 0.0042,
    zenithColor: '#7fa6b0',
    deepColor: '#4a3b1f',
    shallowColor: '#7d6a3a',
    seaState: 0.02,
    sunElevationDeg: 68,
    sunAzimuthDeg: 130,
    underwaterFog: { shallow: '#6b5628', deep: '#2a2010', densityShallow: 0.058, densityDeep: 0.09 },
  },
  palette: { bed: '#6a5a3a', shore: '#a08b5c', land: '#2f5a2a', rock: '#5b5240' },
  openSea: false,
  gates: amazonGates(),
}
