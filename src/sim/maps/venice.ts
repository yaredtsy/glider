import { channelTerrain } from './channel'
import { Route } from './route'
import type { Collider, Gate, MapDef } from './types'

/**
 * Canal City (Venice). Lagoon spawn, piazza + campanile at the canal mouth, a winding 40 m grand canal with two side
 * canals, rows of 3-6 storey buildings on both banks, a low stone bridge (underside 4 m), a high covered bridge
 * (underside 12 m), mooring poles and moored boats. Everything solid is a `VenicePart` (collider + colour); the scenery
 * renders exactly those parts, so what you see is what you hit.
 */
/** how the scenery draws a part: walls get facade windows, roofs a hip roof of height `peak` (the roof collider is a box of ~55 % of it) */
export type VeniceRole = 'wall' | 'roof' | 'boat' | 'pole' | 'spire' | 'plain'
export interface VenicePart {
  c: Collider
  color: string
  role?: VeniceRole
  peak?: number
}
export interface VeniceBuilding {
  cx: number
  cz: number
  hx: number
  hz: number
  yaw: number
  /** top of the walls (m) */
  wallTop: number
  peak: number
}
export interface VeniceBridge {
  name: 'low' | 'high'
  x: number
  z: number
  /** unit direction of the canal at the bridge */
  tx: number
  tz: number
  /** height of the deck underside above the water (m) */
  clearance: number
  /** half width of the open water (m) */
  halfOpen: number
}
interface P2 {
  x: number
  z: number
}

// ---------- deterministic random ----------
let seed = 20261221
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length) % a.length]

// ---------- centrelines ----------
function catmull(ctrl: P2[], step = 12): P2[] {
  const out: P2[] = []
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = ctrl[Math.max(0, i - 1)]
    const p1 = ctrl[i]
    const p2 = ctrl[i + 1]
    const p3 = ctrl[Math.min(ctrl.length - 1, i + 2)]
    const n = Math.max(2, Math.ceil(Math.hypot(p2.x - p1.x, p2.z - p1.z) / step))
    for (let k = 0; k < n; k++) {
      const t = k / n
      const t2 = t * t
      const t3 = t2 * t
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3)
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) })
    }
  }
  out.push(ctrl[ctrl.length - 1])
  return out
}

export const GRAND_W = 40
export const SIDE_A_W = 16
export const SIDE_B_W = 18
const BED_GRAND = -14
const BED_SIDE = -10
const BED_LAGOON = -9
const BANK_Y = 1.5
const SLOPE = 3

export const veniceGrandPath = catmull([
  { x: 0, z: 100 },
  { x: 0, z: -40 },
  { x: 0, z: -150 },
  { x: 25, z: -260 },
  { x: 70, z: -350 },
  { x: 85, z: -450 },
  { x: 50, z: -550 },
  { x: -20, z: -640 },
  { x: -55, z: -740 },
  { x: -30, z: -840 },
  { x: 25, z: -910 },
])
export const veniceSideA = catmull([
  { x: 75, z: -350 },
  { x: 150, z: -345 },
  { x: 230, z: -370 },
  { x: 290, z: -430 },
  { x: 340, z: -520 },
])
export const veniceSideB = catmull([
  { x: -38, z: -690 },
  { x: -110, z: -690 },
  { x: -180, z: -650 },
  { x: -250, z: -590 },
  { x: -300, z: -510 },
])
const lagoonPath = [
  { x: 0, z: 420 },
  { x: 0, z: 100 },
]

const gGrand = channelTerrain({ path: veniceGrandPath, width: GRAND_W, bedY: BED_GRAND, bankY: BANK_Y, slope: SLOPE })
const gA = channelTerrain({ path: veniceSideA, width: SIDE_A_W, bedY: BED_SIDE, bankY: BANK_Y, slope: SLOPE })
const gB = channelTerrain({ path: veniceSideB, width: SIDE_B_W, bedY: BED_SIDE, bankY: BANK_Y, slope: SLOPE })
const gLagoon = channelTerrain({ path: lagoonPath, width: 300, bedY: BED_LAGOON, bankY: BANK_Y, slope: 6 })

/** hills at the far edges hide the ocean plane behind the land */
function ground(x: number, z: number): number {
  let h = gGrand(x, z)
  const a = gA(x, z)
  if (a < h) h = a
  const b = gB(x, z)
  if (b < h) h = b
  const l = gLagoon(x, z)
  if (l < h) h = l
  const ax = Math.abs(x) - 440
  if (ax > 0) h += ax * 0.5
  if (z < -940) h += (-940 - z) * 0.5
  return h
}

