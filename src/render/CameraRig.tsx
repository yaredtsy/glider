import { useEffect, useMemo, useRef, type ElementRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { config } from '../game/config'
import { input } from '../game/input'
import { loop } from '../game/loop'
import type { CameraMode } from '../game/store'
import { heightAt } from '../sim/waves'
import { world } from '../sim/world'
import { riderView } from './riderView'

const _pos = new Vector3()
const _fwd = new Vector3()
const _q = new Quaternion()
const _look = new Vector3()
const _delta = new Vector3()
/** inspect start offset, in the rider's frame: right, up, forward (three-quarter front view, ~4 m) */
const INSPECT_OFFSET = { right: 2.4, up: 0.7, forward: 3.0 }
const _mouse = { x: 0, y: 0 }

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/** Frame-rate independent exponential smoothing factor. */
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)

/**
 * Camera modes. Chase (default) follows the boat's yaw only; right-drag orbits and springs back.
 * Debug is a free orbit camera. `C` toggles (see SimRunner).
 */
export function CameraRig({ mode }: { mode: CameraMode }) {
  const controls = useRef<ElementRef<typeof OrbitControls>>(null)
  const st = useMemo(
    () => ({ yaw: 0, init: false, anchorY: 0, orbitYaw: 0, orbitPitch: 0, fov: 60, lastMode: '' as CameraMode | '', inspectInit: false }),
    [],
  )

  useEffect(() => {
    input.pointerLockEnabled = false
  }, [mode])

  // Orbit target for debug mode: wherever the boat is when the mode is entered.
  const debugTarget = useMemo<[number, number, number]>(() => {
    const p = world.towboat.body.pos
    return [p.x, p.y + 0.5, p.z]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  useFrame(({ camera }, rawDt) => {
    input.takeMouse(_mouse) // always drain so deltas never pile up
    const cam = camera as PerspectiveCamera
    if (mode === 'inspect') {
      const ctl = controls.current
      if (ctl) {
        const c = riderView.chest
        if (!st.inspectInit) {
          // start three-quarter front: ahead of the rider (forward = heading) and to the right
          const rx = -riderView.fz // right vector of the heading (fx, fz)
          const rz = riderView.fx
          camera.position.set(
            c.x + riderView.fx * INSPECT_OFFSET.forward + rx * INSPECT_OFFSET.right,
            c.y + INSPECT_OFFSET.up,
            c.z + riderView.fz * INSPECT_OFFSET.forward + rz * INSPECT_OFFSET.right,
          )
          ctl.target.copy(c)
          st.inspectInit = true
        } else {
          // follow the rider: move target and camera by the same delta so the user's offset is preserved
          _delta.subVectors(c, ctl.target)
          camera.position.add(_delta)
          ctl.target.copy(c)
        }
        ctl.update()
      }
      if (st.lastMode !== mode && cam.fov !== 60) {
        cam.fov = 60
        cam.updateProjectionMatrix()
      }
      st.lastMode = mode
      st.init = false
      return
    }
    st.inspectInit = false
    if (mode !== 'chase') {
      if (st.lastMode !== mode && cam.fov !== 60) {
        cam.fov = 60
        cam.updateProjectionMatrix()
      }
      st.lastMode = mode
      st.init = false
      return
    }
    const c = config.followCam
    const dt = Math.min(rawDt, 0.1)
    const body = world.towboat.body
    const a = loop.alpha
    const bp = _pos.lerpVectors(body.prevPos, body.pos, a)
    _q.slerpQuaternions(body.prevQuat, body.quat, a)
    _fwd.set(0, 0, -1).applyQuaternion(_q)
    // heading from the flattened forward vector (ignore pitch/roll); keep last yaw when pointing straight up/down
    const flat = Math.hypot(_fwd.x, _fwd.z)
    const targetYaw = flat > 0.2 ? Math.atan2(-_fwd.x, -_fwd.z) : st.yaw

    if (!st.init || st.lastMode !== mode) {
      st.yaw = targetYaw
      st.anchorY = bp.y
      st.fov = cam.fov
      st.init = true
    }
    st.lastMode = mode
    st.yaw += wrapAngle(targetYaw - st.yaw) * damp(c.yawFollow, dt)
    st.anchorY += (bp.y - st.anchorY) * damp(c.heightFollow, dt)

    // right-mouse orbit with spring-back on release
    if (input.rightDown) {
      st.orbitYaw -= _mouse.x * 0.005
      st.orbitPitch = MathUtils.clamp(st.orbitPitch + _mouse.y * 0.004, -0.5, 1.0)
    } else {
      const k = damp(c.orbitReturn, dt)
      st.orbitYaw -= wrapAngle(st.orbitYaw) * k
      st.orbitPitch -= st.orbitPitch * k
    }

    const yaw = st.yaw + st.orbitYaw
    // heading unit (forward) in XZ: yaw 0 => -Z, positive yaw turns toward -X
    const fx = -Math.sin(yaw)
    const fz = -Math.cos(yaw)
    const horiz = c.distance * Math.cos(st.orbitPitch)
    const vert = c.height + c.distance * Math.sin(st.orbitPitch)
    const cx = bp.x - fx * horiz
    const cz = bp.z - fz * horiz
    let cy = st.anchorY + vert
    const floor = heightAt(cx, cz, world.time) + c.minClearance
    if (cy < floor) cy = floor
    camera.position.set(cx, cy, cz)

    // look slightly ahead of the boat (along the smoothed heading, not the boat's pitch)
    const bfx = -Math.sin(st.yaw)
    const bfz = -Math.cos(st.yaw)
    _look.set(bp.x + bfx * c.lookAhead, st.anchorY + c.lookHeight, bp.z + bfz * c.lookAhead)
    camera.lookAt(_look)

    // FOV widens with speed
    const sp = MathUtils.clamp(world.towboat.speed / c.fovSpeed, 0, 1)
    st.fov += (c.fovMin + (c.fovMax - c.fovMin) * sp - st.fov) * damp(3, dt)
    if (Math.abs(cam.fov - st.fov) > 0.01) {
      cam.fov = st.fov
      cam.updateProjectionMatrix()
    }
  })

  if (mode === 'inspect') {
    return <OrbitControls key="inspect" ref={controls} makeDefault minDistance={1} maxDistance={30} enableDamping={false} />
  }
  if (mode === 'debug') {
    return <OrbitControls key="debug" makeDefault target={debugTarget} maxPolarAngle={Math.PI / 2 - 0.02} minDistance={2} maxDistance={400} />
  }
  return null
}
