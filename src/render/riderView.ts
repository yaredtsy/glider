import { Vector3 } from 'three'

/** Render-side hand-off: world-space rider anchors written by the rig each frame (read by the camera). */
export const riderView = {
  chest: new Vector3(0, 1.4, 2),
  /** horizontal heading unit vector of the rider (forward) */
  fx: 0,
  fz: -1,
}
