import { useEffect, useMemo } from 'react'
import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  IcosahedronGeometry,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  SphereGeometry,
} from 'three'
import type { WebGLProgramParametersWithUniforms } from 'three'
import { veniceBridges, veniceParts, veniceTower } from '../../sim/maps/venice'
import type { VenicePart } from '../../sim/maps/venice'
import { mergePieces, trisGeometry } from './geo'
import type { Piece } from './geo'
import { facadeMaterial, roofMaterial } from './shaders'
import { buildDeco, quayLines } from './veniceDeco'

const _o = new Object3D()
const _c = new Color()

/** instanced mesh from placements; `place` fills the shared Object3D and returns the colour (or null to skip) */
function instanced<T>(geo: BufferGeometry, mat: Material, items: T[], place: (o: Object3D, it: T) => string | number | null): InstancedMesh {
  const m = new InstancedMesh(geo, mat, Math.max(1, items.length))
  let n = 0
  for (const it of items) {
    _o.position.set(0, 0, 0)
    _o.rotation.set(0, 0, 0)
    _o.scale.set(1, 1, 1)
    const col = place(_o, it)
    if (col === null) continue
    _o.updateMatrix()
    m.setMatrixAt(n, _o.matrix)
    m.setColorAt(n++, _c.set(col))
  }
  m.count = n
  m.frustumCulled = false
  return m
}

/** unit hip roof (base 1 x 1, ridge along x, peak 1) with a darker base */
function hipGeometry(): BufferGeometry {
  const A = [-0.5, 0, -0.5]
  const B = [0.5, 0, -0.5]
  const C = [0.5, 0, 0.5]
  const D = [-0.5, 0, 0.5]
  const R1 = [-0.26, 1, 0]
  const R2 = [0.26, 1, 0]
  return trisGeometry([[A, B, R2], [A, R2, R1], [C, D, R1], [C, R1, R2], [D, A, R1], [B, C, R2]], [0, 0.2, 0], (v) => 0.78 + 0.28 * v[1])
}

/** unit gondola hull: x along (-0.5..0.5, raised prow and stern), y -0.5..0.5, z width 1; fits inside the collider box */
function gondolaGeometry(): BufferGeometry {
  const xs = [-0.5, -0.44, -0.3, -0.1, 0.1, 0.3, 0.44, 0.5]
  const w = [0.03, 0.3, 0.7, 0.95, 0.95, 0.7, 0.3, 0.03]
  const top = [0.5, 0.3, 0.1, 0.02, 0.02, 0.1, 0.3, 0.5]
  const bot = [0.05, -0.3, -0.5, -0.5, -0.5, -0.5, -0.3, 0.05]
  const sides: number[][][] = []
  const deck: number[][][] = []
  for (let i = 0; i < xs.length - 1; i++) {
    const j = i + 1
    for (const s of [-1, 1]) {
      const tA = [xs[i], top[i], (s * w[i]) / 2]
      const tB = [xs[j], top[j], (s * w[j]) / 2]
      const bA = [xs[i], bot[i], (s * w[i] * 0.4) / 2]
      const bB = [xs[j], bot[j], (s * w[j] * 0.4) / 2]
      sides.push([tA, bA, bB], [tA, bB, tB])
      const mA = [xs[i], bot[i], 0]
      const mB = [xs[j], bot[j], 0]
      sides.push([bA, mA, mB], [bA, mB, bB])
      deck.push([tA, tB, [xs[j], top[j] - 0.06, 0]], [tA, [xs[j], top[j] - 0.06, 0], [xs[i], top[i] - 0.06, 0]])
    }
  }
  const pieces: Piece[] = [
    { geo: trisGeometry(sides, [0, 0, 0]), color: '#ffffff' },
    { geo: trisGeometry(deck, [0, -1, 0]), color: '#6b4a33' },
  ]
  const seat = new BoxGeometry(0.1, 0.12, 0.5)
  pieces.push({ geo: seat, color: '#8b2c2c', m: new Matrix4().makeTranslation(0.05, 0.0, 0) })
  const out = mergePieces(pieces)
  pieces.forEach((p) => p.geo.dispose())
  return out
}

