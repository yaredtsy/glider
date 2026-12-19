import { world } from '../sim/world'

/** Big low-poly static islands/rocks far from the start, for orientation. No physics. */
export function Landmarks() {
  return (
    <>
      {world.landmarks.map((l, i) => (
        <group key={i} position={[l.x, 0, l.z]} rotation={[0, l.seed * 6.28, 0]}>
          {l.kind === 'cone' ? (
            <>
              <mesh position={[0, l.height * 0.4, 0]}>
                <coneGeometry args={[l.radius, l.height, 7, 1]} />
                <meshStandardMaterial color="#5e6b58" roughness={1} flatShading />
              </mesh>
              <mesh position={[0, 0.5, 0]}>
                <cylinderGeometry args={[l.radius * 1.25, l.radius * 1.4, 3, 9]} />
                <meshStandardMaterial color="#d9c89a" roughness={1} flatShading />
              </mesh>
            </>
          ) : (
            <mesh position={[0, l.height * 0.25, 0]} scale={[l.radius, l.height * 0.8, l.radius * (0.8 + l.seed * 0.4)]}>
              <dodecahedronGeometry args={[1, 0]} />
              <meshStandardMaterial color="#6f6a64" roughness={1} flatShading />
            </mesh>
          )}
        </group>
      ))}
    </>
  )
}
