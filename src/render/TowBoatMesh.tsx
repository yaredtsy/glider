import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferGeometry, CatmullRomCurve3, Color, Float32BufferAttribute, TubeGeometry, Vector3, type Group } from 'three'
import { config } from '../game/config'
import { world } from '../sim/world'
import { useBodyTransform } from './useBodyTransform'

const RED = '#e0524a'
const HALF_L = 1.6
const WIDEST = 0.65 // fraction of the length back from the bow
const HALF_W = 0.6

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

interface Profile {
  w: number // chine half-width
  gw: number // gunwale half-width
  D: number // keel y
  cy: number // chine y
  ey: number // gunwale y
  crown: number // deck crown height
}

/** Cross-section parameters at local z (-1.6 bow ... +1.6 stern). Dimensions match the physics hull (3.2 x 1.2 x ~0.9). */
function profile(z: number): Profile {
  const t = clamp01((z + HALF_L) / (2 * HALF_L))
  let w: number
  if (t < WIDEST) {
    const f = t / WIDEST
    w = HALF_W * Math.pow(1 - Math.pow(1 - f, 2.2), 0.55) // pointed but rounded bow
  } else {
    w = HALF_W * (1 - 0.12 * Math.pow((t - WIDEST) / (1 - WIDEST), 1.5)) // squared-off transom
  }
  const D = -0.3 + 0.24 * Math.pow(clamp01((0.35 - t) / 0.35), 2) // keel rises toward the bow
  const cy = D + 0.1 * Math.min(1, w / HALF_W) // shallow V-bottom
  const ey = 0.48 + 0.06 * (1 - t) * (1 - t) // slight sheer
  return { w, gw: w * 0.93, D, cy, ey, crown: 0.07 * (0.4 + 0.6 * Math.min(1, w / HALF_W)) }
}

const STATIONS = 40
const stationZ = (i: number) => -HALF_L + (2 * HALF_L * i) / (STATIONS - 1)

