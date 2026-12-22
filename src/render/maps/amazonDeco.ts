import { amazon, amazonScene } from '../../sim/maps/amazon'
import { drng } from './geo'

/** Render-only decoration for the Amazon (own generator): bushes, palms on the banks, lily pads in the shallows, vines on the high branches. */
const g = amazon.groundHeightAt
const B = amazon.bounds

export interface Spot {
  x: number
  y: number
  z: number
  s: number
  a: number
  t: number
}

function treeGrid() {
  const cell = 12
  const map = new Map<string, { x: number; z: number; r: number }[]>()
  const key = (ix: number, iz: number) => ix + ',' + iz
  for (const t of amazonScene.trees) {
    const k = key(Math.floor(t.x / cell), Math.floor(t.z / cell))
    const l = map.get(k) ?? []
    l.push({ x: t.x, z: t.z, r: t.tr })
    map.set(k, l)
  }
  return (x: number, z: number, pad: number) => {
    const ix = Math.floor(x / cell)
    const iz = Math.floor(z / cell)
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const t of map.get(key(ix + i, iz + j)) ?? []) if (Math.hypot(t.x - x, t.z - z) < t.r + pad) return true
      }
    }
    return false
  }
}

export function buildAmazonDeco() {
  const r = drng(777)
  const nearTree = treeGrid()
  const bushes: Spot[] = []
  const palms: Spot[] = []
  const pads: Spot[] = []
  for (let z = B.minZ + 4; z < B.maxZ - 4; z += 3) {
    for (let x = B.minX + 4; x < B.maxX - 4; x += 3) {
      const px = x + (r() - 0.5) * 3
      const pz = z + (r() - 0.5) * 3
      const y = g(px, pz)
      const q = r()
      const q2 = r()
      if (y > 0.9 && y < 7) {
        // the bank: dense low bushes at the water, thinner inland; palms on the higher ground
        const near = y < 3.4
        if (y > 2.2 && q < 0.03 && !nearTree(px, pz, 1.5)) palms.push({ x: px, y, z: pz, s: 1.1 + q2 * 0.9, a: r() * 6.28, t: r() })
        else if (q < (near ? 0.3 : 0.07) && !nearTree(px, pz, 1.2)) bushes.push({ x: px, y: y - 0.25, z: pz, s: 1.5 + q2 * 1.7, a: r() * 6.28, t: r() })
      } else if (y < -0.2 && y > -3 && q < 0.2) {
        // a patch of pads in the shallows
        const n = 5 + Math.floor(r() * 7)
        for (let k = 0; k < n; k++) {
          const ax = px + (r() - 0.5) * 7
          const az = pz + (r() - 0.5) * 7
          const gy = g(ax, az)
          if (gy < -0.3 && gy > -3) pads.push({ x: ax, y: 0.07, z: az, s: 1 + r() * 1.0, a: r() * 6.28, t: r() })
        }
      }
    }
  }
  // vines: short strands under the high branches (kept well above the flight gates)
  const vines: { x: number; y: number; z: number; h: number }[] = []
  for (const c of amazonScene.structures) {
    if (c.kind !== 'capsule' || c.ay < 22 || c.by < 22) continue
    const len = Math.hypot(c.bx - c.ax, c.bz - c.az)
    for (let d = len * 0.3; d < len; d += 2.6 + r() * 1.5) {
      const t = d / len
      vines.push({ x: c.ax + (c.bx - c.ax) * t + (r() - 0.5), y: c.ay + (c.by - c.ay) * t - c.r * 0.6, z: c.az + (c.bz - c.az) * t + (r() - 0.5), h: 0.8 + r() * 1.7 })
    }
  }
  const thin = <T,>(a: T[], n: number) => (a.length <= n ? a : a.filter(() => r() < n / a.length))
  return { bushes: thin(bushes, 1500), palms: thin(palms, 300), pads: thin(pads, 900), vines }
}
