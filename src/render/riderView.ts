import { Vector3 } from 'three'

/** Render-side hand-off: world-space rider anchors written by the rig each frame (read by the camera). */
export const riderView = {
  chest: new Vector3(0, 1.4, 2),
  /** horizontal heading unit vector of the rider (forward) */
  fx: 0,
  fz: -1,
  /** world positions of the wing tips and hands (left, right), valid when `anchors` is set by the rig */
  tips: [new Vector3(), new Vector3()],
  hands: [new Vector3(), new Vector3()],
  anchors: false,
}
