import { MathUtils, type PerspectiveCamera } from 'three'
import { world } from '../sim/world'
import { uwConfig, uwState } from './underwaterConfig'

const smooth01 = (x: number) => {
  const t = MathUtils.clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}

let t = 0
let fovAdd = 0
let shakeK = 0
let lastSetFov = -1
let lastBaseFov = 60

/**
 * Per-frame under-water motion state, called from `Underwater` (which runs after the camera rig):
 *  - smooths the speed / velocity of the followed body (the rider while he is on the line, else the boat) into `uwState`
 *  - `uwState.fx01` = how strong the speed cues are (0 above water, 1 at `fullSpeed` under it)
 *  - camera feel: a smoothed FOV widening and a gentle high-speed shake, applied on top of the pose the rig solved this frame.
 *    Above water the camera is never touched (fx is 0 and the stored FOV is restored exactly).
 */
export function updateMotion(cam: PerspectiveCamera, amount: number, dt: number) {
  const m = uwConfig.motion
  const g = world.tow.glider
  const v = g.active && !g.crashed ? g.body.vel : world.towboat.body.vel
  const k = 1 - Math.exp(-m.speedRate * 2 * dt)
  uwState.vel.x += (v.x - uwState.vel.x) * k
  uwState.vel.y += (v.y - uwState.vel.y) * k
  uwState.vel.z += (v.z - uwState.vel.z) * k
  uwState.speed = uwState.vel.length()
  const sp = smooth01((uwState.speed - m.startSpeed) / (m.fullSpeed - m.startSpeed))
  uwState.fx01 = sp * amount

  // ---- camera (only touched while there is something to add, or something left to remove)
  const kc = 1 - Math.exp(-m.camRate * dt)
  fovAdd += (m.fovAdd * uwState.fx01 - fovAdd) * kc
  shakeK += (uwState.fx01 - shakeK) * kc
  if (!cam.isPerspectiveCamera) return
  // the rig only rewrites cam.fov when it differs from its own target, so tell our value from its
  const base = Math.abs(cam.fov - lastSetFov) < 1e-6 ? lastBaseFov : cam.fov
  if (fovAdd > 0.02 || lastSetFov >= 0) {
    const fov = fovAdd > 0.02 ? base + fovAdd : base
    if (Math.abs(fov - cam.fov) > 1e-4) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
    lastSetFov = fovAdd > 0.02 ? fov : -1
    lastBaseFov = base
  }
  if (shakeK > 0.01) {
    t += dt
    const a = m.shake * shakeK * shakeK
    cam.rotateX(a * (Math.sin(t * 61) * 0.6 + Math.sin(t * 37 + 1.3) * 0.4))
    cam.rotateY(a * (Math.sin(t * 53 + 2.1) * 0.6 + Math.sin(t * 29) * 0.4))
    cam.rotateZ(a * 0.7 * Math.sin(t * 43 + 0.7))
  }
}
