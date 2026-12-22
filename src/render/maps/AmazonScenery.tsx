import { useEffect, useMemo } from 'react'
import { Color, CylinderGeometry, IcosahedronGeometry, InstancedMesh, MeshStandardMaterial, Object3D } from 'three'
import { amazonScene } from '../../sim/maps/amazon'
import { ColliderMeshes } from './colliderMeshes'

const GREENS = ['#2d5a28', '#3a7030', '#4d7a2e']
const NEAR_DETAIL_LIMIT = 260

/** Instanced jungle (trunks + canopy blobs, built from the same data as the colliders) + branches and the fallen trunk. */
export function AmazonScenery() {
  const built = useMemo(() => {
    const trees = amazonScene.trees
    const trunkGeo = new CylinderGeometry(0.7, 1, 1, 6)
    trunkGeo.translate(0, 0.5, 0)
    const hi = new IcosahedronGeometry(1, 1)
    const lo = new IcosahedronGeometry(1, 0)
    const trunkMat = new MeshStandardMaterial({ color: '#5a4430', roughness: 1, flatShading: true })
    const leafMat = new MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true })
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
    for (const m of [trunks, canHi, canLo]) m.frustumCulled = false
    return { trunks, canHi, canLo, geos: [trunkGeo, hi, lo], mats: [trunkMat, leafMat] }
  }, [])
  useEffect(
    () => () => {
      built.geos.forEach((g) => g.dispose())
      built.mats.forEach((m) => m.dispose())
      built.trunks.dispose()
      built.canHi.dispose()
      built.canLo.dispose()
    },
    [built],
  )
  return (
    <>
      <primitive object={built.trunks} />
      <primitive object={built.canHi} />
      <primitive object={built.canLo} />
      <ColliderMeshes colliders={amazonScene.structures} color="#5a4430" />
    </>
  )
}
