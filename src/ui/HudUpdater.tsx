import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { config } from '../game/config'
import { useHud } from '../game/store'
import { world } from '../sim/world'

/** Pushes HUD values into the zustand store at ~10 Hz. */
export function HudUpdater() {
  const acc = useRef({ t: 0, frames: 0 })
  useFrame((_, delta) => {
    const a = acc.current
    a.t += delta
    a.frames++
    if (a.t >= 0.1) {
      useHud.getState().set({
        fps: Math.round(a.frames / a.t),
        simTime: world.time,
        seaState: config.waves.seaState,
        paused: config.debug.paused,
      })
      a.t = 0
      a.frames = 0
    }
  })
  return null
}
