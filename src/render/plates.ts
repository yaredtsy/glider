import { BoxGeometry, BufferAttribute, BufferGeometry, Color, ExtrudeGeometry, Group, Mesh, Shape } from 'three'
import { mats } from './materials'

export type Palette = 'gun' | 'armor'

const PAL: Record<Palette, { top: Color; under: Color; side: Color }> = {
  gun: { top: new Color('#66727f'), under: new Color('#3c4652'), side: new Color('#5b6777') },
  armor: { top: new Color('#dfe4ea'), under: new Color('#9aa6b2'), side: new Color('#c3cbd4') },
}

/** Vertex colours from the face normals: lighter tops, darker undersides, mid-tone bevels and edges. */
export function paintByNormal(g: BufferGeometry, palette: Palette, tint = 1): BufferGeometry {
  const n = g.getAttribute('normal')
  const col = new Float32Array(n.count * 3)
  const p = PAL[palette]
  const c = new Color()
  for (let i = 0; i < n.count; i++) {
    const ny = n.getY(i)
    c.copy(ny > 0.5 ? p.top : ny < -0.5 ? p.under : p.side).multiplyScalar(tint)
    col[i * 3] = c.r
    col[i * 3 + 1] = c.g
    col[i * 3 + 2] = c.b
  }
  g.setAttribute('color', new BufferAttribute(col, 3))
  return g
}

function extrude(pts: [number, number][], depth: number, bevel: number) {
  const shape = new Shape()
  pts.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)))
  return new ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1 })
}

/** Flat faceted plate from [x, forward] points: forward = -Z, thickness along +Y, centered on y = 0. */
export function flatPlate(pts: [number, number][], depth: number, bevel: number, palette: Palette = 'gun', tint = 1): BufferGeometry {
  const g = extrude(pts, depth, bevel)
  g.rotateX(-Math.PI / 2) // (x, f, d) -> (x, d, -f)
  g.translate(0, -depth / 2, 0)
  return paintByNormal(g, palette, tint)
}

export const FEATHER_DEPTH = 0.022
export const FEATHER_BEVEL = 0.005
const featherCache = new Map<string, BufferGeometry>()

/**
 * Sharp-tipped blade: width W along +X (straight leading edge on the +X side), length L along +Z (aft),
 * thickness ~3.2 cm along Y with a beveled edge. Cached per size: geometries are built once.
 */
export function featherGeometry(W: number, L: number): BufferGeometry {
  const key = `${W.toFixed(3)}|${L.toFixed(3)}`
  let g = featherCache.get(key)
  if (g) return g
  const pts: [number, number][] = [
    [0, 0],
    [W, 0],
    [W, L * 0.88],
    [W * 0.82, L],
    [W * 0.3, L * 0.6],
    [0, L * 0.2],
  ]
  g = extrude(pts, FEATHER_DEPTH, FEATHER_BEVEL)
  g.rotateX(Math.PI / 2) // (x, y, d) -> (x, -d, y): length along +Z
  g.translate(0, FEATHER_DEPTH / 2, 0)
  paintByNormal(g, 'armor')
  featherCache.set(key, g)
  return g
}

/** Unit box along Z (length 1), for emissive strips scaled per feather. */
export const unitStripZ = new BoxGeometry(0.012, 0.006, 1)
/** Unit box along X (length 1). */
export const unitStripX = new BoxGeometry(1, 0.006, 0.006)

/** Armor blade with a cyan underside glow strip (shared geometries). */
export function glowFeather(W: number, L: number): Group {
  const g = new Group()
  g.add(new Mesh(featherGeometry(W, L), mats.armor))
  const strip = new Mesh(unitStripZ, mats.cyan)
  strip.scale.z = L * 0.66
  strip.position.set(W * 0.5, -(FEATHER_DEPTH / 2 + 0.0045), L * 0.4)
  g.add(strip)
  return g
}
