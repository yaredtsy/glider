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
        speedKmh: Math.round(Math.abs(world.towboat.forwardSpeed) * 3.6),
        throttle: Math.round(world.towboat.throttle * 100) / 100,
        steer: Math.round(world.towboat.steer * 100) / 100,
        planing: world.towboat.planing > 0.5,
        wingFold: Math.round(world.rider.fold * 100) / 100,
      })
      a.t = 0
      a.frames = 0
    }
  })
  return null
}
