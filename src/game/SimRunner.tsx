import { useFrame } from '@react-three/fiber'
import { config } from './config'
import { applyBoatControls } from './controls'
import { input } from './input'
import { loop } from './loop'
import { useGame } from './store'
import { world } from '../sim/world'

/** The single driver of the simulation: fixed-step loop + global hotkeys. Priority -1 runs before render-side frames. */
export function SimRunner() {
  useFrame((_, delta) => {
    if (input.consumePressed('KeyP')) loop.togglePause()
    if (input.consumePressed('KeyR')) world.reset()
    if (input.consumePressed('KeyG')) world.rider.toggleFold()
    if (input.consumePressed('KeyH')) world.rider.togglePose()
    if (input.consumePressed('KeyC')) useGame.getState().cycleCamera()
    if (input.consumePressed('Backquote')) config.debug.showLeva = !config.debug.showLeva
    const n = loop.advance(delta, (dt) => {
      applyBoatControls(world.towboat)
      world.step(dt)
      input.endStep() // edges are visible to exactly one sim step
    })
    // No step ran because the sim is paused: drop edges so they do not fire on resume.
    if (n === 0 && (loop.paused || config.debug.paused)) input.endStep()
    input.endFrame()
  }, -1)
  return null
}
