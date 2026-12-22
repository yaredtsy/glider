import { BufferAttribute, BufferGeometry, Color, Matrix4 } from 'three'

/** One piece of a merged decoration mesh: a geometry, a flat colour, an optional placement. */
export interface Piece {
  geo: BufferGeometry
  color: string | number
  m?: Matrix4
}

/** Merge pieces into one non-indexed geometry with position / normal / colour (one draw call, flat colours). The input geometries are not disposed. */
export function mergePieces(pieces: Piece[]): BufferGeometry {
  const pos: number[] = []
  const nor: number[] = []
  const col: number[] = []
  const c = new Color()
  for (const p of pieces) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone()
    if (p.m) g.applyMatrix4(p.m)
    if (!g.getAttribute('normal')) g.computeVertexNormals()
    const P = g.getAttribute('position')
    const N = g.getAttribute('normal')
    const cc = g.getAttribute('color')
    c.set(p.color)
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i), P.getY(i), P.getZ(i))
      nor.push(N.getX(i), N.getY(i), N.getZ(i))
      if (cc) col.push(c.r * cc.getX(i), c.g * cc.getY(i), c.b * cc.getZ(i))
      else col.push(c.r, c.g, c.b)
    }
    g.dispose()
  }
  const out = new BufferGeometry()
  out.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  out.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  out.setAttribute('color', new BufferAttribute(new Float32Array(col), 3))
  return out
}

/**
 * A non-indexed geometry from triangles (flat normals). `c` gives a per-vertex colour multiplier (default 1). Each triangle is
 * flipped if needed so it faces away from `inside` (a point inside the solid), so winding mistakes do not matter for closed shapes.
 */
export function trisGeometry(tris: number[][][], inside?: [number, number, number], c?: (v: number[]) => number): BufferGeometry {
  const pos: number[] = []
  const col: number[] = []
  for (const t of tris) {
    let [a, b, d] = t
    const ux = b[0] - a[0]
    const uy = b[1] - a[1]
    const uz = b[2] - a[2]
    const vx = d[0] - a[0]
    const vy = d[1] - a[1]
    const vz = d[2] - a[2]
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    if (inside) {
      const cx = (a[0] + b[0] + d[0]) / 3 - inside[0]
      const cy = (a[1] + b[1] + d[1]) / 3 - inside[1]
      const cz = (a[2] + b[2] + d[2]) / 3 - inside[2]
      if (nx * cx + ny * cy + nz * cz < 0) [b, d] = [d, b]
    }
    for (const v of [a, b, d]) {
      pos.push(v[0], v[1], v[2])
      const k = c ? c(v) : 1
      col.push(k, k, k)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3))
  g.computeVertexNormals()
  return g
}

/** deterministic generator for decoration (separate from the map data sequences) */
export function drng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
