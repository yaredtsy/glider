import { useFrame } from '@react-three/fiber'
import type { PerspectiveCamera } from 'three'

/**
 * Screenshot aid only: `?cam=x,y,z,lx,ly,lz` pins the camera at (x, y, z) looking at (lx, ly, lz), after the camera rig.
 * Mount right after CameraRig. Absent in normal play.
 */
const param = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('cam') : null
const spec = param ? param.split(',').map(Number) : null

export function CamOverride() {
  useFrame(({ camera }) => {
    if (!spec || spec.length < 6 || spec.some((v) => !Number.isFinite(v))) return
    camera.position.set(spec[0], spec[1], spec[2])
    camera.up.set(0, 1, 0)
    camera.lookAt(spec[3], spec[4], spec[5])
    const pc = camera as PerspectiveCamera
    if (pc.fov !== 60) {
      pc.fov = 60
      pc.updateProjectionMatrix()
    }
  })
  return null
}
