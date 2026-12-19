import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Vector3, type Group } from 'three'
import { world } from '../sim/world'
import { buildRider } from './riderModel'
import { riderView } from './riderView'
import { useBodyTransform } from './useBodyTransform'

const _fwd = new Vector3()

/**
 * The rider (with the glider on the back) standing on the tow boat's plate. The outer group follows the
 * boat's interpolated transform; the inner group is offset to the plate stand point (boat local).
 */
export function RiderGliderRig() {
  const boatRef = useRef<Group>(null)
  const rig = useMemo(() => buildRider(), [])
  useBodyTransform(boatRef, world.towboat.body)

  useFrame(() => {
    rig.update(world.rider)
    // anchors for the inspect camera (matrices are current: the boat transform was set just above)
    rig.chest.updateWorldMatrix(true, false)
    riderView.chest.setFromMatrixPosition(rig.chest.matrixWorld)
    rig.root.getWorldDirection(_fwd) // +Z of the rider (backwards)
    const n = Math.hypot(_fwd.x, _fwd.z) || 1
    riderView.fx = -_fwd.x / n
    riderView.fz = -_fwd.z / n
  })

  return (
    <group ref={boatRef}>
      <group position={world.towboat.plateStandPoint}>
        <primitive object={rig.root} />
      </group>
    </group>
  )
}
