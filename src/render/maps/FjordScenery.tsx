import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
} from 'three'
import {
  ARCH_COLLIDERS,
  BRIDGE,
  BRIDGE_COLLIDERS,
  CABLE_SEGMENTS,
  DOCK,
  fjord,
  fjordCentreX,
  HOUSES,
  VILLAGE,
  WATERFALL,
  cableY,
} from '../../sim/maps/fjord'
import { ColliderMeshes } from './colliderMeshes'
import { drng, mergePieces, trisGeometry } from './geo'
import { facadeMaterial, roofMaterial, rockMaterial } from './shaders'

const WALLS = ['#a8372c', '#d9a63c', '#8f2f2a']
const hash = (x: number, z: number) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453
  return s - Math.floor(s)
}

/** hanger cables (render only): thin boxes from the deck up to the main cable */
function Hangers() {
  const mesh = useMemo(() => {
    const B = BRIDGE
    const xa = B.cx - B.towerDx
    const xb = B.cx + B.towerDx
    const xs: number[] = []
    for (let i = 1; i < 24; i++) xs.push(xa + ((xb - xa) * i) / 24)
    const m = new InstancedMesh(new BoxGeometry(0.3, 1, 0.3), new MeshStandardMaterial({ color: '#8a939a', roughness: 0.6 }), xs.length * 2)
    const o = new Object3D()
    let k = 0
    for (const s of [-1, 1]) {
      for (const x of xs) {
        const u = (x - xa) / (xb - xa)
        // the main cable is the polyline through the CABLE_SEGMENTS capsules
        const f = u * CABLE_SEGMENTS
        const i = Math.min(CABLE_SEGMENTS - 1, Math.floor(f))
        const y1 = cableY(i / CABLE_SEGMENTS) + (cableY((i + 1) / CABLE_SEGMENTS) - cableY(i / CABLE_SEGMENTS)) * (f - i)
        const y0 = B.deckY + B.deckHy
        o.position.set(x, (y0 + y1) / 2, B.z + s * B.cableZ)
        o.scale.set(1, y1 - y0, 1)
        o.updateMatrix()
        m.setMatrixAt(k++, o.matrix)
      }
    }
    m.frustumCulled = false
    return m
  }, [])
  useEffect(
    () => () => {
      mesh.geometry.dispose()
      ;(mesh.material as MeshStandardMaterial).dispose()
    },
    [mesh],
  )
  return <primitive object={mesh} />
}

/** unit gable roof (base 1 x 1, ridge along x, peak 1) */
function gableGeometry(): BufferGeometry {
  const A = [-0.5, 0, -0.5]
  const B = [0.5, 0, -0.5]
  const C = [0.5, 0, 0.5]
  const D = [-0.5, 0, 0.5]
  const R1 = [-0.5, 1, 0]
  const R2 = [0.5, 1, 0]
  return trisGeometry([[A, B, R2], [A, R2, R1], [C, D, R1], [C, R1, R2], [A, D, R1], [B, R2, C]], [0, 0.3, 0], (v) => 0.75 + 0.3 * v[1])
}

/** village: walls with windows and white trim (facade shader), gable roofs with snow, chimneys, the dock; one draw each */
function Village() {
  const built = useMemo(() => {
    const box = new BoxGeometry(1, 1, 1)
    const gable = gableGeometry()
    const wallMat = facadeMaterial(1)
    const roofMat = roofMaterial()
    const flat = new MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true })
    const walls = new InstancedMesh(box, wallMat, HOUSES.length)
    const roofs = new InstancedMesh(gable, roofMat, HOUSES.length)
    const extras = new InstancedMesh(box, flat, HOUSES.length * 2 + 1)
    const o = new Object3D()
    const c = new Color()
    const base = VILLAGE.y - 0.6
    let n = 0
    HOUSES.forEach((h, i) => {
      o.position.set(h.x, base + h.hy, h.z)
      o.rotation.set(0, h.yaw, 0)
      o.scale.set(h.hx * 2, h.hy * 2, h.hz * 2)
      o.updateMatrix()
      walls.setMatrixAt(i, o.matrix)
      walls.setColorAt(i, c.set(WALLS[h.color]))
      // ridge along x (the longer side), 3.6 m peak, 0.6 m eaves
      o.position.set(h.x, base + h.hy * 2, h.z)
      o.scale.set(h.hx * 2 + 1.2, 3.6, h.hz * 2 + 1.2)
      o.updateMatrix()
      roofs.setMatrixAt(i, o.matrix)
      roofs.setColorAt(i, c.set('#4a3d38'))
      // snow on the roof: a thin white slab on the ridge, and a chimney
      const cs = Math.cos(h.yaw)
      const sn = Math.sin(h.yaw)
      const lx = h.hx * 0.4
      o.position.set(h.x + lx * cs, base + h.hy * 2 + 2.2, h.z - lx * sn)
      o.rotation.set(0, h.yaw, 0)
      o.scale.set(1.1, 2.6, 1.1)
      o.updateMatrix()
      extras.setMatrixAt(n, o.matrix)
      extras.setColorAt(n++, c.set('#7a3f32'))
      o.position.set(h.x, base + h.hy * 2 + 3.5, h.z)
      o.scale.set(h.hx * 2 + 0.4, 0.4, 0.7)
      o.updateMatrix()
      extras.setMatrixAt(n, o.matrix)
      extras.setColorAt(n++, c.set('#eef3f6'))
    })
    o.position.set(DOCK.x, DOCK.y - 0.25, DOCK.z)
    o.rotation.set(0, 0, 0)
    o.scale.set(DOCK.hx * 2, 0.5, DOCK.hz * 2)
    o.updateMatrix()
    extras.setMatrixAt(n, o.matrix)
    extras.setColorAt(n++, c.set('#6b4c33'))
    extras.count = n
    const all = [walls, roofs, extras]
    for (const m of all) m.frustumCulled = false
    return { all, geos: [box, gable], mats: [wallMat, roofMat, flat] }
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
    </>
  )
}