/** the low bridge's stone arch rings on both faces: a shallow segmental arch per span, kept above the 4 m clearance line */
function archPieces(): { geo: BufferGeometry; color: string }[] {
  const out: { geo: BufferGeometry; color: string }[] = []
  const spans: [number, number, number][] = [
    [-22.2, -9.1, 0.9],
    [-9.1, 9.1, 1.05],
    [9.1, 22.2, 0.9],
  ]
  const CROWN = 3.75
  const DECK = 4.0
  const N = 10
  const a0 = 5.0
  const a1 = 6.0
  const plate: number[][][] = []
  const band: number[][][] = []
  const intr: number[][][] = []
  for (const side of [-1, 1]) {
    for (const [p0, p1, rise] of spans) {
      const mid = (p0 + p1) / 2
      const half = (p1 - p0) / 2
      const bottom = (p: number) => CROWN - rise * ((p - mid) / half) ** 2
      const bandTop = (p: number) => Math.min(DECK, bottom(p) + 0.5)
      for (let i = 0; i < N; i++) {
        const pa = p0 + ((p1 - p0) * i) / N
        const pb = p0 + ((p1 - p0) * (i + 1)) / N
        const v = (a: number, y: number, p: number) => [side * a, y, p]
        plate.push([v(a1, bandTop(pa), pa), v(a1, bandTop(pb), pb), v(a1, DECK, pb)], [v(a1, bandTop(pa), pa), v(a1, DECK, pb), v(a1, DECK, pa)])
        band.push([v(a1, bottom(pa), pa), v(a1, bottom(pb), pb), v(a1, bandTop(pb), pb)], [v(a1, bottom(pa), pa), v(a1, bandTop(pb), pb), v(a1, bandTop(pa), pa)])
        intr.push([v(a0, bottom(pa), pa), v(a1, bottom(pa), pa), v(a1, bottom(pb), pb)], [v(a0, bottom(pa), pa), v(a1, bottom(pb), pb), v(a0, bottom(pb), pb)])
      }
    }
  }
  const inside: [number, number, number] = [0, 5, 0]
  out.push({ geo: trisGeometry(plate, inside), color: '#b4ab98' })
  out.push({ geo: trisGeometry(band, inside), color: '#e0d9c6' })
  out.push({ geo: trisGeometry(intr, inside), color: '#7d766a' })
  return out
}

/** stone quay along the canals: a vertical wall at the waterline with a coping, per-segment tone, mossy below the water */
function quayGeometry(): BufferGeometry {
  const tris: number[][][] = []
  const rows: { y: number; off: number; k: number }[] = [
    { y: -0.8, off: 0, k: 0.5 },
    { y: 0.15, off: 0, k: 0.62 },
    { y: 0.35, off: 0, k: 0.9 },
    { y: 1.52, off: 0, k: 1.0 },
    { y: 1.56, off: 0.55, k: 1.08 },
  ]
  for (const line of quayLines()) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i]
      const b = line[i + 1]
      for (let r = 0; r < rows.length - 1; r++) {
        const R0 = rows[r]
        const R1 = rows[r + 1]
        const pt = (q: typeof a, R: typeof R0) => [q.x + q.nx * R.off, R.y, q.z + q.nz * R.off]
        tris.push([pt(a, R0), pt(b, R0), pt(b, R1)], [pt(a, R0), pt(b, R1), pt(a, R1)])
      }
    }
  }
  // tone: rows by height, blocks by position
  return trisGeometry(tris, undefined, (v) => {
    const k = v[1] < -0.2 ? 0.55 : v[1] < 0.4 ? 0.8 : v[1] > 1.54 ? 0.95 : 0.85
    return k * (0.93 + 0.1 * Math.abs(Math.sin(Math.floor(v[0] / 4) * 12.9 + Math.floor(v[2] / 4) * 78.2)))
  })
}

