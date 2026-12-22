import { input } from './input'
import type { PlayerInput } from './stateMachine'

/**
 * Throttle key: Right Shift. Not Ctrl (Ctrl shoots): Ctrl+W closes the browser tab and a page cannot block that,
 * and W is the glider's pitch key.
 */
export const THROTTLE_KEY = 'ShiftRight'
/** Brake / reverse: Left Shift (user, 2026-12-21: a way back out when the boat is stuck), X too. */
export const BRAKE_KEY = 'ShiftLeft'
export const BRAKE_KEY_ALT = 'KeyX'
/** Shoot: Ctrl (either), and F as the alternative (macOS takes Ctrl + arrows for desktops, and the arrows steer the boat). */
export const FIRE_KEYS = ['ControlLeft', 'ControlRight', 'KeyF']

/**
 * THE single place that maps input devices to game intent (user-specified, PLAN 4.7, DIVE_PLAN decisions).
 *
 *   Glider      W / S   pitch up / down          A / D   lean + turn left / right
 *   Tow boat    Right Shift (hold) accelerate, release = throttle falls off and the boat coasts     Left Shift / X  brake / reverse
 *               Left / Right  steer
 *               Down  pitch the nose down (a pitch RATE, like the glider's W / S); the boat goes where its nose points
 *               Up    pitch the nose up. On the surface Up does nothing. On release the attitude is HELD (no auto-level);
 *                     out of the water nothing steers the boat (a steep fast exit is a ballistic jump). The ballast is automatic.
 *   Rope        Q  pay out     E  reel in     (mouse wheel too, see SimRunner)  only active while TOWED
 *   Under water (RIDING): the boat may dive with the rider on the deck; the rider folds into the dive pose and opens again when the boat is up.
 *               Space then launches the rider FOLDED (no jump, no wing-open sequence) and the rope tows him under water.
 *   Self-dive   TOWED, boat on the surface: hold S (about 0.6 s, or 0.3 s when the water is close) while low and sinking and the wings fold and the
 *               rider dives itself, towed from above (a paravane). Under water W / S pitch the dive planes, no depth hold; hands off = the
 *               automatic breach brings it out; W climbs out and the wings reopen once it is clear. A short tap of S still just skims.
 *   Shoot       Ctrl / F  (held = auto-fire; a tap in between sim steps still fires once)
 *   Space       launch (RIDING) / dock (TOWED, when the dock conditions are met)
 *   C camera · R reset · P pause · ` debug panel
 *
 * The mouse is only for camera look (right-drag orbit). The game state machine smooths the axes and
 * integrates the throttle lever; this just reads raw keys.
 */
export function readPlayerInput(out: PlayerInput) {
  out.pitch = input.axis('KeyW', 'KeyS')
  out.roll = input.axis('KeyD', 'KeyA')
  const brakeHeld = input.isDown(BRAKE_KEY) || input.isDown(BRAKE_KEY_ALT)
  out.leverDir = (input.isDown(THROTTLE_KEY) ? 1 : 0) - (brakeHeld ? 1 : 0)
  out.depthCmd = input.axis('ArrowUp', 'ArrowDown')
  out.steer = input.axis('ArrowRight', 'ArrowLeft')
  out.winch = input.axis('KeyQ', 'KeyE')
  out.action = input.wasPressed('Space')
  let fire = false
  for (let i = 0; i < FIRE_KEYS.length; i++) if (input.isDown(FIRE_KEYS[i]) || input.wasPressed(FIRE_KEYS[i])) fire = true
  out.fire = fire
}