function pineGeometry(): BufferGeometry {
  const trunk = new CylinderGeometry(0.25, 0.4, 2, 5)
  const c1 = new ConeGeometry(3.3, 6.5, 6)
  const c2 = new ConeGeometry(2.6, 5.5, 6)
  const c3 = new ConeGeometry(1.8, 4.5, 6)
  const T = (y: number) => new Matrix4().makeTranslation(0, y, 0)
  const out = mergePieces([
    { geo: trunk, color: '#4a3a2b', m: T(1) },
    { geo: c1, color: '#2c4636', m: T(5) },
    { geo: c2, color: '#35563f', m: T(8.2) },
    { geo: c3, color: '#3d6247', m: T(11) },
  ])
  ;[trunk, c1, c2, c3].forEach((g) => g.dispose())
  return out
}

/** pine trees on gentle ground above the waterline (shore strips, ledges, the plateau), plus boulders along the shore; render only */
function Pines() {
  const built = useMemo(() => {
    const r = drng(9001)
    const pts: { x: number; y: number; z: number; s: number; t: number }[] = []
    const rocks: { x: number; y: number; z: number; s: number; t: number }[] = []
    const b = fjord.bounds
    const g = fjord.groundHeightAt
    const inVillage = (px: number, pz: number, pad: number) => px > VILLAGE.x0 - pad && px < VILLAGE.x1 + pad + 4 && pz > VILLAGE.z0 - pad && pz < VILLAGE.z1 + pad
    for (let x = b.minX + 8; x < b.maxX; x += 12) {
      for (let z = b.minZ + 8; z < b.maxZ - 150; z += 12) {
        const px = x + (r() - 0.5) * 11
        const pz = z + (r() - 0.5) * 11
        const h = g(px, pz)
        const q = r()
        if (h < 1.2) continue
        const sl = Math.hypot(g(px + 3, pz) - g(px - 3, pz), g(px, pz + 3) - g(px, pz - 3)) / 6
        if (sl > 1.5 && !(h < 7 && sl < 4)) continue
        if (inVillage(px, pz, 4) && HOUSES.every((hh) => Math.hypot(hh.x - px, hh.z - pz) > 12) === false) continue
        if (inVillage(px, pz, 0) && h < 3) continue
        const p = h < 7 ? 0.7 : h < 30 ? 0.5 : h < 80 ? 0.3 : h < 140 ? 0.12 : 0.03
        if (q > p * (sl < 0.5 ? 1 : sl < 1 ? 0.55 : sl < 1.5 ? 0.3 : 0.35)) continue
        pts.push({ x: px, y: h - 0.3, z: pz, s: 0.6 + r() * 0.9, t: r() })
      }
    }
    // pines clinging to the cliffs, in clumps that thin out with height (rooted a little into the slope)
    for (let x = b.minX + 8; x < b.maxX; x += 6) {
      for (let z = b.minZ + 8; z < b.maxZ - 150; z += 6) {
        const px = x + (r() - 0.5) * 6
        const pz = z + (r() - 0.5) * 6
        const q = r()
        const h = g(px, pz)
        if (h < 6 || h > 120 || inVillage(px, pz, 6)) continue
        if (Math.abs(pz - WATERFALL.z) < WATERFALL.width / 2 + 8 && (px - fjordCentreX(pz)) * WATERFALL.side > 0) continue
        const clump = 0.5 + 0.5 * Math.sin(pz * 0.045 + px * 0.02) * Math.sin(pz * 0.017 + 1.1 + Math.sign(px) * 1.7)
        if (q > clump * clump * 0.75 * (1 - h / 130)) continue
        const s = 0.55 + r() * 0.6
        pts.push({ x: px, y: h - 1.8 * s, z: pz, s, t: r() })
      }
    }
    for (let x = b.minX + 8; x < b.maxX; x += 5) {
      for (let z = b.minZ + 8; z < b.maxZ - 150; z += 5) {
        const px = x + (r() - 0.5) * 4
        const pz = z + (r() - 0.5) * 4
        const h = g(px, pz)
        if (h < 0.9 || h > 3.4 || r() > 0.22 || inVillage(px, pz, 8)) continue
        rocks.push({ x: px, y: h - 0.3, z: pz, s: 0.7 + r() * r() * 2.6, t: r() })
      }
    }
    const pineGeo = pineGeometry()
    const pineMat = new MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true, vertexColors: true })
    const pines = new InstancedMesh(pineGeo, pineMat, Math.max(1, Math.min(pts.length, 4500)))
    const o = new Object3D()
    const c = new Color()
    pts.slice(0, 4500).forEach((p, i) => {
      o.position.set(p.x, p.y, p.z)
      o.rotation.set(0, p.t * 6.28, 0)
      o.scale.set(p.s, p.s * (0.9 + 0.4 * p.t), p.s)
      o.updateMatrix()
      pines.setMatrixAt(i, o.matrix)
      pines.setColorAt(i, c.setRGB(0.85 + 0.3 * p.t, 0.9 + 0.2 * p.t, 0.85 + 0.2 * (1 - p.t)))
    })
    pines.count = Math.min(pts.length, 4500)
    const rockGeo = new IcosahedronGeometry(1, 0)
    const rockMat = new MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true })
    const rk = new InstancedMesh(rockGeo, rockMat, Math.max(1, Math.min(rocks.length, 1600)))
    rocks.slice(0, 1600).forEach((p, i) => {
      o.position.set(p.x, p.y, p.z)
      o.rotation.set(p.t * 3, p.t * 6.28, 0)
      o.scale.set(p.s * 1.3, p.s * 0.8, p.s)
      o.updateMatrix()
      rk.setMatrixAt(i, o.matrix)
      rk.setColorAt(i, c.setRGB(0.3 + 0.14 * p.t, 0.32 + 0.14 * p.t, 0.35 + 0.14 * p.t))
    })
    rk.count = Math.min(rocks.length, 1600)
    pines.frustumCulled = false
    rk.frustumCulled = false
    return { pines, rk, geos: [pineGeo, rockGeo], mats: [pineMat, rockMat] }
  }, [])
  useEffect(
    () => () => {
      built.geos.forEach((g) => g.dispose())
      built.mats.forEach((m) => m.dispose())
      built.pines.dispose()
      built.rk.dispose()
    },
    [built],
  )
  return (
    <>
      <primitive object={built.pines} />
      <primitive object={built.rk} />
    </>
  )
}

