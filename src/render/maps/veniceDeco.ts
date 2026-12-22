import { GRAND_W, inBridgeZone, SIDE_A_W, SIDE_B_W, veniceBridges, veniceBuildings, veniceGrandPath, veniceSideA, veniceSideB, venice } from '../../sim/maps/venice'
import { drng } from './geo'

/** Render-only decoration data for Venice (own generator, so the city layout is untouched). */
interface P2 {
  x: number
  z: number
}
export interface QuayPt {
  x: number
  z: number
  /** outward direction (away from the water) */
  nx: number
  nz: number
}
const g = venice.groundHeightAt

/** the polyline resampled every `step` m: point + unit tangent */
function resample(path: P2[], step: number) {
  const out: { x: number; z: number; tx: number; tz: number }[] = []
  let carry = 0
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]
    const b = path[i + 1]
    const l = Math.hypot(b.x - a.x, b.z - a.z)
    const tx = (b.x - a.x) / l
    const tz = (b.z - a.z) / l
    for (let s = carry; s < l; s += step) out.push({ x: a.x + tx * s, z: a.z + tz * s, tx, tz })
    carry = ((carry - l) % step + step) % step
  }
  return out
}

const CANALS = [
  { path: veniceGrandPath, w: GRAND_W },
  { path: veniceSideA, w: SIDE_A_W },
  { path: veniceSideB, w: SIDE_B_W },
]

/** stone quay: for each canal side, the points where the bank crosses 0.5 m (null where a bridge or the lagoon is) */
export function quayLines(): QuayPt[][] {
  const lines: QuayPt[][] = []
  for (const c of CANALS) {
    const pts = resample(c.path, 4)
    for (const side of [-1, 1]) {
      let cur: QuayPt[] = []
      for (const p of pts) {
        const nx = -p.tz * side
        const nz = p.tx * side
        let e = -1
        for (let t = c.w / 2 - 1; t < c.w / 2 + 7; t += 0.1) {
          if (g(p.x + nx * t, p.z + nz * t) >= 0.5) {
            e = t
            break
          }
        }
        const x = p.x + nx * e
        const z = p.z + nz * e
        if (e < 0 || inBridgeZone(x, z, 3) || p.z > 90) {
          if (cur.length > 1) lines.push(cur)
          cur = []
          continue
        }
        cur.push({ x, z, nx, nz })
      }
      if (cur.length > 1) lines.push(cur)
    }
  }
  return lines
}

export interface Deco {
  chimneys: { x: number; y: number; z: number; yaw: number; h: number }[]
  lamps: { x: number; z: number; y: number }[]
  trees: { x: number; y: number; z: number; s: number; tone: number }[]
}

export function buildDeco(): Deco {
  const r = drng(4242)
  const chimneys: Deco['chimneys'] = []
  for (const b of veniceBuildings) {
    if (r() < 0.45) continue
    const n = r() < 0.3 ? 2 : 1
    for (let k = 0; k < n; k++) {
      const lx = (r() - 0.5) * b.hx * 1.0
      const lz = (r() < 0.5 ? -1 : 1) * b.hz * 0.2
      const c = Math.cos(b.yaw)
      const s = Math.sin(b.yaw)
      // the base sinks 0.3 m into the roof slope, the top stands 1.3-1.9 m above it
      const y0 = b.wallTop + b.peak * (1 - Math.abs(lz) / b.hz) - 0.3
      const h = 1.6 + r() * 0.6
      chimneys.push({ x: b.cx + lx * c + lz * s, z: b.cz - lx * s + lz * c, y: y0, yaw: b.yaw, h })
    }
  }
  // lamps along the quay of the grand canal, every ~18 m
  const lamps: Deco['lamps'] = []
  for (const line of quayLines()) {
    let acc = r() * 10
    for (const q of line) {
      acc += 4
      if (acc < 18) continue
      acc = 0
      const x = q.x + q.nx * 0.7
      const z = q.z + q.nz * 0.7
      const y = g(x, z)
      if (y < 1 || y > 2) continue
      if (veniceBuildings.some((b) => Math.hypot(b.cx - x, b.cz - z) < Math.hypot(b.hx, b.hz) + 0.3 && inside(b, x, z))) continue
      lamps.push({ x, z, y })
    }
  }
  // trees: the west edge of the piazza and a double row along its north side
  const trees: Deco['trees'] = []
  const tryTree = (x: number, z: number) => {
    const y = g(x, z)
    if (y < 1.2 || y > 2) return
    if (Math.hypot(x + 70, z + 75) < 14) return
    if (veniceBridges.some((b) => Math.hypot(b.x - x, b.z - z) < 20)) return
    trees.push({ x, y, z, s: 0.85 + r() * 0.5, tone: r() })
  }
  for (let z = -195; z < 10; z += 16) tryTree(-143 + (r() - 0.5) * 2, z + (r() - 0.5) * 3)
  for (let x = -135; x < -30; x += 16) tryTree(x + (r() - 0.5) * 2, 12 + (r() - 0.5) * 2)
  for (let z = -30; z > -190; z -= 32) tryTree(-30 + (r() - 0.5) * 2, z)
  return { chimneys, lamps, trees }
}

function inside(b: { cx: number; cz: number; hx: number; hz: number; yaw: number }, x: number, z: number): boolean {
  const dx = x - b.cx
  const dz = z - b.cz
  const c = Math.cos(b.yaw)
  const s = Math.sin(b.yaw)
  const lx = dx * c - dz * s
  const lz = dx * s + dz * c
  return Math.abs(lx) < b.hx + 0.3 && Math.abs(lz) < b.hz + 0.3
}
