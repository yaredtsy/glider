import { Collision, makeHit } from '../collide'
import { Vector3 } from 'three'
import { amazonRoute, AMAZON_SPAWN_S } from './amazon'
import { fjordRoute, FJORD_SPAWN_S } from './fjord'
import { Route } from './route'
import { veniceRoute, VENICE_SPAWN_S } from './venice'
import { MAPS } from './index'
import type { Gate, MapDef, MapId } from './types'

/** A shooting target: a sphere of radius r. 'air' hangs above the water, 'water' floats under it. */
export interface TargetDef {
  x: number
  y: number
  z: number
  r: number
  kind: 'air' | 'water'
}

export const TARGETS_PER_KIND = 6
/** vertical bob amplitude (m), per kind: the sim moves targets by y0 + amp * sin(...) */
export const BOB = { air: 0.4, water: 0.2 }
export const TARGET_R = { air: 1.6, water: 1.5 }
/** clearance rules (m), bob included: under-water targets to the bed and to the surface; air targets to the water; everything to colliders */
export const WATER_CLEAR = 1.5
export const AIR_CLEAR = 2
export const COLLIDER_CLEAR = 2.5
/** a target keeps this far (m) from every gate rectangle */
export const GATE_CLEAR = 3

/** air heights (m above the water), cycled; the low ones are in reach of the boat's deck */
const AIR_Y = [6, 14, 4, 22, 10, 28]
/** how deep (below the minimum depth) the under-water ones prefer to hang (m), cycled */
const WATER_EXTRA = [0, 1.2, 0.6, 2.2, 0.3, 1.6]
const LATERAL = [8, 12, 16, 10, 14, 18, 6]
const SHIFT = [0, 6, -6, 12, -12, 18, -18, 24, -24, 32, -32, 42, -42, 55, -55]

/** the open sea has no route: a gentle S going out from the spawn (heading -Z) */
const SEA_ROUTE = new Route([
  { x: 0, z: 0 },
  { x: 25, z: -250 },
  { x: -25, z: -500 },
  { x: 0, z: -800 },
])

const ROUTES: Record<MapId, { route: Route; spawnS: number }> = {
  sea: { route: SEA_ROUTE, spawnS: 0 },
  venice: { route: veniceRoute, spawnS: VENICE_SPAWN_S },
  amazon: { route: amazonRoute, spawnS: AMAZON_SPAWN_S },
  fjord: { route: fjordRoute, spawnS: FJORD_SPAWN_S },
}

/** true when (x, y, z) is inside the gate's box grown by `m` on every side and `depth` m each way along the pass direction */
export function nearGate(g: Gate, x: number, y: number, z: number, m: number, depth = 4): boolean {
  const s = Math.sin(g.yaw)
  const c = Math.cos(g.yaw)
  const d = -(x - g.x) * s - (z - g.z) * c
  const u = (x - g.x) * c - (z - g.z) * s
  return Math.abs(d) < depth + m && Math.abs(u) < g.w / 2 + m && Math.abs(y - g.y) < g.h / 2 + m
}

const _p = new Vector3()
const _hit = makeHit()
const cache = new Map<MapId, TargetDef[]>()

/**
 * The 12 targets of a map (6 above the water, 6 under it, alternating along the route, 8-18 m off the route line).
 * Deterministic; built once per map. Each is searched for along the route (a few metres either way, both sides) until it clears the
 * ground, every collider (>= COLLIDER_CLEAR m beyond them), the gate rectangles and the water surface / bed (bob included).
 */
export function targetsFor(id: MapId): TargetDef[] {
  const hit = cache.get(id)
  if (hit) return hit
  const map = MAPS[id]
  const out = buildTargets(map)
  cache.set(id, out)
  return out
}

function buildTargets(map: MapDef): TargetDef[] {
  const { route, spawnS } = ROUTES[map.id]
  const col = new Collision()
  col.setMap(map)
  let end = route.len - 30
  if (map.gates.length) {
    const lg = map.gates[map.gates.length - 1]
    end = route.project(lg.x, lg.z) - 15
  }
  const n = TARGETS_PER_KIND * 2
  const step = (end - (spawnS + 70)) / (n - 1)
  const out: TargetDef[] = []
  let ai = 0
  let wi = 0
  for (let i = 0; i < n; i++) {
    const kind = i % 2 === 0 ? 'air' : 'water'
    const k = kind === 'air' ? ai++ : wi++
    const s0 = spawnS + 70 + i * step
    let placed: TargetDef | null = null
    for (let a = 0; a < SHIFT.length && !placed; a++) {
      const p = route.at(s0 + SHIFT[a])
      for (let b = 0; b < LATERAL.length * 2 && !placed; b++) {
        const side = ((b & 1) === 0 ? 1 : -1) * (i % 4 < 2 ? 1 : -1)
        const lat = LATERAL[(b >> 1) % LATERAL.length] * side
        const x = p.x - p.tz * lat
        const z = p.z + p.tx * lat
        for (let c = 0; c < 6 && !placed; c++) {
          const t = tryTarget(map, col, kind, x, z, k + c)
          if (t && !out.some((o) => Math.hypot(o.x - t.x, o.z - t.z) < 14)) placed = t
        }
      }
    }
    if (!placed) throw new Error(`no room for target ${i} on ${map.id}`)
    out.push(placed)
  }
  return out
}

function tryTarget(map: MapDef, col: Collision, kind: 'air' | 'water', x: number, z: number, k: number): TargetDef | null {
  const r = TARGET_R[kind]
  const bob = BOB[kind]
  const g = map.groundHeightAt(x, z)
  let y: number
  if (kind === 'air') {
    const h = AIR_Y[k % AIR_Y.length]
    y = Math.max(h, g + r + bob + AIR_CLEAR)
    if (y - h > 6) return null
  } else {
    // the shallowest allowed centre, then deeper by the preferred extra as long as the bed allows
    const top = -(r + bob + WATER_CLEAR)
    const bedMax = g + r + bob + WATER_CLEAR
    if (bedMax > top) return null
    y = Math.max(top - WATER_EXTRA[k % WATER_EXTRA.length], bedMax)
  }
  if (map.groundHeightAt(x, z) > (kind === 'air' ? y - r : -1)) return null
  const m = COLLIDER_CLEAR
  for (let dy = -bob; dy <= bob; dy += bob) {
    if (col.sphere(_p.set(x, y + dy, z), r + m, _hit)) return null
  }
  for (const gt of map.gates) if (nearGate(gt, x, y, z, r + GATE_CLEAR)) return null
  return { x, y, z, r, kind }
}
