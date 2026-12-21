import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, Group, MeshStandardMaterial } from 'three'
import { world } from '../../sim/world'
import type { Gate } from '../../sim/maps/types'

const T = 0.7 // frame bar thickness (m)
const UNIT = new BoxGeometry(1, 1, 1)

type State = 'next' | 'passed' | 'later'
const BASE: Record<Gate['kind'], string> = { fly: '#ffffff', boat: '#ffffff', dive: '#7fb2ff' }
const NEXT = '#ffb12e'
const PASSED = '#3fbf6a'

/**
 * The hoops of `world.map.gates`: a thin bright frame each (no collision). The next gate pulses orange-yellow, passed
 * gates are dim green, later ones dim white (dive gates dim blue). Colours are updated per frame from `world.gates`.
 */
export function Gates() {
  const gates = world.map.gates
  const mats = useMemo(() => gates.map(() => new MeshStandardMaterial({ roughness: 0.5, emissive: '#000', transparent: true })), [gates])
  const last = useRef<number[]>([])
  useFrame(({ clock }) => {
    const next = world.gates.next
    const pulse = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 5)
    for (let i = 0; i < gates.length; i++) {
      const state: State = i < next ? 'passed' : i === next && !world.gates.finished ? 'next' : 'later'
      const m = mats[i]
      if (state === 'next') {
        m.color.set(NEXT)
        m.emissive.set(NEXT)
        m.emissiveIntensity = 0.8 + 1.4 * pulse
        m.opacity = 1
      } else if (last.current[i] !== (state === 'passed' ? 1 : 2)) {
        const c = state === 'passed' ? PASSED : BASE[gates[i].kind]
        m.color.set(c)
        m.emissive.set(c)
        m.emissiveIntensity = state === 'passed' ? 0.25 : 0.2
        m.opacity = 0.7
      }
      last.current[i] = state === 'next' ? 0 : state === 'passed' ? 1 : 2
    }
  })
  return (
    <>
      {gates.map((g, i) => (
        <GateFrame key={i} g={g} mat={mats[i]} />
      ))}
    </>
  )
}

function GateFrame({ g, mat }: { g: Gate; mat: MeshStandardMaterial }) {
  const ref = useRef<Group>(null)
  const t = g.w > 40 ? T * 1.6 : T
  const hw = g.w / 2
  const hh = g.h / 2
  return (
    <group ref={ref} position={[g.x, g.y, g.z]} rotation={[0, g.yaw, 0]}>
      <mesh geometry={UNIT} material={mat} position={[0, hh, 0]} scale={[g.w + t, t, t]} />
      <mesh geometry={UNIT} material={mat} position={[0, -hh, 0]} scale={[g.w + t, t, t]} />
      <mesh geometry={UNIT} material={mat} position={[-hw, 0, 0]} scale={[t, g.h, t]} />
      <mesh geometry={UNIT} material={mat} position={[hw, 0, 0]} scale={[t, g.h, t]} />
    </group>
  )
}
