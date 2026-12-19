import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, DoubleSide, Group, MeshStandardMaterial, Vector3 } from 'three'
import { loop } from '../game/loop'
import { world } from '../sim/world'

const ORANGE: [number, number, number] = [1.0, 0.42, 0.08]
const WHITE: [number, number, number] = [0.95, 0.95, 0.93]

const _p = new Vector3()

/** Placeholder delta kite (about 1.5 m span, orange and white) with a small fluttering tail ribbon. */
function buildKite() {
  // local frame: nose at -Z, right +X, up +Y
  const nose: [number, number, number] = [0, 0.02, -0.75]
  const tipL: [number, number, number] = [-0.75, 0.0, 0.55]
  const tipR: [number, number, number] = [0.75, 0.0, 0.55]
  const rear: [number, number, number] = [0, 0.0, 0.3]
  const kL: [number, number, number] = [-0.18, 0.01, 0.43]
  const kR: [number, number, number] = [0.18, 0.01, 0.43]
  const keelTop: [number, number, number] = [0, 0.3, 0.12]
  const keelBack: [number, number, number] = [0, 0.0, 0.32]
  const keelFront: [number, number, number] = [0, 0.02, -0.4]
  const tris: { v: [number, number, number][]; c: [number, number, number] }[] = [
    { v: [nose, tipL, kL], c: ORANGE },
    { v: [nose, kR, tipR], c: ORANGE },
    { v: [nose, kL, rear], c: WHITE },
    { v: [nose, rear, kR], c: WHITE },
    { v: [keelFront, keelTop, keelBack], c: WHITE },
  ]
  const pos: number[] = []
  const col: number[] = []
  for (const t of tris) {
    for (const v of t.v) {
      pos.push(...v)
      col.push(...t.c)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3))
  g.computeVertexNormals()
  return g
}

const TAIL_SEG = 10
const TAIL_LEN = 1.6
const TAIL_W = 0.07

export function TestKiteMesh() {
  const group = useRef<Group>(null)
  const kiteGeo = useMemo(buildKite, [])
  const mat = useMemo(() => new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.6, metalness: 0.05 }), [])
  const tailMat = useMemo(() => new MeshStandardMaterial({ color: '#ff6a14', side: DoubleSide, roughness: 0.7 }), [])
  const tail = useMemo(() => {
    const g = new BufferGeometry()
    const verts = (TAIL_SEG + 1) * 2
    g.setAttribute('position', new BufferAttribute(new Float32Array(verts * 3), 3))
    const idx: number[] = []
    for (let i = 0; i < TAIL_SEG; i++) {
      const a = i * 2
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
    g.setIndex(idx)
    return g
  }, [])

  useEffect(
    () => () => {
      kiteGeo.dispose()
      mat.dispose()
      tailMat.dispose()
      tail.dispose()
    },
    [kiteGeo, mat, tailMat, tail],
  )

  useFrame(({ clock }) => {
    const g = group.current
    const kite = world.tow.kite
    if (!g) return
    g.visible = kite.active
    if (!kite.active) return
    const a = loop.alpha
    g.position.copy(_p.lerpVectors(kite.prevPos, kite.pos, a))
    g.quaternion.slerpQuaternions(kite.prevQuat, kite.quat, a)
    // tail flutter, stronger with airspeed
    const amp = Math.min(1, kite.airspeed / 15)
    const t = clock.elapsedTime * (6 + kite.airspeed * 0.4)
    const p = tail.getAttribute('position') as BufferAttribute
    for (let i = 0; i <= TAIL_SEG; i++) {
      const s = i / TAIL_SEG
      const z = 0.38 + s * TAIL_LEN * (0.55 + 0.45 * amp)
      const x = Math.sin(t - s * 5) * 0.14 * s * amp
      const y = Math.cos(t * 0.8 - s * 4) * 0.08 * s * amp - 0.02 * s
      p.setXYZ(i * 2, x - TAIL_W * 0.5 * (1 - 0.4 * s), y, z)
      p.setXYZ(i * 2 + 1, x + TAIL_W * 0.5 * (1 - 0.4 * s), y, z)
    }
    p.needsUpdate = true
  })

  return (
    <group ref={group} visible={false}>
      <mesh geometry={kiteGeo} material={mat} castShadow />
      <mesh geometry={tail} material={tailMat} frustumCulled={false} />
    </group>
  )
}
