import { input } from './input'
import type { TowBoat } from '../sim/towboat'
import type { TowSystem } from '../sim/tow'

/**
 * Single place that maps input devices to tow-boat hand controls.
 * Phase 5 can remap this (e.g. while flying) without touching the sim.
 * throttle: W / ArrowUp = +1, S / ArrowDown = -1 (reverse/brake). steer: D / ArrowRight = +1 (right).
 */
export function applyBoatControls(boat: TowBoat) {
  const thr = input.axis('KeyW', 'KeyS') + input.axis('ArrowUp', 'ArrowDown')
  const str = input.axis('KeyD', 'KeyA') + input.axis('ArrowRight', 'ArrowLeft')
  boat.controls.throttle = Math.max(-1, Math.min(1, thr))
  boat.controls.steer = Math.max(-1, Math.min(1, str))
}

/** Q = pay out, E = reel in (held). The mouse wheel is handled per frame in SimRunner. */
export function applyTowControls(tow: TowSystem) {
  tow.winchCmd = input.axis('KeyQ', 'KeyE')
}