function radialTexture(): CanvasTexture {
  const cv = document.createElement('canvas')
  cv.width = cv.height = 64
  const ctx = cv.getContext('2d')!
  const gr = ctx.createRadialGradient(32, 32, 2, 32, 32, 31)
  gr.addColorStop(0, 'rgba(255,255,255,0.9)')
  gr.addColorStop(0.5, 'rgba(235,245,250,0.45)')
  gr.addColorStop(1, 'rgba(235,245,250,0)')
  ctx.fillStyle = gr
  ctx.fillRect(0, 0, 64, 64)
  return new CanvasTexture(cv)
}

/** the waterfall: a ribbon that stays clear of the cliff (never inside it), streaks scrolling down, soft edges, foam and mist at the foot */
function Waterfall() {
  const tex = useRef<CanvasTexture | null>(null)
  const built = useMemo(() => {
    const W = WATERFALL
    const g = fjord.groundHeightAt
    const cx = fjordCentreX(W.z)
    const faceX = (z: number, y: number) => {
      let lo = cx + 20 * W.side
      let hi = cx + 450 * W.side
      for (let i = 0; i < 30; i++) {
        const m = (lo + hi) / 2
        if (g(m, z) < y) lo = m
        else hi = m
      }
      return (lo + hi) / 2
    }
    // outermost (toward the water) face position within +-5 m of this height and across the width, so the ribbon never dips into a bulge
    const clearX = (y: number) => {
      let best = W.side > 0 ? Infinity : -Infinity
      for (let dy = -5; dy <= 5; dy += 2.5) {
        for (let k = 0; k <= 4; k++) {
          const f = faceX(W.z + (k / 4 - 0.5) * W.width, Math.max(0.4, y + dy))
          best = W.side > 0 ? Math.min(best, f) : Math.max(best, f)
        }
      }
      return best
    }
    const rows = Math.ceil(W.top / 4)
    const pos: number[] = []
    const uv: number[] = []
    const idx: number[] = []
    for (let r = 0; r <= rows; r++) {
      const y = 0.4 + (r / rows) * (W.top - 0.4)
      const x = clearX(y) - 1.6 * W.side
      for (const c of [0, 1]) {
        pos.push(x, y, W.z + (c - 0.5) * W.width)
        uv.push(c, (r / rows) * 6)
      }
      if (r < rows) idx.push(r * 2, r * 2 + 1, r * 2 + 2, r * 2 + 1, r * 2 + 3, r * 2 + 2)
    }
    const geo = new BufferGeometry()
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
    geo.setIndex(idx)
    const cv = document.createElement('canvas')
    cv.width = 64
    cv.height = 128
    const ctx = cv.getContext('2d')!
    ctx.fillStyle = '#cfe6f2'
    ctx.fillRect(0, 0, 64, 128)
    for (let i = 0; i < 46; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.35 + 0.6 * hash(i, 3)})`
      ctx.fillRect(hash(i, 1) * 64, hash(i, 2) * 128, 2 + hash(i, 5) * 4, 20 + hash(i, 4) * 70)
    }
    ctx.globalCompositeOperation = 'destination-in'
    const gr = ctx.createLinearGradient(0, 0, 64, 0)
    gr.addColorStop(0, 'rgba(0,0,0,0)')
    gr.addColorStop(0.18, 'rgba(0,0,0,1)')
    gr.addColorStop(0.82, 'rgba(0,0,0,1)')
    gr.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = gr
    ctx.fillRect(0, 0, 64, 128)
    const t = new CanvasTexture(cv)
    t.wrapS = t.wrapT = RepeatWrapping
    tex.current = t
    const mat = new MeshBasicMaterial({ map: t, transparent: true, opacity: 0.85, side: DoubleSide, depthWrite: false })
    const fx = faceX(W.z, 0.5) - 8 * W.side
    const fg = new CircleGeometry(17, 24)
    fg.rotateX(-Math.PI / 2)
    fg.translate(fx, 0.35, W.z)
    const foamMat = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false })
    // mist: two crossed vertical quads with a soft radial fade
    const mistTex = radialTexture()
    const mistMat = new MeshBasicMaterial({ map: mistTex, transparent: true, opacity: 0.7, depthWrite: false, side: DoubleSide })
    const mA = new PlaneGeometry(46, 26)
    mA.translate(fx, 11, W.z)
    const mB = new PlaneGeometry(46, 26)
    mB.rotateY(Math.PI / 2)
    mB.translate(fx, 11, W.z)
    return { geo, mat, fg, foamMat, mA, mB, mistMat, mistTex }
  }, [])
  useFrame((_, dt) => {
    if (tex.current) tex.current.offset.y -= dt * 0.9
  })
  useEffect(
    () => () => {
      built.geo.dispose()
      built.mat.map?.dispose()
      built.mat.dispose()
      built.fg.dispose()
      built.foamMat.dispose()
      built.mA.dispose()
      built.mB.dispose()
      built.mistTex.dispose()
      built.mistMat.dispose()
    },
    [built],
  )
  return (
    <>
      <mesh geometry={built.geo} material={built.mat} frustumCulled={false} renderOrder={5} />
      <mesh geometry={built.fg} material={built.foamMat} frustumCulled={false} renderOrder={5} />
      <mesh geometry={built.mA} material={built.mistMat} frustumCulled={false} renderOrder={6} />
      <mesh geometry={built.mB} material={built.mistMat} frustumCulled={false} renderOrder={6} />
    </>
  )
}

export function FjordScenery() {
  const rock = useMemo(() => rockMaterial(), [])
  useEffect(() => () => rock.dispose(), [rock])
  return (
    <>
      <ColliderMeshes colliders={BRIDGE_COLLIDERS} color="#9aa3aa" roughness={0.55} />
      <Hangers />
      <ColliderMeshes colliders={ARCH_COLLIDERS} material={rock} />
      <Village />
      <Pines />
      <Waterfall />
    </>
  )
}

