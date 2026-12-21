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
      const flight = world.tow.glider.active ? world.tow.glider : world.tow.kite.active ? world.tow.kite : null
      useHud.getState().set({
        fps: Math.round(a.frames / a.t),
        simTime: world.time,
        seaState: config.waves.seaState,
        paused: config.debug.paused,
        speedKmh: Math.round(Math.abs(world.towboat.forwardSpeed) * 3.6),
        throttle: Math.round(world.towboat.throttle * 100) / 100,
        steer: Math.round(world.towboat.steer * 100) / 100,
        planing: world.towboat.planing > 0.5,
        boatDepth: Math.round(Math.max(world.towboat.depth, 0) * 10) / 10,
        ballastPct: Math.round(world.towboat.ballast * 100),
        wingFold: Math.round(world.rider.fold * 100) / 100,
        towMode: world.tow.mode,
        ropeLength: Math.round(world.tow.rope.L * 10) / 10,
        ropeTarget: Math.round(world.tow.rope.targetLength * 10) / 10,
        reelState: world.tow.rope.reelState,
        tension: Math.round(Math.max(world.tow.rope.tensionA, world.tow.rope.tensionB)),
        maxTension: config.rope.maxTension,
        kiteAltitude: Math.round(world.tow.kite.altitude * 10) / 10,
        kiteAirspeedKmh: Math.round(world.tow.kite.airspeed * 3.6),
        gameState: world.game.state,
        prompt: world.game.prompt,
        lowSpeed: world.tow.glider.active && world.tow.glider.lowSpeed,
        lowTow: world.game.lowTow,
        splashdown: world.game.splashdown,
        winchKey: world.tow.winchCmd,
        ropeMax: config.rope.maxLength,
        flying: flight !== null,
        flightAlt: flight ? Math.round(flight.altitude * 10) / 10 : 0,
        flightSpeedKmh: flight ? Math.round(flight.airspeed * 3.6) : 0,
        vsi: flight ? Math.round((flight === world.tow.glider ? world.tow.glider.climb : world.tow.kite.vel.y) * 10) / 10 : 0,
        stallWarn: world.tow.glider.active && world.tow.glider.stallWarn,
        stalled: world.tow.glider.active && world.tow.glider.stalled,
        crashReason: world.game.state === 'CRASHED' ? world.tow.glider.crashReason : '',
      })
      a.t = 0
      a.frames = 0
    }
  })
  return null
}
