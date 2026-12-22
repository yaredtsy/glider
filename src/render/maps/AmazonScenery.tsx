import { useEffect, useMemo } from 'react'
import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  InstancedMesh,
  Material,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
} from 'three'
import { amazonScene } from '../../sim/maps/amazon'
import { ColliderMeshes } from './colliderMeshes'
import { buildAmazonDeco } from './amazonDeco'
import type { Spot } from './amazonDeco'
import { mergePieces } from './geo'
import type { Piece } from './geo'

const GREENS = ['#2d5a28', '#3a7030', '#4d7a2e']
const NEAR_DETAIL_LIMIT = 260

const _o = new Object3D()
const _c = new Color()

/** a blob (icosahedron) as a merge piece: radius (rx, ry, rx) at (x, y, z) */
function blob(detail: number, rx: number, ry: number, x: number, y: number, z: number, color: string): Piece {
  return { geo: new IcosahedronGeometry(1, detail), color, m: new Matrix4().makeTranslation(x, y, z).multiply(new Matrix4().makeScale(rx, ry, rx)) }
}

/** darker underside, lighter top: multiply the vertex colours by height (the canopy is 1 wide, y about -0.6 .. 0.7) */
function shadeByHeight(geo: BufferGeometry): BufferGeometry {
  const P = geo.getAttribute('position')
  const C = geo.getAttribute('color')
  for (let i = 0; i < P.count; i++) {
    const t = Math.min(1, Math.max(0, (P.getY(i) + 0.55) / 1.15))
    const k = 0.5 + 0.8 * t * t + 0.15 * t
    C.setXYZ(i, C.getX(i) * k, C.getY(i) * k, C.getZ(i) * k)
  }
  return geo
}

/** unit canopy cluster: a main blob, two side blobs and a flat dark underside (the extent stays within the collider's reach) */
function canopyGeometry(detail: number): BufferGeometry {
  const pieces: Piece[] = [blob(detail, 0.82, 0.62, 0, 0.05, 0, '#ffffff'), blob(detail, 0.55, 0.42, 0.42, -0.08, 0.14, '#f2f8ec')]
  // near trees get a third blob and a dark underside
  if (detail > 0) pieces.push(blob(detail, 0.5, 0.4, -0.38, 0.0, -0.28, '#e6f2e0'), blob(0, 0.72, 0.28, 0, -0.32, 0, '#9aa58f'))
  const out = shadeByHeight(mergePieces(pieces))
  pieces.forEach((p) => p.geo.dispose())
  return out
}

function palmGeometry(): BufferGeometry {
  const pieces: Piece[] = []
  const trunk = new CylinderGeometry(0.16, 0.28, 6.4, 5)
  pieces.push({ geo: trunk, color: '#7c6546', m: new Matrix4().makeTranslation(0, 3.2, 0) })
  const frond = new ConeGeometry(0.45, 3.4, 4)
  frond.translate(0, 1.7, 0)
  frond.rotateX(Math.PI / 2) // points along +z
  const leaf = new Matrix4()
  for (let k = 0; k < 8; k++) {
    leaf
      .makeRotationY((k / 8) * Math.PI * 2)
      .multiply(new Matrix4().makeRotationX(0.45 + 0.15 * (k % 2)))
      .multiply(new Matrix4().makeScale(1, 0.22, 1))
    pieces.push({ geo: frond, color: k % 2 ? '#3f7d36' : '#4c8a3a', m: new Matrix4().makeTranslation(0, 6.3, 0).multiply(leaf) })
  }
  const out = mergePieces(pieces)
  trunk.dispose()
  frond.dispose()
  return out
}

function placeSpots(geo: BufferGeometry, mat: Material, spots: Spot[], tint: (t: number) => string, scaleY = 1, lift = 0): InstancedMesh {
  const m = new InstancedMesh(geo, mat, Math.max(1, spots.length))
  spots.forEach((s, i) => {
    _o.position.set(s.x, s.y + lift * s.s, s.z)
    _o.rotation.set(0, s.a, 0)
    _o.scale.set(s.s, s.s * scaleY, s.s)
    _o.updateMatrix()
    m.setMatrixAt(i, _o.matrix)
    m.setColorAt(i, _c.set(tint(s.t)))
  })
  m.count = spots.length
  m.frustumCulled = false
  return m
}