/** Red glossy deck/sides, darker lower band and bottom, via vertex colors. */
function buildHull(): BufferGeometry {
  const pos: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const cRed = new Color(RED)
  const cBand = new Color('#8a2f2d')
  const cBottom = new Color('#3b3436')
  const cTransom = new Color('#2a2d31')

  /** pts[i][j] with per-vertex colors; winding is flipped so faces point away from the hull axis. */
  const addGrid = (pts: Vector3[][], colors: Color[][]) => {
    const base = pos.length / 3
    const nJ = pts[0].length
    for (let i = 0; i < pts.length; i++)
      for (let j = 0; j < nJ; j++) {
        pos.push(pts[i][j].x, pts[i][j].y, pts[i][j].z)
        const c = colors[i][j]
        col.push(c.r, c.g, c.b)
      }
    const mi = Math.floor(pts.length * 0.6)
    const a = pts[mi][0]
    const b = pts[mi + 1][0]
    const c = pts[mi + 1][1]
    const n = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a))
    const out = new Vector3(a.x, a.y - 0.1, 0)
    const flip = n.dot(out) < 0
    for (let i = 0; i < pts.length - 1; i++)
      for (let j = 0; j < nJ - 1; j++) {
        const q0 = base + i * nJ + j
        const q1 = base + (i + 1) * nJ + j
        const q2 = base + (i + 1) * nJ + j + 1
        const q3 = base + i * nJ + j + 1
        if (flip) idx.push(q0, q2, q1, q0, q3, q2)
        else idx.push(q0, q1, q2, q0, q2, q3)
      }
  }

  const bottom: Vector3[][] = []
  const bottomC: Color[][] = []
  const deck: Vector3[][] = []
  const deckC: Color[][] = []
  const sideRows = [0, 0.38, 0.42, 1]
  const sides: Vector3[][][] = [[], []]
  const sidesC: Color[][][] = [[], []]
  for (let i = 0; i < STATIONS; i++) {
    const z = stationZ(i)
    const p = profile(z)
    const mid = (p.D + p.cy) / 2
    bottom.push([new Vector3(-p.w, p.cy, z), new Vector3(-p.w * 0.5, mid, z), new Vector3(0, p.D, z), new Vector3(p.w * 0.5, mid, z), new Vector3(p.w, p.cy, z)])
    bottomC.push(Array(5).fill(cBottom))
    const dk = [-p.gw, -p.gw * 0.5, 0, p.gw * 0.5, p.gw]
    const dy = [p.ey, p.ey + p.crown * 0.75, p.ey + p.crown, p.ey + p.crown * 0.75, p.ey]
    deck.push(dk.map((x, k) => new Vector3(x, dy[k], z)))
    deckC.push(Array(5).fill(cRed))
    for (let sd = 0; sd < 2; sd++) {
      const sg = sd === 0 ? -1 : 1
      sides[sd].push(sideRows.map((u) => new Vector3(sg * (p.w + (p.gw - p.w) * u), p.cy + (p.ey - p.cy) * u, z)))
      sidesC[sd].push(sideRows.map((u) => (u < 0.4 ? cBand : cRed)))
    }
  }
  addGrid(bottom, bottomC)
  addGrid(deck, deckC)
  addGrid(sides[0], sidesC[0])
  addGrid(sides[1], sidesC[1])

  // flat transom cap at the stern (the standing plate attaches here)
  const ps = profile(HALF_L)
  const zs = HALF_L
  const outline = [
    ...bottom[STATIONS - 1],
    new Vector3(ps.gw, ps.ey, zs),
    new Vector3(ps.gw * 0.5, ps.ey + ps.crown * 0.75, zs),
    new Vector3(0, ps.ey + ps.crown, zs),
    new Vector3(-ps.gw * 0.5, ps.ey + ps.crown * 0.75, zs),
    new Vector3(-ps.gw, ps.ey, zs),
  ]
  const capBase = pos.length / 3
  const center = new Vector3(0, 0.1, zs)
  pos.push(center.x, center.y, center.z)
  col.push(cTransom.r, cTransom.g, cTransom.b)
  for (const o of outline) {
    pos.push(o.x, o.y, o.z)
    col.push(cTransom.r, cTransom.g, cTransom.b)
  }
  for (let k = 0; k < outline.length; k++) {
    const a = capBase + 1 + k
    const b = capBase + 1 + ((k + 1) % outline.length)
    // want +Z facing: choose winding by cross product of the first triangle
    const o0 = outline[k]
    const o1 = outline[(k + 1) % outline.length]
    const nz = (o0.x - center.x) * (o1.y - center.y) - (o0.y - center.y) * (o1.x - center.x)
    if (nz > 0) idx.push(capBase, a, b)
    else idx.push(capBase, b, a)
  }

  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** Deck surface height at z on the center line. */
const deckAt = (z: number) => {
  const p = profile(z)
  return p.ey + p.crown
}

/** Trim tubes along the gunwale (deck/side edge) and the chine, one per side. */
function buildTrim(kind: 'gunwale' | 'chine', side: -1 | 1): BufferGeometry {
  const pts: Vector3[] = []
  for (let i = 1; i < STATIONS; i += 2) {
    const z = stationZ(i)
    const p = profile(z)
    pts.push(kind === 'gunwale' ? new Vector3(side * p.gw, p.ey, z) : new Vector3(side * p.w * 1.005, p.cy, z))
  }
  return new TubeGeometry(new CatmullRomCurve3(pts), 60, kind === 'gunwale' ? 0.022 : 0.018, 6, false)
}

