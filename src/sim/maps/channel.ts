/**
 * Shared terrain helper for channel maps (canal, river, fjord): the ground is a bed along a centreline polyline that
 * rises to a bank on both sides. A coarse uniform grid of segment lists keeps the lookup O(few segments).
 *
 *   e      = distance to the centreline minus the local half width      (< 0 inside the channel)
 *   ground = bedY + (bankY - bedY) * smoothstep(0, slope, e)  [+ bankRise * min(e - slope, riseRange) beyond the bank] [+ noise on land]
 *
 * Because of the smoothstep the waterline (ground = 0) sits roughly 0.5-0.7 slope outside the nominal width.
 */
export interface ChannelOpts {
  /** centreline polyline (>= 2 points) */
  path: { x: number; z: number }[]
  /** full channel width (m): one number, or one per path vertex (linearly interpolated) */
  width: number | number[]
  /** ground height in the channel (m, negative) */
  bedY: number
  /** ground height at the top of the bank (m) */
  bankY: number
  /** horizontal run (m) from the channel edge to the bank top */
  slope: number
  /** extra ground height per metre beyond the bank top (hills / cliffs), up to `riseRange` m from the bank. Default 0 */
  bankRise?: number
  riseRange?: number
  /** height of the bumps on land (m). Default 0 */
  noise?: number
  /** lookup grid cell (m). Default 32 */
  cell?: number
}

const smooth = (x: number) => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x
  return t * t * (3 - 2 * t)
}

export function channelTerrain(o: ChannelOpts): (x: number, z: number) => number {
  const n = o.path.length - 1
  if (n < 1) throw new Error('channelTerrain: path needs at least 2 points')
  const rise = o.bankRise ?? 0
  const riseRange = o.riseRange ?? 60
  const noise = o.noise ?? 0
  const cell = o.cell ?? 32
  const slope = Math.max(0.01, o.slope)
  const w = (i: number) => (Array.isArray(o.width) ? o.width[i] : o.width) / 2
  let maxHalf = 0
  for (let i = 0; i <= n; i++) maxHalf = Math.max(maxHalf, w(i))
  // beyond R from every segment the height is the constant far value
  const R = maxHalf + slope + (rise > 0 ? riseRange : 0)
  const far = o.bankY + rise * riseRange

  // segment data: ax, az, dx, dz, 1 / len2, half width at a, half width at b
  const seg = new Float64Array(n * 7)
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (let i = 0; i < n; i++) {
    const a = o.path[i]
    const b = o.path[i + 1]
    const dx = b.x - a.x
    const dz = b.z - a.z
    const l2 = dx * dx + dz * dz
    seg.set([a.x, a.z, dx, dz, l2 > 1e-9 ? 1 / l2 : 0, w(i), w(i + 1)], i * 7)
    minX = Math.min(minX, a.x, b.x)
    maxX = Math.max(maxX, a.x, b.x)
    minZ = Math.min(minZ, a.z, b.z)
    maxZ = Math.max(maxZ, a.z, b.z)
  }
  const gx0 = minX - R
  const gz0 = minZ - R
  const nx = Math.ceil((maxX + R - gx0) / cell) + 1
  const nz = Math.ceil((maxZ + R - gz0) / cell) + 1
  // CSR lists: which segments come within R of each cell
  const count = new Int32Array(nx * nz + 1)
  const cellsOf = (i: number, fn: (c: number) => void) => {
    const a = o.path[i]
    const b = o.path[i + 1]
    const x0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - R - gx0) / cell))
    const x1 = Math.min(nx - 1, Math.floor((Math.max(a.x, b.x) + R - gx0) / cell))
    const z0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - R - gz0) / cell))
    const z1 = Math.min(nz - 1, Math.floor((Math.max(a.z, b.z) + R - gz0) / cell))
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) fn(iz * nx + ix)
  }
  for (let i = 0; i < n; i++) cellsOf(i, (c) => count[c + 1]++)
  for (let c = 0; c < nx * nz; c++) count[c + 1] += count[c]
  const items = new Int32Array(count[nx * nz])
  const fill = count.slice(0, nx * nz)
  for (let i = 0; i < n; i++) cellsOf(i, (c) => (items[fill[c]++] = i))

  return (x: number, z: number): number => {
    const ix = Math.floor((x - gx0) / cell)
    const iz = Math.floor((z - gz0) / cell)
    if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) return far
    const c = iz * nx + ix
    let e = Infinity
    for (let k = count[c]; k < count[c + 1]; k++) {
      const s = items[k] * 7
      const px = x - seg[s]
      const pz = z - seg[s + 1]
      let t = (px * seg[s + 2] + pz * seg[s + 3]) * seg[s + 4]
      t = t < 0 ? 0 : t > 1 ? 1 : t
      const ox = px - t * seg[s + 2]
      const oz = pz - t * seg[s + 3]
      const d = Math.sqrt(ox * ox + oz * oz) - (seg[s + 5] + (seg[s + 6] - seg[s + 5]) * t)
      if (d < e) e = d
    }
    if (e === Infinity) return far
    if (e <= 0) return o.bedY
    const s = smooth(e / slope)
    let h = o.bedY + (o.bankY - o.bedY) * s
    if (e > slope && rise > 0) h += rise * Math.min(e - slope, riseRange)
    if (noise > 0) h += noise * s * (0.5 * Math.sin(x * 0.21 + z * 0.13) + 0.5 * Math.sin(x * 0.07 - z * 0.17 + 1.3))
    return h
  }
}