// ---------- helpers ----------
interface Line {
  pts: P2[]
  cum: number[]
  len: number
}
function mkLine(pts: P2[]): Line {
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z))
  return { pts, cum, len: cum[cum.length - 1] }
}
function at(l: Line, s: number) {
  s = Math.max(0, Math.min(l.len, s))
  let i = 1
  while (i < l.pts.length - 1 && l.cum[i] < s) i++
  const a = l.pts[i - 1]
  const b = l.pts[i]
  const seg = l.cum[i] - l.cum[i - 1] || 1
  const t = (s - l.cum[i - 1]) / seg
  const dx = b.x - a.x
  const dz = b.z - a.z
  const d = Math.hypot(dx, dz) || 1
  return { x: a.x + dx * t, z: a.z + dz * t, tx: dx / d, tz: dz / d }
}
/** box yaw (three rotation.y) whose local +X is along (tx, tz) */
const yawOf = (tx: number, tz: number) => Math.atan2(-tz, tx)

const WALLS = ['#d9a441', '#c8643c', '#e0a3a0', '#efe0b8', '#d8b88a', '#cf8a52']
const ROOFS = ['#a8452f', '#b5532f', '#8f3b2b']
const STONE = '#cfc6b4'
const WOOD = '#8a5a3a'

const parts: VenicePart[] = []
const placed: { cx: number; cz: number; r: number }[] = []

function addBox(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, yaw: number, color: string, role: VeniceRole = 'plain', peak?: number) {
  parts.push({ c: { kind: 'box', cx, cy, cz, hx, hy, hz, yaw }, color, role, peak })
}
export const veniceBuildings: VeniceBuilding[] = []

// bridges (declared first so buildings keep clear of them)
const grandLine = mkLine(veniceGrandPath)
export const veniceBridges: VeniceBridge[] = []
function bridgeAt(s: number, name: 'low' | 'high', clearance: number) {
  const p = at(grandLine, s)
  veniceBridges.push({ name, x: p.x, z: p.z, tx: p.tx, tz: p.tz, clearance, halfOpen: GRAND_W / 2 })
}
bridgeAt(300, 'low', 4)
bridgeAt(760, 'high', 12)

export function inBridgeZone(x: number, z: number, pad: number): boolean {
  for (const b of veniceBridges) {
    const dx = x - b.x
    const dz = z - b.z
    const along = dx * b.tx + dz * b.tz
    const perp = -dx * b.tz + dz * b.tx
    if (Math.abs(along) < 7 + pad && Math.abs(perp) < GRAND_W / 2 + 14 + pad) return true
  }
  return false
}

export const piazza = (x: number, z: number) => x > -150 && x < -22 && z < 20 && z > -210
const TOWER = { x: -70, z: -75 }

function footprintOk(cx: number, cz: number, hx: number, hz: number, yaw: number, pad = 0.6): boolean {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const lx = i * (hx + pad)
      const lz = j * (hz + pad)
      const x = cx + lx * c + lz * s
      const z = cz - lx * s + lz * c
      const g = ground(x, z)
      if (g < 0.9 || g > 2.2) return false
      if (inBridgeZone(x, z, 1)) return false
      if (piazza(x, z)) return false
    }
  }
  return true
}
function free(cx: number, cz: number, r: number): boolean {
  for (const b of placed) if (Math.hypot(b.cx - cx, b.cz - cz) < b.r + r) return false
  return true
}
function addBuilding(cx: number, cz: number, hx: number, hz: number, yaw: number, floors: number) {
  const top = floors * 3.4
  const wallTop = top - 0.9
  addBox(cx, (0.3 + wallTop) / 2, cz, hx, (wallTop - 0.3) / 2, hz, yaw, pick(WALLS), 'wall')
  // hip roof: the collider is a box of ~55 % of the visible peak (the eaves are lower than the box)
  const peak = Math.min(4.2, Math.max(2.4, hz * 0.45))
  const rh = 0.275 * peak
  addBox(cx, wallTop + rh, cz, hx, rh, hz, yaw, pick(ROOFS), 'roof', peak)
  veniceBuildings.push({ cx, cz, hx, hz, yaw, wallTop, peak })
  placed.push({ cx, cz, r: 0.5 * (hx + hz) })
}

