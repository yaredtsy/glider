import { useFrame } from '@react-three/fiber'
import { config } from './config'
import { input } from './input'
import { loop } from './loop'
import { world } from '../sim/world'

/** The single driver of the simulation: fixed-step loop + global hotkeys. Priority -1 runs before render-side frames. */
export function SimRunner() {
  useFrame((_, delta) => {
    if (input.wasPressed('KeyP')) loop.togglePause()
    if (input.wasPressed('KeyR')) world.reset()
    if (input.wasPressed('Backquote')) config.debug.showLeva = !config.debug.showLeva
    loop.advance(delta, (dt) => world.step(dt))
    input.endFrame()
  }, -1)
  return null
}
