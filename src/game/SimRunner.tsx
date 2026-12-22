import { useFrame } from '@react-three/fiber'
import { config } from './config'
import { readPlayerInput } from './controls'
import { input } from './input'
import { loop } from './loop'
import { cycleMap } from './maps'
import { useGame } from './store'
import { world } from '../sim/world'
import { fx } from '../render/fx'

/** metres of target length per wheel delta unit (one notch = 100) */
const WHEEL_M_PER_UNIT = 0.04

let lastWinch = 0
let seenSerial = -1
let seenState = world.game.state
/** On a game state change: pick the default camera and fire one-shot effects. A manual pick holds until the next change. */
function syncCamera() {
  const g = world.game
  if (g.serial === seenSerial) return
  seenSerial = g.serial
  const ui = useGame.getState()
  if (g.state === 'RIDING') ui.setCamera('chase')
  else if (g.state === 'LAUNCHING') ui.setCamera('glider')
  if (g.state === 'CRASHED' && seenState !== 'CRASHED') fx.crash(g.crashPos.x, g.crashPos.y, g.crashPos.z, world.tow.glider.body.vel)
  seenState = g.state
}

/** The single driver of the simulation: fixed-step loop + global hotkeys. Priority -1 runs before render-side frames. */
export function SimRunner() {
  useFrame((_, delta) => {
    if (input.consumePressed('KeyP')) loop.togglePause()
    if (input.consumePressed('KeyR')) world.reset()
    // dev-only toggles (wing fold / pose preview, test kite); off in normal play
    if (config.debug.devKeys) {
      if (input.consumePressed('KeyG')) world.rider.toggleFold()
      if (input.consumePressed('KeyH')) world.rider.togglePose()
      if (input.consumePressed('KeyK') && world.game.state === 'RIDING') {
        world.tow.toggleKite(world.time)
        if (world.tow.mode === 'kite') useGame.getState().setCamera('tow')
      }
    }
    if (input.consumePressed('KeyM')) cycleMap()
    if (input.consumePressed('KeyC')) useGame.getState().cycleCamera()
    // wheel: scroll toward you (deltaY > 0) pays out; only while TOWED. The orbit cameras use the wheel for zoom instead.
    const cam = useGame.getState().cameraMode
    if (input.wheel !== 0 && cam !== 'inspect' && cam !== 'debug' && world.game.state === 'TOWED') world.tow.nudgeTarget(input.wheel * WHEEL_M_PER_UNIT)
    if (input.consumePressed('Backquote')) config.debug.showLeva = !config.debug.showLeva
    const n = loop.advance(delta, (dt) => {
      readPlayerInput(world.game.input)
      const w = world.game.input.winch
      if (w !== 0 && w !== lastWinch && world.game.state === 'TOWED') useGame.getState().noteWinchUse()
      lastWinch = w
      world.step(dt)
      input.endStep() // edges are visible to exactly one sim step
    })
    syncCamera()
    // No step ran because the sim is paused: drop edges so they do not fire on resume.
    if (n === 0 && (loop.paused || config.debug.paused)) input.endStep()
    input.endFrame()
  }, -1)
  return null
}
