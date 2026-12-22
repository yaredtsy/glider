import { channelTerrain } from './channel'
import { Route } from './route'
import type { Collider, Gate, MapDef } from './types'

/**
 * Norwegian Fjord: a deep winding channel (~1.2 km) between near-vertical cliffs, an open sea mouth at +Z, a village
 * with a dock at the spawn, a high suspension bridge, a free-standing rock arch and a waterfall. Everything the
 * scenery draws is exported from here so the meshes and the colliders share one source of data.
 */
const BED = -72
const path = [
  { x: 0, z: 700 },
  { x: 0, z: 100 },
  { x: 10, z: -150 },
  { x: -20, z: -350 },
  { x: -30, z: -560 },
  { x: 20, z: -760 },
  { x: 110, z: -950 },
  { x: 130, z: -1130 },
  { x: 70, z: -1290 },
]
const width = [190, 175, 160, 150, 150, 170, 190, 180, 150]
const channel = channelTerrain({ path, width, bedY: BED, bankY: 4, slope: 6, bankRise: 3, riseRange: 90, noise: 4 })

/** centreline x at z (piecewise linear along the path) */
export function fjordCentreX(z: number): number {
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]
    const b = path[i + 1]
    if (z <= a.z && z >= b.z) return a.x + ((b.x - a.x) * (a.z - z)) / (a.z - b.z)
  }
  return z > path[0].z ? path[0].x : path[path.length - 1].x
}

const sm = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** village terrace on the west shore near the spawn */
export const VILLAGE = { x0: -140, x1: -96, z0: -70, z1: 50, y: 1.6, feather: 14 }

function ground(x: number, z: number): number {
  let h = channel(x, z)
  // mountain tops: ridges on the high plateau
  // (eased in over 150-200 m: a hard switch at 150 m cut a step into the cliff face)
  if (h > 150) h += sm(150, 200, h) * (28 * Math.sin(x * 0.011 + 1.7) * Math.sin(z * 0.013) + 16 * Math.sin(x * 0.031 - z * 0.027))
  // village terrace (flat shelf cut into the bank)
  const V = VILLAGE
  const dx = Math.max(V.x0 - x, 0, x - V.x1)
  const dz = Math.max(V.z0 - z, 0, z - V.z1)
  const m = 1 - sm(0, V.feather, Math.hypot(dx, dz))
  if (m > 0 && h > -3) h += (V.y - h) * m
  // the mouth: land sinks into the open sea
  const t = sm(220, 560, z)
  if (t > 0) h = h * (1 - t) + -45 * t
  return h
}

// ---- suspension bridge (deck along X at z = BRIDGE.z, spanning the fjord)
const bz = -450
export const BRIDGE = {
  z: bz,
  cx: fjordCentreX(bz),
  deckY: 52,
  deckHy: 1.5,
  deckHz: 5,
  deckHx: 135,
  towerDx: 58,
  towerR: 4,
  towerTop: 110,
  cableZ: 4.6,
  /** lowest cable y at mid span */
  cableSag: 64,
  cableR: 0.7,
}
export const ARCH = (() => {
  const z = -830
  const cx = fjordCentreX(z) + 45
  return { cx, z, legDx: 22, legHx: 7, hz: 9, opening: 30, lintelY: 42, lintelHy: 7, bottom: -80 }
})()
export const WATERFALL = { z: -250, side: 1 as 1 | -1, width: 22, top: 215 }

/** cable curve y at fraction u across the main span (0 = tower A top, 1 = tower B top) */
export const cableY = (u: number) => BRIDGE.towerTop - 2 + (BRIDGE.cableSag - (BRIDGE.towerTop - 2)) * (1 - (2 * u - 1) ** 2)
export const CABLE_SEGMENTS = 8

function bridgeColliders(): Collider[] {
  const B = BRIDGE
  const out: Collider[] = [{ kind: 'box', cx: B.cx, cy: B.deckY, cz: B.z, hx: B.deckHx, hy: B.deckHy, hz: B.deckHz, yaw: 0 }]
  for (const s of [-1, 1]) out.push({ kind: 'cyl', x: B.cx + s * B.towerDx, z: B.z, r: B.towerR, y0: BED, y1: B.towerTop })
  for (const s of [-1, 1]) {
    const z = B.z + s * B.cableZ
    const xa = B.cx - B.towerDx
    const xb = B.cx + B.towerDx
    const N = CABLE_SEGMENTS
    for (let i = 0; i < N; i++) {
      const u0 = i / N
      const u1 = (i + 1) / N
      out.push({ kind: 'capsule', ax: xa + (xb - xa) * u0, ay: cableY(u0), az: z, bx: xa + (xb - xa) * u1, by: cableY(u1), bz: z, r: B.cableR })
    }
    // back stays down to the deck ends
    out.push({ kind: 'capsule', ax: xa, ay: cableY(0), az: z, bx: B.cx - B.deckHx + 4, by: B.deckY + 2, bz: z, r: B.cableR })
    out.push({ kind: 'capsule', ax: xb, ay: cableY(1), az: z, bx: B.cx + B.deckHx - 4, by: B.deckY + 2, bz: z, r: B.cableR })
  }
  return out
}

