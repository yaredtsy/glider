import { input } from './input'
import type { PlayerInput } from './stateMachine'

/**
 * THE single place that maps input devices to game intent (user-specified, PLAN 4.7).
 *
 *   Glider      W / S   pitch up / down          A / D   lean + turn left / right
 *   Tow boat    Up (hold) accelerate, release = throttle falls off and the boat coasts; Down brake / reverse
 *               Left / Right  steer
 *   Rope        Q  pay out     E  reel in     (mouse wheel too, see SimRunner)  only active while TOWED
 *   Space       launch (RIDING) / dock (TOWED, when the dock conditions are met)
 *   C camera · R reset · P pause · ` debug panel
 *
 * The mouse is only for camera look (right-drag orbit). The game state machine smooths the axes and
 * integrates the throttle lever; this just reads raw keys.
 */
export function readPlayerInput(out: PlayerInput) {
  out.pitch = input.axis('KeyW', 'KeyS')
  out.roll = input.axis('KeyD', 'KeyA')
  out.leverDir = input.axis('ArrowUp', 'ArrowDown')
  out.steer = input.axis('ArrowRight', 'ArrowLeft')
  out.winch = input.axis('KeyQ', 'KeyE')
  out.action = input.wasPressed('Space')
}
