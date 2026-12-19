import { useRef } from 'react'
import type { Group } from 'three'
import { world, type Buoy } from '../sim/world'
import { useBodyTransform } from './useBodyTransform'

function BuoyMesh({ buoy }: { buoy: Buoy }) {
  const ref = useRef<Group>(null)
  useBodyTransform(ref, buoy.body)
  return (
    <group ref={ref}>
      <mesh position={[0, -0.12, 0]}>
        <cylinderGeometry args={[0.32, 0.36, 0.66, 14]} />
        <meshStandardMaterial color="#ff7a1a" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.0, 0]}>
        <cylinderGeometry args={[0.335, 0.335, 0.14, 14]} />
        <meshStandardMaterial color="#f4f4f0" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.3, 0]}>
        <coneGeometry args={[0.32, 0.22, 14]} />
        <meshStandardMaterial color="#ff7a1a" roughness={0.5} />
      </mesh>
      {buoy.hasFlag && (
        <>
          <mesh position={[0, 0.95, 0]}>
            <cylinderGeometry args={[0.018, 0.018, 1.3, 6]} />
            <meshStandardMaterial color="#d8d8d8" />
          </mesh>
          <mesh position={[0.2, 1.4, 0]}>
            <boxGeometry args={[0.4, 0.24, 0.015]} />
            <meshStandardMaterial color="#ffd23a" side={2} />
          </mesh>
        </>
      )}
    </group>
  )
}

export function Buoys() {
  return (
    <>
      {world.buoys.map((b, i) => (
        <BuoyMesh key={i} buoy={b} />
      ))}
    </>
  )
}