function archColliders(): Collider[] {
  const A = ARCH
  const top = A.lintelY + A.lintelHy * 2
  const legCy = (A.bottom + A.lintelY) / 2
  const legHy = (A.lintelY - A.bottom) / 2
  const out: Collider[] = []
  for (const s of [-1, 1]) {
    out.push({ kind: 'box', cx: A.cx + s * A.legDx, cy: legCy, cz: A.z, hx: A.legHx, hy: legHy, hz: A.hz, yaw: 0 })
    // a lower, wider foot
    out.push({ kind: 'box', cx: A.cx + s * (A.legDx + 3), cy: -20, cz: A.z, hx: A.legHx + 4, hy: 40, hz: A.hz + 3, yaw: 0 })
  }
  out.push({ kind: 'box', cx: A.cx, cy: (A.lintelY + top) / 2, cz: A.z, hx: A.legDx + A.legHx, hy: A.lintelHy, hz: A.hz - 1, yaw: 0 })
  return out
}

export interface House {
  x: number
  z: number
  hx: number
  hy: number
  hz: number
  yaw: number
  color: number
}
export const HOUSES: House[] = [
  { x: -112, z: 30, hx: 6, hy: 4.5, hz: 7, yaw: 0, color: 0 },
  { x: -128, z: 10, hx: 5.5, hy: 5, hz: 6.5, yaw: 0.1, color: 1 },
  { x: -112, z: -8, hx: 6.5, hy: 4, hz: 6, yaw: -0.05, color: 2 },
  { x: -130, z: -30, hx: 6, hy: 5.5, hz: 7, yaw: 0.15, color: 0 },
  { x: -111, z: -46, hx: 5.5, hy: 4.5, hz: 6, yaw: 0, color: 1 },
  { x: -125, z: 40, hx: 4.5, hy: 3.5, hz: 5.5, yaw: -0.1, color: 2 },
]
export const DOCK = { x: -88, z: 12, hx: 18, hz: 3, y: 0.9 }

function villageColliders(): Collider[] {
  const out: Collider[] = HOUSES.map((h) => ({
    kind: 'box' as const,
    cx: h.x,
    cy: VILLAGE.y - 0.6 + h.hy,
    cz: h.z,
    hx: h.hx,
    hy: h.hy,
    hz: h.hz,
    yaw: h.yaw,
  }))
  out.push({ kind: 'box', cx: DOCK.x, cy: DOCK.y - 0.5, cz: DOCK.z, hx: DOCK.hx, hy: 0.5, hz: DOCK.hz, yaw: 0 })
  return out
}

export const BRIDGE_COLLIDERS = bridgeColliders()
export const ARCH_COLLIDERS = archColliders()
export const VILLAGE_COLLIDERS = villageColliders()

// ---------- gates (down the fjord, -Z; spacing rules in maps/spacing.ts) ----------
/** the boat route: the channel, bending through the rock arch (which stands 45 m off the centreline) */
export const FJORD_ROUTE = [
  { x: 0, z: 700 },
  { x: 0, z: 100 },
  { x: 10, z: -150 },
  { x: -20, z: -350 },
  { x: -30, z: -560 },
  { x: 10, z: -700 },
  { x: 80, z: -790 },
  { x: ARCH.cx, z: ARCH.z },
  { x: ARCH.cx + 6, z: -880 },
  { x: 115, z: -950 },
  { x: 130, z: -1130 },
  { x: 70, z: -1290 },
]
export const fjordRoute = new Route(FJORD_ROUTE)
export const FJORD_SPAWN_S = 700
function fjordGates(): Gate[] {
  const r = fjordRoute
  const d = (m: number) => FJORD_SPAWN_S + m
  const sBridge = r.project(BRIDGE.cx, BRIDGE.z)
  const sArch = r.project(ARCH.cx, ARCH.z)
  return [
    r.gate(d(70), 'boat', 1.5, 40, 5), // village start
    r.gate(r.project(fjordCentreX(WATERFALL.z), WATERFALL.z), 'boat', 1.5, 50, 5), // past the waterfall
    r.gate(sBridge, 'fly', 18, 80, 20), // under the suspension bridge deck
    r.gate(sArch, 'fly', 20, 22, 24), // through the rock arch
    r.gate(sArch + 200, 'dive', -20, 40, 12), // deep water
    r.gate(sArch + 340, 'boat', 1.5, 60, 5), // finish
  ]
}

export const fjord: MapDef = {
  id: 'fjord',
  name: 'Fjord (Norway)',
  spawn: { x: 0, z: 0, yaw: 0 },
  groundHeightAt: ground,
  bounds: { minX: -1000, maxX: 1000, minZ: -1700, maxZ: 450 },
  terrainStep: 8,
  colliders: [...BRIDGE_COLLIDERS, ...ARCH_COLLIDERS, ...VILLAGE_COLLIDERS],
  env: {
    seaState: 0.06,
    fogColor: '#a9bccb',
    fogDensity: 0.0022,
    zenithColor: '#5d82ad',
    deepColor: '#082a40',
    shallowColor: '#1f6370',
    sunElevationDeg: 20,
    sunAzimuthDeg: 235,
    underwaterFog: { shallow: '#1d6f86', deep: '#031c33', densityShallow: 0.018, densityDeep: 0.026 },
  },
  palette: { bed: '#3d4a52', shore: '#6f6e66', land: '#e4eaef', rock: '#6b7176' },
  openSea: false,
  gates: fjordGates(),
  route: FJORD_ROUTE,
}
