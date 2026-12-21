import { useEffect, useMemo } from 'react'
import { BoxGeometry, Color, CylinderGeometry, InstancedMesh, MeshStandardMaterial, Object3D } from 'three'
import { veniceParts } from '../../sim/maps/venice'

/** Instanced low-poly scenery built from the same parts as the colliders (what you see is what you hit). */
export function VeniceScenery() {
  const { boxes, cyls, disposables } = useMemo(() => {
    const mat = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true })
    const bp = veniceParts.filter((p) => p.c.kind === 'box')
    const cp = veniceParts.filter((p) => p.c.kind === 'cyl')
    const o = new Object3D()
    const col = new Color()
    const boxGeo = new BoxGeometry(1, 1, 1)
    const cylGeo = new CylinderGeometry(1, 1, 1, 8)
    const boxes = new InstancedMesh(boxGeo, mat, bp.length)
    bp.forEach((p, i) => {
      const c = p.c
      if (c.kind !== 'box') return
      o.position.set(c.cx, c.cy, c.cz)
      o.rotation.set(0, c.yaw, 0)
      o.scale.set(2 * c.hx, 2 * c.hy, 2 * c.hz)
      o.updateMatrix()
      boxes.setMatrixAt(i, o.matrix)
      boxes.setColorAt(i, col.set(p.color))
    })
    const cyls = new InstancedMesh(cylGeo, mat, cp.length)
    cp.forEach((p, i) => {
      const c = p.c
      if (c.kind !== 'cyl') return
      o.position.set(c.x, (c.y0 + c.y1) / 2, c.z)
      o.rotation.set(0, 0, 0)
      o.scale.set(c.r, c.y1 - c.y0, c.r)
      o.updateMatrix()
      cyls.setMatrixAt(i, o.matrix)
      cyls.setColorAt(i, col.set(p.color))
    })
    boxes.frustumCulled = false
    cyls.frustumCulled = false
    return { boxes, cyls, disposables: [mat, boxGeo, cylGeo] }
  }, [])
  useEffect(
    () => () => {
      disposables.forEach((d) => d.dispose())
      boxes.dispose()
      cyls.dispose()
    },
    [boxes, cyls, disposables],
  )
  return (
    <>
      <primitive object={boxes} />
      <primitive object={cyls} />
    </>
  )
}