// rows of buildings along a canal, both banks (front row on the quay, a taller second row behind it)
function rows(line: Line, width: number, from: number, to: number) {
  const half = width / 2
  for (const side of [-1, 1]) {
    for (const [row, depthHalf] of [
      [0, 6],
      [1, 7.5],
    ] as const) {
      let s = from
      while (s < to) {
        const len = 13 + rnd() * 11
        const hx = len / 2
        const hz = depthHalf - 0.5 + rnd()
        const p = at(line, s + hx)
        const off = half + 2.8 + (row === 0 ? hz : 12.5 + 1.5 + hz)
        const cx = p.x - p.tz * side * off
        const cz = p.z + p.tx * side * off
        const yaw = yawOf(p.tx, p.tz)
        if (footprintOk(cx, cz, hx, hz, yaw) && free(cx, cz, 0.5 * (hx + hz) * 0.8)) {
          addBuilding(cx, cz, hx, hz, yaw, row === 0 ? 3 + Math.floor(rnd() * 3) : 4 + Math.floor(rnd() * 3))
        }
        s += len + 0.4
      }
    }
  }
}
const sideALine = mkLine(veniceSideA)
const sideBLine = mkLine(veniceSideB)
rows(grandLine, GRAND_W, 0, grandLine.len)
rows(sideALine, SIDE_A_W, 20, sideALine.len)
rows(sideBLine, SIDE_B_W, 20, sideBLine.len)

// the rest of the city: a loose grid of blocks over the land
for (let gz = -980; gz < 280; gz += 40) {
  for (let gx = -430; gx < 430; gx += 40) {
    const cx = gx + (rnd() - 0.5) * 8
    const cz = gz + (rnd() - 0.5) * 8
    const hx = 9 + rnd() * 5
    const hz = 9 + rnd() * 5
    const yaw = (rnd() - 0.5) * 0.3
    if (!footprintOk(cx, cz, hx, hz, yaw, 1.5) || !free(cx, cz, 0.5 * (hx + hz))) continue
    addBuilding(cx, cz, hx, hz, yaw, 3 + Math.floor(rnd() * 4))
  }
}

// piazza: the campanile (stepped tower) and walls around the open square
{
  const { x, z } = TOWER
  addBox(x, 36, z, 3.6, 36, 3.6, 0, '#b8573a') // shaft 0..72
  addBox(x, 77, z, 4.6, 5, 4.6, 0, '#e8dcc0', 'wall') // belfry 72..82
  // pointed spire: 7 steps that hug a pyramid (half width 3.4 at 82 down to 0.4 at 98)
  for (let k = 0; k < 7; k++) {
    const y0 = 82 + 2.2 * k
    addBox(x, y0 + 1.1, z, Math.max(0.5, 3.4 * (1 - (y0 - 82) / 16)), 1.1, Math.max(0.5, 3.4 * (1 - (y0 - 82) / 16)), 0, '#8fb9a0', 'spire')
  }
  addBox(-92, 7, -218, 30, 7, 6, 0, '#efe0b8', 'wall') // basilica block at the back of the piazza
  addBox(-92, 15, -218, 30, 1, 6, 0, '#a8452f')
  addBox(-156, 6, -120, 6, 6, 40, 0, '#e0a3a0', 'wall') // west side of the piazza
  addBox(-156, 13, -120, 6, 1, 40, 0, '#b5532f')
}

// bridges
function buildBridge(b: VeniceBridge) {
  const yaw = yawOf(b.tx, b.tz)
  const nx = -b.tz
  const nz = b.tx
  /** point `a` m along the canal and `p` m across it */
  const at2 = (a: number, p: number) => ({ x: b.x + b.tx * a + nx * p, z: b.z + b.tz * a + nz * p })
  const open = b.halfOpen + 2.2
  const low = b.name === 'low'
  const deckHy = 0.6
  const deckCy = b.clearance + deckHy
  const hz = open + 9 // half length across the canal
  const depth = low ? 6 : 5
  addBox(b.x, deckCy, b.z, depth, deckHy, hz, yaw, low ? STONE : WOOD)
  for (const sd of [-1, 1]) {
    const p = at2(0, sd * (open + 4.5))
    addBox(p.x, (0.3 + b.clearance) / 2, p.z, depth, (b.clearance - 0.3) / 2, 4.5, yaw, '#b9ad98')
  }
  if (low) {
    for (const sd of [-1, 1]) {
      const p = at2(sd * (depth - 0.4), 0)
      addBox(p.x, deckCy + deckHy + 0.5, p.z, 0.4, 0.5, hz, yaw, STONE) // parapets
      const q = at2(0, sd * 10.5)
      parts.push({ c: { kind: 'cyl', x: q.x, z: q.z, r: 1.4, y0: BED_GRAND, y1: b.clearance }, color: '#b9ad98' }) // piers
    }
  } else {
    // covered bridge: cabin and roof on the deck, nothing in the water
    addBox(b.x, deckCy + deckHy + 1.9, b.z, depth - 0.6, 1.9, hz - 3, yaw, '#a0673f')
    addBox(b.x, deckCy + deckHy + 4.2, b.z, depth, 0.4, hz - 2.6, yaw, '#8f3b2b')
  }
}
veniceBridges.forEach(buildBridge)

