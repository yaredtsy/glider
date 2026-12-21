import { BufferAttribute, BufferGeometry, Color, ExtrudeGeometry, Shape } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** Palette of the jet wingsuit (docs/refs/08-wingsuit-jet-ref.jpg). */
export const COL = {
  navy: new Color('#2b4270'),
  navyDark: new Color('#1d2c4a'),
  navyLight: new Color('#3a5690'),
  orange: new Color('#ff7a1c'),
  white: new Color('#e9edf2'),
  flap: new Color('#4b525c'),
  line: new Color('#141b2b'),
  dark: new Color('#23272e'),
}

export type Pt = [number, number]

/** One flat part: a 2D outline in the XY plane, thickness along Z (centered), chamfered edges, one flat colour. */
export function slab(pts: Pt[], thickness: number, bevel: number, color: Color): BufferGeometry {
  const shape = new Shape()
  pts.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)))
  const g =
    bevel > 0
      ? new ExtrudeGeometry(shape, { depth: Math.max(1e-4, thickness - 2 * bevel), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1 })
      : new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, steps: 1 })
  g.translate(0, 0, -(bevel > 0 ? thickness - 2 * bevel : thickness) / 2)
  return paint(g, color)
}

export function paint(g: BufferGeometry, color: Color): BufferGeometry {
  const n = g.getAttribute('position').count
  const col = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    col[i * 3] = color.r
    col[i * 3 + 1] = color.g
    col[i * 3 + 2] = color.b
  }
  g.setAttribute('color', new BufferAttribute(col, 3))
  return g
}

/** Merge parts that share attributes (all slabs do) into one geometry: one draw call per panel. */
export function merge(parts: BufferGeometry[]): BufferGeometry {
  const m = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))
  parts.forEach((p) => p.dispose())
  return m
}

/** Wing-plane slab: outline (x, aft z), thickness along Y. */
export function deckSlab(pts: Pt[], thickness: number, bevel: number, color: Color): BufferGeometry {
  const g = slab(pts, thickness, bevel, color)
  g.rotateX(Math.PI / 2) // (x, y, z) -> (x, -z, y): outline y becomes +Z (aft)
  return g
}

/** Top-down plate: outline (x, forward), thickness along Y from y = 0 up, forward = -Z. Used by the pack. */
export function topPlate(pts: Pt[], height: number, bevel: number, color: Color): BufferGeometry {
  const g = slab(pts, height, bevel, color)
  g.rotateX(-Math.PI / 2) // (x, f, d) -> (x, d, -f)
  g.translate(0, height / 2, 0)
  return g
}