/** Instanced jungle (trunks + canopy clusters, built from the same data as the colliders) + branches and the fallen trunk + bank bushes, palms, lily pads, vines (render only). */
export function AmazonScenery() {
  const built = useMemo(() => {
    const trees = amazonScene.trees
    const trunkGeo = new CylinderGeometry(0.7, 1, 1, 6)
    trunkGeo.translate(0, 0.5, 0)
    const hi = canopyGeometry(1)
    const lo = canopyGeometry(0)
    const trunkMat = new MeshStandardMaterial({ color: '#5a4430', roughness: 1, flatShading: true })
    const leafMat = new MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true, vertexColors: true })
    const trunks = new InstancedMesh(trunkGeo, trunkMat, trees.length)
    const canHi = new InstancedMesh(hi, leafMat, NEAR_DETAIL_LIMIT)
    const canLo = new InstancedMesh(lo, leafMat, trees.length)
    const o = new Object3D()
    const c = new Color()
    let ih = 0
    let il = 0
    trees.forEach((t, i) => {
      o.rotation.set(0, 0, 0)
      o.position.set(t.x, t.y - 1, t.z)
      o.scale.set(t.tr, t.h + 1, t.tr)
      o.updateMatrix()
      trunks.setMatrixAt(i, o.matrix)
      trunks.setColorAt(i, c.set('#ffffff').multiplyScalar(0.8 + 0.4 * Math.abs(Math.sin(t.x * 3.1 + t.z * 5.7))))
      o.position.set(t.x, t.y + t.h, t.z)
      o.rotation.y = (t.x * 7.3 + t.z) % 6.28
      o.scale.set(t.cr, t.cr * 0.75, t.cr)
      o.updateMatrix()
      const f = Math.abs(Math.sin(t.x * 12.9 + t.z * 78.2))
      c.set(GREENS[t.shade]).multiplyScalar(0.85 + 0.3 * f)
      if ((t.solid || t.giant) && ih < NEAR_DETAIL_LIMIT) {
        canHi.setMatrixAt(ih, o.matrix)
        canHi.setColorAt(ih++, c)
      } else {
        canLo.setMatrixAt(il, o.matrix)
        canLo.setColorAt(il++, c)
      }
    })
    canHi.count = ih
    canLo.count = il

    const deco = buildAmazonDeco()
    const bushPieces = [blob(0, 1, 0.6, 0, 0, 0, '#ffffff'), blob(0, 0.7, 0.5, 0.8, -0.1, 0.3, '#eef6e8')]
    const bushGeo = mergePieces(bushPieces)
    bushPieces.forEach((p) => p.geo.dispose())
    const BP = bushGeo.getAttribute('position')
    const BC = bushGeo.getAttribute('color')
    for (let i = 0; i < BP.count; i++) {
      const k = 0.6 + 0.6 * Math.min(1, Math.max(0, (BP.getY(i) + 0.5) / 1.1))
      BC.setXYZ(i, BC.getX(i) * k, BC.getY(i) * k, BC.getZ(i) * k)
    }
    const bushMat = new MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true, vertexColors: true })
    const bushes = placeSpots(bushGeo, bushMat, deco.bushes, (t) => (t < 0.33 ? '#2f6a2a' : t < 0.66 ? '#3f7d30' : '#58892f'), 1, 0.35)
    const palmGeo = palmGeometry()
    const palmMat = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true, vertexColors: true })
    const palms = placeSpots(palmGeo, palmMat, deco.palms, () => '#ffffff')
    const padGeo = new CircleGeometry(0.55, 7)
    padGeo.rotateX(-Math.PI / 2)
    const padMat = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, flatShading: true })
    const pads = placeSpots(padGeo, padMat, deco.pads, (t) => (t < 0.5 ? '#4f8a3a' : '#609e44'))
    const vineGeo = new BoxGeometry(0.1, 1, 0.1)
    vineGeo.translate(0, -0.5, 0)
    const vineMat = new MeshStandardMaterial({ color: '#35602b', roughness: 1, flatShading: true })
    const vines = new InstancedMesh(vineGeo, vineMat, Math.max(1, deco.vines.length))
    deco.vines.forEach((v, i) => {
      _o.position.set(v.x, v.y, v.z)
      _o.rotation.set(0, 0, 0)
      _o.scale.set(1, v.h, 1)
      _o.updateMatrix()
      vines.setMatrixAt(i, _o.matrix)
    })
    vines.count = deco.vines.length
    const all = [trunks, canHi, canLo, bushes, palms, pads, vines]
    for (const m of all) m.frustumCulled = false
    return { all, geos: [trunkGeo, hi, lo, bushGeo, palmGeo, padGeo, vineGeo], mats: [trunkMat, leafMat, bushMat, palmMat, padMat, vineMat] }
  }, [])
  useEffect(
    () => () => {
      built.geos.forEach((g) => g.dispose())
      built.mats.forEach((m) => m.dispose())
      built.all.forEach((m) => m.dispose())
    },
    [built],
  )
  return (
    <>
      {built.all.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
      <ColliderMeshes colliders={amazonScene.structures} color="#5a4430" />
    </>
  )
}