function towerGeometry(): BufferGeometry {
  const { x, z } = veniceTower
  const pieces: Piece[] = []
  const T = (px: number, py: number, pz: number) => new Matrix4().makeTranslation(px, py, pz)
  const pyr = new CylinderGeometry(0, 1, 1, 4, 1)
  pyr.rotateY(Math.PI / 4)
  pieces.push({ geo: pyr, color: '#8fb9a0', m: new Matrix4().makeTranslation(x, 82 + 8, z).multiply(new Matrix4().makeScale(3.4 * Math.SQRT2, 16, 3.4 * Math.SQRT2)) })
  const tip = new ConeGeometry(0.5, 3, 6)
  pieces.push({ geo: tip, color: '#d8b04a', m: T(x, 98 + 1.3, z) })
  const ball = new SphereGeometry(0.7, 6, 4)
  pieces.push({ geo: ball, color: '#d8b04a', m: T(x, 97.9, z) })
  const ring = new BoxGeometry(8.2, 1.1, 8.2)
  pieces.push({ geo: ring, color: '#e2d3ae', m: T(x, 70.8, z) })
  const slit = new BoxGeometry(0.7, 2.6, 0.12)
  for (const y of [12, 28, 44, 60]) {
    for (const f of [0, 1, 2, 3]) {
      const m = new Matrix4().makeRotationY((f * Math.PI) / 2)
      m.setPosition(0, 0, 0)
      const off = new Matrix4().makeTranslation(0, y, 3.62)
      pieces.push({ geo: slit, color: '#2b1d16', m: new Matrix4().makeTranslation(x, 0, z).multiply(m).multiply(off) })
    }
  }
  const clock = new CircleGeometry(1.7, 14)
  for (const f of [0, 1, 2, 3]) {
    const m = new Matrix4().makeRotationY((f * Math.PI) / 2)
    pieces.push({ geo: clock, color: '#f1e8cf', m: new Matrix4().makeTranslation(x, 0, z).multiply(m).multiply(new Matrix4().makeTranslation(0, 66, 3.64)) })
  }
  const out = mergePieces(pieces)
  ;[pyr, tip, ball, ring, slit, clock].forEach((g) => g.dispose())
  return out
}

function lampGeometry(): BufferGeometry {
  const pole = new CylinderGeometry(0.07, 0.1, 3.4, 5)
  const head = new BoxGeometry(0.38, 0.4, 0.38)
  const cap = new ConeGeometry(0.34, 0.25, 4)
  const out = mergePieces([
    { geo: pole, color: '#2c3a33', m: new Matrix4().makeTranslation(0, 1.7, 0) },
    { geo: head, color: '#f3e2a8', m: new Matrix4().makeTranslation(0, 3.6, 0) },
    { geo: cap, color: '#2c3a33', m: new Matrix4().makeTranslation(0, 3.92, 0) },
  ])
  ;[pole, head, cap].forEach((g) => g.dispose())
  return out
}

function treeGeometry(): BufferGeometry {
  const trunk = new CylinderGeometry(0.18, 0.28, 2.6, 5)
  const a = new IcosahedronGeometry(1.9, 0)
  const b = new IcosahedronGeometry(1.4, 0)
  const out = mergePieces([
    { geo: trunk, color: '#6a4a30', m: new Matrix4().makeTranslation(0, 1.3, 0) },
    { geo: a, color: '#5f8a3e', m: new Matrix4().makeTranslation(0, 3.7, 0) },
    { geo: b, color: '#78a04a', m: new Matrix4().makeTranslation(0.8, 4.9, 0.3) },
  ])
  ;[trunk, a, b].forEach((g) => g.dispose())
  return out
}

