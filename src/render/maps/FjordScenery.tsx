import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  ConeGeometry,
  DoubleSide,
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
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

function Village() {
  return (
    <group>
      {HOUSES.map((h, i) => {
        const base = VILLAGE.y - 0.6
        return (
          <group key={i} position={[h.x, base, h.z]} rotation={[0, h.yaw, 0]}>
            <mesh position={[0, h.hy, 0]}>
              <boxGeometry args={[h.hx * 2, h.hy * 2, h.hz * 2]} />
              <meshStandardMaterial color={WALLS[h.color]} roughness={0.9} flatShading />
            </mesh>
            {/* gable roof: a 4-sided pyramid squashed into a ridge */}
            <mesh position={[0, h.hy * 2 + 2.2, 0]} rotation={[0, Math.PI / 4, 0]} scale={[1, 1, h.hz / h.hx]}>
              <coneGeometry args={[h.hx * 1.5, 4.4, 4]} />
              <meshStandardMaterial color="#3b3633" roughness={1} flatShading />
            </mesh>
          </group>
        )
      })}
      <mesh position={[DOCK.x, DOCK.y - 0.25, DOCK.z]}>
        <boxGeometry args={[DOCK.hx * 2, 0.5, DOCK.hz * 2]} />
        <meshStandardMaterial color="#6b4c33" roughness={1} flatShading />
      </mesh>
    </group>
  )
}

/** pine trees: two stacked instanced cones per tree, placed on gentle ground above the waterline */
function Pines() {
  const meshes = useMemo(() => {
    const pts: { x: number; y: number; z: number; s: number }[] = []
    const b = fjord.bounds
    const g = fjord.groundHeightAt
    for (let x = b.minX + 10; x < b.maxX; x += 22) {
      for (let z = b.minZ + 10; z < b.maxZ - 150; z += 22) {
        const px = x + (hash(x, z) - 0.5) * 18
        const pz = z + (hash(z, x) - 0.5) * 18
        const h = g(px, pz)
        if (h < 1.2) continue
        const sl = Math.hypot(g(px + 3, pz) - g(px - 3, pz), g(px, pz + 3) - g(px, pz - 3)) / 6
        if (sl > 0.55) continue
        const inVillage = px > VILLAGE.x0 - 4 && px < VILLAGE.x1 + 6 && pz > VILLAGE.z0 - 4 && pz < VILLAGE.z1 + 4
        if (inVillage && HOUSES.every((hh) => Math.hypot(hh.x - px, hh.z - pz) > 12) === false) continue
        if (hash(px, pz) > (h < 40 ? 0.6 : 0.12)) continue
        pts.push({ x: px, y: h, z: pz, s: 0.7 + hash(pz, px) * 0.8 })
      }
    }
    const lower = new InstancedMesh(new ConeGeometry(3.2, 7, 7), new MeshStandardMaterial({ color: '#2f4a38', roughness: 1, flatShading: true }), pts.length)
    const upper = new InstancedMesh(new ConeGeometry(2.3, 6, 7), new MeshStandardMaterial({ color: '#385a43', roughness: 1, flatShading: true }), pts.length)
    const o = new Object3D()
    pts.forEach((p, i) => {
      o.position.set(p.x, p.y + 3.5 * p.s, p.z)
      o.scale.setScalar(p.s)
      o.updateMatrix()
      lower.setMatrixAt(i, o.matrix)
      o.position.y = p.y + 7.5 * p.s
      o.updateMatrix()
      upper.setMatrixAt(i, o.matrix)
    })
    lower.frustumCulled = false
    upper.frustumCulled = false
    return [lower, upper]
  }, [])
  useEffect(
    () => () =>
      meshes.forEach((m) => {
        m.geometry.dispose()
        ;(m.material as MeshStandardMaterial).dispose()
      }),
    [meshes],
  )
  return (
    <>
      {meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </>
  )
}

/** the waterfall: a ribbon hugging the cliff face (found from the height field), a scrolling streak texture, a foam patch */
function Waterfall() {
  const tex = useRef<CanvasTexture | null>(null)
  const { geometry, material, foam, foamMat } = useMemo(() => {
    const W = WATERFALL
    const g = fjord.groundHeightAt
    const cx = fjordCentreX(W.z)
    const faceX = (z: number, y: number) => {
      let lo = cx + 40 * W.side
      let hi = cx + 400 * W.side
      for (let i = 0; i < 28; i++) {
        const m = (lo + hi) / 2
        if (g(m, z) < y) lo = m
        else hi = m
      }
      return (lo + hi) / 2
    }
    const rows = Math.ceil(W.top / 8)
    const pos: number[] = []
    const uv: number[] = []
    const idx: number[] = []
    for (let r = 0; r <= rows; r++) {
      const y = 0.4 + (r / rows) * (W.top - 0.4)
      for (const c of [0, 1]) {
        const z = W.z + (c - 0.5) * W.width
        pos.push(faceX(z, y) - 3 * W.side, y, z)
        uv.push(c, r / rows * 6)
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
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.4 + 0.6 * hash(i, 3)})`
      ctx.fillRect(hash(i, 1) * 64, hash(i, 2) * 128, 2 + hash(i, 5) * 4, 20 + hash(i, 4) * 60)
    }
    const t = new CanvasTexture(cv)
    t.wrapS = t.wrapT = RepeatWrapping
    tex.current = t
    const mat = new MeshBasicMaterial({ map: t, transparent: true, opacity: 0.8, side: DoubleSide, depthWrite: false })
    const fg = new CircleGeometry(15, 20)
    fg.rotateX(-Math.PI / 2)
    fg.translate(faceX(W.z, 0.5) - 8 * W.side, 0.35, W.z)
    return { geometry: geo, material: mat, foam: fg, foamMat: new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false }) }
  }, [])
  useFrame((_, dt) => {
    if (tex.current) tex.current.offset.y -= dt * 0.9
  })
  useEffect(
    () => () => {
      geometry.dispose()
      material.map?.dispose()
      material.dispose()
      foam.dispose()
      foamMat.dispose()
    },
    [geometry, material, foam, foamMat],
  )
  return (
    <>
      <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />
      <mesh geometry={foam} material={foamMat} frustumCulled={false} renderOrder={5} />
    </>
  )
}

export function FjordScenery() {
  return (
    <>
      <ColliderMeshes colliders={BRIDGE_COLLIDERS} color="#9aa3aa" roughness={0.55} />
      <Hangers />
      <ColliderMeshes colliders={ARCH_COLLIDERS} color="#767b80" />
      <Village />
      <Pines />
      <Waterfall />
    </>
  )
}