/** Placeholder tow boat built from primitives. Purely visual: the physics never reads this. */
export function TowBoatMesh() {
  const group = useRef<Group>(null)
  const nozzle = useRef<Group>(null)
  const hull = useMemo(buildHull, [])
  const trims = useMemo(
    () => [
      { g: buildTrim('gunwale', -1), color: '#7a2624' },
      { g: buildTrim('gunwale', 1), color: '#7a2624' },
      { g: buildTrim('chine', -1), color: '#4a4f55' },
      { g: buildTrim('chine', 1), color: '#4a4f55' },
    ],
    [],
  )
  useEffect(
    () => () => {
      hull.dispose()
      trims.forEach((t) => t.g.dispose())
    },
    [hull, trims],
  )
  useBodyTransform(group, world.towboat.body)

  useFrame(() => {
    const n = nozzle.current
    if (n) n.rotation.y = world.towboat.steer * ((config.towboat.nozzleMaxAngleDeg * Math.PI) / 180)
  })

  const tb = world.towboat
  const wp = tb.winchPoint
  const np = tb.nozzlePoint

  return (
    <group ref={group}>
      {/* hull */}
      <mesh geometry={hull} castShadow>
        <meshPhysicalMaterial vertexColors roughness={0.4} metalness={0.05} clearcoat={0.5} clearcoatRoughness={0.3} />
      </mesh>
      {trims.map((t, i) => (
        <mesh key={i} geometry={t.g}>
          <meshStandardMaterial color={t.color} roughness={0.45} metalness={0.2} />
        </mesh>
      ))}

      {/* low dark sensor blister near the bow */}
      <mesh position={[0, deckAt(-0.85) - 0.01, -0.85]} scale={[0.17, 0.075, 0.26]}>
        <sphereGeometry args={[1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshPhysicalMaterial color="#0f151b" roughness={0.12} metalness={0.5} clearcoat={1} />
      </mesh>
      <mesh position={[0, deckAt(-0.85) + 0.035, -1.06]}>
        <sphereGeometry args={[0.028, 10, 8]} />
        <meshStandardMaterial color="#5ec8ff" emissive="#2aa8ff" emissiveIntensity={1.2} />
      </mesh>

      {/* standing plate off the stern, with two struts to the hull */}
      <mesh position={[0, -0.04, 2.0]}>
        <boxGeometry args={[1.0, 0.08, 0.95]} />
        <meshStandardMaterial color="#3a3f45" roughness={0.85} metalness={0.2} />
      </mesh>
      {[-0.38, 0.38].map((x) => (
        <mesh key={x} position={[x, -0.1, 1.55]}>
          <boxGeometry args={[0.14, 0.12, 0.5]} />
          <meshStandardMaterial color="#2a2d31" roughness={0.7} metalness={0.3} />
        </mesh>
      ))}
      {[0.1, 0.25, 0.4].map((z) => (
        <mesh key={z} position={[0, 0.003, 1.55 + z * 2.2]}>
          <boxGeometry args={[0.9, 0.012, 0.05]} />
          <meshStandardMaterial color="#1f2226" roughness={0.9} />
        </mesh>
      ))}

      {/* winch dome + cable guide ring */}
      <mesh position={[0, deckAt(0.9) - 0.05, 0.9]}>
        <sphereGeometry args={[0.34, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color="#4a525c" roughness={0.5} metalness={0.35} />
      </mesh>
      <mesh position={[wp.x, wp.y + 0.07, wp.z + 0.04]}>
        <torusGeometry args={[0.1, 0.022, 8, 20]} />
        <meshStandardMaterial color="#9aa0a6" roughness={0.35} metalness={0.8} />
      </mesh>
      <mesh position={[0, wp.y + 0.03, wp.z - 0.1]} rotation={[0.9, 0, 0]}>
        <boxGeometry args={[0.16, 0.05, 0.3]} />
        <meshStandardMaterial color="#4a525c" roughness={0.5} metalness={0.35} />
      </mesh>

      {/* water-jet nozzle: yaw follows the smoothed steer */}
      <group ref={nozzle} position={[np.x, np.y, np.z - 0.05]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.12]}>
          <cylinderGeometry args={[0.1, 0.15, 0.3, 16]} />
          <meshStandardMaterial color="#454c56" roughness={0.45} metalness={0.4} />
        </mesh>
      </group>

      {/* nav lights: port (red) and starboard (green) */}
      <mesh position={[-profile(-1.0).gw, profile(-1.0).ey + 0.02, -1.0]}>
        <sphereGeometry args={[0.05, 10, 8]} />
        <meshStandardMaterial color="#ff2a2a" emissive="#ff1a1a" emissiveIntensity={2.2} />
      </mesh>
      <mesh position={[profile(-1.0).gw, profile(-1.0).ey + 0.02, -1.0]}>
        <sphereGeometry args={[0.05, 10, 8]} />
        <meshStandardMaterial color="#27ff6a" emissive="#12ff55" emissiveIntensity={2.2} />
      </mesh>
    </group>
  )
}