// mooring poles + moored boats along the canal
let poleN = 0
function moorings(line: Line, width: number, from: number, to: number) {
  const half = width / 2
  for (const side of [-1, 1]) {
    let s = from
    while (s < to) {
      const groupLen = 30 + rnd() * 40
      const withBoat = rnd() < 0.5
      for (let t = 0; t < groupLen && s + t < to; t += 7) {
        const p = at(line, s + t)
        if (inBridgeZone(p.x, p.z, 6)) continue
        const off = (half - 2.2) * side
        parts.push({ c: { kind: 'cyl', x: p.x - p.tz * off, z: p.z + p.tx * off, r: 0.28, y0: BED_SIDE - 2, y1: 3 }, color: poleN++ % 3 === 2 ? '#2a4f8f' : '#b8372c', role: 'pole' })
        if (withBoat && t === 14) {
          const o2 = (half - 4.2) * side
          const b = at(line, s + t + 3.5)
          if (!inBridgeZone(b.x, b.z, 8))
            addBox(b.x - b.tz * o2, -0.15, b.z + b.tx * o2, 3.2, 0.5, 1.0, yawOf(b.tx, b.tz), pick(['#2f4a6b', '#b23a32', '#e8e1d0', '#2f6b4a']), 'boat')
        }
      }
      s += groupLen + 25 + rnd() * 40
    }
  }
}
moorings(grandLine, GRAND_W, 140, grandLine.len - 20)
moorings(sideALine, SIDE_A_W, 20, sideALine.len - 20)
moorings(sideBLine, SIDE_B_W, 20, sideBLine.len - 20)

export const veniceParts: VenicePart[] = parts
export const veniceTower = { ...TOWER, height: 95 }

// ---------- gates (ordered along the route) ----------
/** the grand canal from the lagoon; the spawn (0, 0) is 100 m along it */
export const veniceRoute = new Route(veniceGrandPath)
export const VENICE_SPAWN_S = 100
/**
 * Boat start, the low bridge (boat under it), two fly gates (climb first: the canal gate is where the measured launch + climb fits;
 * the bell tower is 70 m off the canal inside the first 100 m, too close to the spawn for a fly gate, so it is scenery), a dive
 * gate below the high bridge, boat finish. Spacing rules: maps/spacing.ts.
 */
function veniceGates(): Gate[] {
  const r = veniceRoute
  const sOf = (b: VeniceBridge) => r.project(b.x, b.z)
  const sLow = sOf(veniceBridges[0])
  const sHigh = sOf(veniceBridges[1])
  const d = (m: number) => VENICE_SPAWN_S + m
  return [
    r.gate(d(70), 'boat', 1.5, 20, 5), // lagoon start
    r.gate(sLow, 'boat', 1.5, 16, 4.5), // under the low bridge
    r.gate(d(340), 'fly', 12, 30, 14), // along the canal
    r.gate(sHigh, 'fly', 7, 30, 8), // under the high covered bridge
    r.gate(sHigh + 150, 'dive', -5, 24, 8), // under water in the canal
    r.gate(sHigh + 270, 'boat', 1.5, 24, 5), // finish
  ]
}

export const venice: MapDef = {
  id: 'venice',
  name: 'Canal City (Italy)',
  spawn: { x: 0, z: 0, yaw: 0 },
  groundHeightAt: ground,
  bounds: { minX: -500, maxX: 500, minZ: -1000, maxZ: 320 },
  terrainStep: 5,
  colliders: parts.map((p) => p.c),
  env: {
    fogColor: '#efd9a8',
    zenithColor: '#7fa6d6',
    deepColor: '#1f6a66',
    shallowColor: '#3f9a8a',
    seaState: 0.03,
    fogDensity: 0.003,
    sunElevationDeg: 38,
    underwaterFog: { shallow: '#3a8a78', deep: '#12403c' },
  },
  palette: { bed: '#6f6c52', shore: '#a89f8c', land: '#c2b59b', rock: '#9a8a74' },
  openSea: false,
  gates: veniceGates(),
  route: veniceGrandPath,
}