/** red / white and blue / white striped poles (stripes by world height, only on thin cylinders; piers stay plain) */
function poleMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, flatShading: true })
  m.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vPy;\nvarying float vPr;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPy = (modelMatrix * instanceMatrix * vec4(position, 1.0)).y;\nvPr = length(instanceMatrix[0].xyz);')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPy;\nvarying float vPr;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (vPr < 0.5) {
          float b = vPy * 2.2;
          float st = mod(floor(b), 2.0);
          vec3 c2 = mix(diffuseColor.rgb, vec3(0.93, 0.92, 0.88), st);
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(0.93, 0.92, 0.88), 0.5), c2, 1.0 - smoothstep(0.3, 0.9, fwidth(b)));
        }`,
      )
  }
  return m
}

/** Venice: instanced walls (facade shader), hip roofs, boats, poles and plain stone built from `veniceParts` (the colliders), plus render-only decoration. */
export function VeniceScenery() {
  const built = useMemo(() => {
    const geos: BufferGeometry[] = []
    const mats: Material[] = []
    const g = <G extends BufferGeometry>(x: G) => (geos.push(x), x)
    const mat = <M extends Material>(x: M) => (mats.push(x), x)
    const flat = mat(new MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true }))
    const vcol = mat(new MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true, vertexColors: true }))
    const vcol2 = mat(new MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true, vertexColors: true, side: DoubleSide }))
    const wall = mat(facadeMaterial(0))
    const roof = mat(roofMaterial())
    const pole = mat(poleMaterial())
    const boxGeo = g(new BoxGeometry(1, 1, 1))
    const cylGeo = g(new CylinderGeometry(1, 1, 1, 8))

    const by = (role: string, kind: 'box' | 'cyl') => veniceParts.filter((p) => (p.role ?? 'plain') === role && p.c.kind === kind)
    const placeBox = (o: Object3D, p: VenicePart) => {
      const c = p.c
      if (c.kind !== 'box') return null
      o.position.set(c.cx, c.cy, c.cz)
      o.rotation.y = c.yaw
      o.scale.set(2 * c.hx, 2 * c.hy, 2 * c.hz)
      return p.color
    }
    const meshes: Object3D[] = []
    meshes.push(instanced(boxGeo, wall, by('wall', 'box'), placeBox))
    // chimneys ride in the plain-box mesh
    const deco = buildDeco()
    const plain = by('plain', 'box')
    const plainM = instanced(boxGeo, flat, [...plain, ...deco.chimneys], (o, it) => {
      if ('c' in it) return placeBox(o, it)
      o.position.set(it.x, it.y + it.h / 2, it.z)
      o.rotation.y = it.yaw
      o.scale.set(0.9, it.h, 0.9)
      return '#8a4f3c'
    })
    meshes.push(plainM)
    const hip = g(hipGeometry())
    meshes.push(
      instanced(hip, roof, by('roof', 'box'), (o, p) => {
        const c = p.c
        if (c.kind !== 'box') return null
        // the roof starts at the wall top (the collider box sits on it); a small eave
        o.position.set(c.cx, c.cy - c.hy, c.cz)
        o.rotation.y = c.yaw
        o.scale.set(2 * c.hx + 0.9, p.peak ?? 3, 2 * c.hz + 0.9)
        return p.color
      }),
    )
    const gon = g(gondolaGeometry())
    meshes.push(instanced(gon, vcol, by('boat', 'box'), placeBox))
    meshes.push(
      instanced(cylGeo, pole, veniceParts.filter((p) => p.c.kind === 'cyl'), (o, p) => {
        const c = p.c
        if (c.kind !== 'cyl') return null
        o.position.set(c.x, (c.y0 + c.y1) / 2, c.z)
        o.scale.set(c.r, c.y1 - c.y0, c.r)
        return p.role === 'pole' ? p.color : '#b9ad98'
      }),
    )
    meshes.push(new Mesh(g(towerGeometry()), vcol))
    const lamp = g(lampGeometry())
    meshes.push(instanced(lamp, vcol, deco.lamps, (o, l) => (o.position.set(l.x, l.y, l.z), '#ffffff')))
    const tree = g(treeGeometry())
    meshes.push(
      instanced(tree, vcol, deco.trees, (o, t) => {
        o.position.set(t.x, t.y, t.z)
        o.rotation.y = t.tone * 6
        o.scale.setScalar(t.s)
        return _c.setRGB(0.9 + 0.2 * t.tone, 1, 0.9 + 0.1 * t.tone).getHex()
      }),
    )
    meshes.push(new Mesh(g(quayGeometry()), vcol2))
    const low = veniceBridges.find((b) => b.name === 'low')
    if (low) {
      const yaw = Math.atan2(-low.tz, low.tx)
      const m = new Matrix4().makeRotationY(yaw)
      m.setPosition(low.x, 0, low.z)
      const arches = archPieces()
      const geo = g(mergePieces(arches.map((a) => ({ geo: a.geo, color: a.color, m }))))
      arches.forEach((a) => a.geo.dispose())
      meshes.push(new Mesh(geo, vcol))
    }
    for (const m of meshes) m.frustumCulled = false
    return { meshes, geos, mats }
  }, [])
  useEffect(
    () => () => {
      built.geos.forEach((x) => x.dispose())
      built.mats.forEach((x) => x.dispose())
      built.meshes.forEach((m) => (m as InstancedMesh).isInstancedMesh && (m as InstancedMesh).dispose())
    },
    [built],
  )
  return (
    <>
      {built.meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </>
  )
}
