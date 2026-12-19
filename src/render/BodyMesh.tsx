import { useRef } from 'react'
import type { Mesh } from 'three'
import type { RigidBody } from '../sim/rigidBody'
import { useBodyTransform } from './useBodyTransform'

interface Props {
  body: RigidBody
  size: [number, number, number]
  color: string
}

/** Generic box mesh that follows a RigidBody with render interpolation. */
export function BodyMesh({ body, size, color }: Props) {
  const ref = useRef<Mesh>(null)
  useBodyTransform(ref, body)
  return (
    <mesh ref={ref}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={0.55} metalness={0.1} />
    </mesh>
  )
}
