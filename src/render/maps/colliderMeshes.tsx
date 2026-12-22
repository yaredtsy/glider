import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  Group,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three'
import { config } from '../../game/config'
import { world } from '../../sim/world'
import type { Collider } from '../../sim/maps/types'

const UP = new Vector3(0, 1, 0)
const _d = new Vector3()

/**
 * A mesh with exactly the shape and pose of a collider (so what you see is what you hit). The caller owns the material;
 * the geometry belongs to the mesh (call `geometry.dispose()` when done, or use `<ColliderMeshes>`).
 */
export function colliderMesh(c: Collider, material: Material): Mesh {
  let geo: BufferGeometry
  const m = new Mesh()
  switch (c.kind) {
    case 'box':
      geo = new BoxGeometry(2 * c.hx, 2 * c.hy, 2 * c.hz)
      m.position.set(c.cx, c.cy, c.cz)
      m.rotation.y = c.yaw
      break
    case 'cyl':
      geo = new CylinderGeometry(c.r, c.r, c.y1 - c.y0, 14)
      m.position.set(c.x, (c.y0 + c.y1) / 2, c.z)
      break
    case 'capsule': {
      _d.set(c.bx - c.ax, c.by - c.ay, c.bz - c.az)
      const len = _d.length()
      geo = new CapsuleGeometry(c.r, len, 4, 10)
      m.position.set((c.ax + c.bx) / 2, (c.ay + c.by) / 2, (c.az + c.bz) / 2)
      if (len > 1e-6) m.quaternion.copy(new Quaternion().setFromUnitVectors(UP, _d.multiplyScalar(1 / len)))
      break
    }
  }
  m.geometry = geo
  m.material = material
  return m
}

/** Renders every collider as a solid mesh with one colour (placeholder scenery: bridges, piers, towers, trunks). */
export function ColliderMeshes({ colliders, color = '#b9a58a', roughness = 0.9, material }: { colliders: Collider[]; color?: string; roughness?: number; material?: Material }) {
  const group = useMemo(() => {
    const g = new Group()
    const mat = material ?? new MeshStandardMaterial({ color, roughness, flatShading: true })
    for (const c of colliders) g.add(colliderMesh(c, mat))
    g.userData.mat = material ? null : mat
    return g
  }, [colliders, color, roughness, material])
  useEffect(
    () => () => {
      group.children.forEach((o) => (o as Mesh).geometry.dispose())
      ;(group.userData.mat as Material | null)?.dispose()
    },
    [group],
  )
  return <primitive object={group} />
}

/** Debug overlay (leva Debug > showColliders): the active map's colliders as wireframes. */
export function ColliderWireframes() {
  const ref = useRef<Group>(null)
  const group = useMemo(() => {
    const g = new Group()
    const mat = new MeshBasicMaterial({ color: '#ff3df2', wireframe: true, depthTest: false, transparent: true, fog: false })
    for (const c of world.map.colliders) {
      const m = colliderMesh(c, mat)
      m.renderOrder = 999
      g.add(m)
    }
    g.userData.mat = mat
    g.visible = false
    return g
  }, [])
  useEffect(
    () => () => {
      group.children.forEach((o) => (o as Mesh).geometry.dispose())
      ;(group.userData.mat as Material).dispose()
    },
    [group],
  )
  useFrame(() => {
    if (ref.current) ref.current.visible = config.debug.showColliders
  })
  return <primitive ref={ref} object={group} />
}
