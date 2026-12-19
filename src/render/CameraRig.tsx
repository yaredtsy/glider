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

type CamState = {
  towInit: boolean
  tYaw: number
  fx: number
  fy: number
  fz: number
  tFov: number
  // glider chase
  gInit: boolean
  gYaw: number
  gAnchorY: number
  gRoll: number
  gBoatW: number
  gFov: number
  gOrbitYaw: number
  gOrbitPitch: number
  gHold: boolean
  gLastState: string
}
const _boat = new Vector3()
const _far = new Vector3()

/**
 * Tow camera: behind and above the boat, framing both the boat and the far end of the rope. It looks at a
 * point weighted toward the far end; distance and height grow with rope length and kite altitude.
 */
function towCamera(cam: PerspectiveCamera, st: CamState, rawDt: number) {
  const c = config.towCam
  const dt = Math.min(rawDt, 0.1)
  const a = loop.alpha
  const tow = world.tow
  const body = world.towboat.body
  _boat.lerpVectors(body.prevPos, body.pos, a)
  _q.slerpQuaternions(body.prevQuat, body.quat, a)
  _fwd.set(0, 0, -1).applyQuaternion(_q)
  const flat = Math.hypot(_fwd.x, _fwd.z)
  const targetYaw = flat > 0.2 ? Math.atan2(-_fwd.x, -_fwd.z) : st.tYaw
  tow.rope.renderPoint(tow.rope.n, a, _far)
  const w = tow.mode !== 'docked' ? c.farWeight : 0
  const tx = _boat.x + (_far.x - _boat.x) * w
  const ty = _boat.y + (_far.y - _boat.y) * w
  const tz = _boat.z + (_far.z - _boat.z) * w
  if (!st.towInit) {
    st.tYaw = targetYaw
    st.fx = tx
    st.fy = ty
    st.fz = tz
    st.tFov = cam.fov
    st.towInit = true
  }
  st.tYaw += wrapAngle(targetYaw - st.tYaw) * damp(c.yawFollow, dt)
  const k = damp(c.follow, dt)
  st.fx += (tx - st.fx) * k
  st.fy += (ty - st.fy) * k
  st.fz += (tz - st.fz) * k

  const L = tow.rope.L
  const alt = tow.mode !== 'docked' ? Math.max(0, _far.y - heightAt(_far.x, _far.z, world.time)) : 0
  const back = c.back0 + c.backPerL * L
  const height = c.height0 + c.heightPerL * L + c.heightPerAlt * alt
  const fx = -Math.sin(st.tYaw)
  const fz = -Math.cos(st.tYaw)
  const cx = st.fx - fx * back
  const cz = st.fz - fz * back
  let cy = st.fy + height
  const floor = heightAt(cx, cz, world.time) + c.minClearance
  if (cy < floor) cy = floor
  cam.position.set(cx, cy, cz)
  cam.lookAt(st.fx, st.fy + 0.5, st.fz)
  // wider lens for long lines
  const fov = MathUtils.clamp(60 + L * 0.12, 60, 74)
  st.tFov += (fov - st.tFov) * damp(2, dt)
  if (Math.abs(cam.fov - st.tFov) > 0.01) {
    cam.fov = st.tFov
    cam.updateProjectionMatrix()
  }
}

const _fp = new Vector3()
const _cp = new Vector3()
const _bt = new Vector3()
const _d1 = new Vector3()
const _d2 = new Vector3()
const _view = new Vector3()

/**
 * Glider chase: behind and above the glider, following its velocity heading (smoothed), with ~30% of the bank
 * as camera roll. Looks a little ahead and above the glider (so it sits in the lower-middle of the frame) and,
 * when the boat is far off-axis, blends the look target toward the boat. Never goes under water. Right-drag
 * orbits (spring-back). After a wipeout the camera holds where it was and looks at the splash.
 */
function gliderCamera(cam: PerspectiveCamera, st: CamState, rawDt: number) {
  const c = config.flightCam
  const dt = Math.min(rawDt, 0.1)
  const a = loop.alpha
  const gl = world.tow.glider
  const gstate = world.game.state
  const boat = world.towboat.body
  _bt.lerpVectors(boat.prevPos, boat.pos, a)

  if (gstate === 'CRASHED' && st.gLastState !== 'CRASHED') {
    st.gHold = true
    _cp.copy(cam.position)
    st.fx = _cp.x
    st.fy = _cp.y
    st.fz = _cp.z
  }
  if (gstate !== 'CRASHED') st.gHold = false
  st.gLastState = gstate
  if (st.gHold) {
    cam.position.set(st.fx, Math.max(st.fy, heightAt(st.fx, st.fz, world.time) + c.minClearance), st.fz)
    cam.lookAt(world.game.crashPos.x, world.game.crashPos.y + 1, world.game.crashPos.z)
    return
  }

  // focus point and heading
  let vx: number
  let vz: number
  if (gl.active) {
    _fp.lerpVectors(gl.body.prevPos, gl.body.pos, a)
    vx = gl.body.vel.x
    vz = gl.body.vel.z
  } else {
    _fp.copy(riderView.chest)
    _q.slerpQuaternions(boat.prevQuat, boat.quat, a)
    _fwd.set(0, 0, -1).applyQuaternion(_q)
    vx = _fwd.x
    vz = _fwd.z
  }
  const sp = Math.hypot(vx, vz)
  let targetYaw = st.gYaw
  if (sp > 2.5) targetYaw = Math.atan2(-vx, -vz)
  else if (gl.active) {
    _fwd.set(0, 0, -1).applyQuaternion(gl.body.quat)
    if (Math.hypot(_fwd.x, _fwd.z) > 0.2) targetYaw = Math.atan2(-_fwd.x, -_fwd.z)
  }
  if (!st.gInit) {
    st.gYaw = targetYaw
    st.gAnchorY = _fp.y
    st.gRoll = 0
    st.gBoatW = 0
    st.gFov = cam.fov
    st.gOrbitYaw = st.gOrbitPitch = 0
    st.gInit = true
  }
  st.gYaw += wrapAngle(targetYaw - st.gYaw) * damp(c.yawFollow, dt)
  st.gAnchorY += (_fp.y - st.gAnchorY) * damp(c.follow, dt)

  if (input.rightDown) {
    st.gOrbitYaw -= _mouse.x * 0.005
    st.gOrbitPitch = MathUtils.clamp(st.gOrbitPitch + _mouse.y * 0.004, -0.5, 1.0)
  } else {
    const k = damp(c.orbitReturn, dt)
    st.gOrbitYaw -= wrapAngle(st.gOrbitYaw) * k
    st.gOrbitPitch -= st.gOrbitPitch * k
  }
  const yaw = st.gYaw + st.gOrbitYaw
  const fx = -Math.sin(yaw)
  const fz = -Math.cos(yaw)
  const horiz = c.distance * Math.cos(st.gOrbitPitch)
  const vert = c.height + c.distance * Math.sin(st.gOrbitPitch)
  const cx = _fp.x - fx * horiz
  const cz = _fp.z - fz * horiz
  let cy = st.gAnchorY + vert
  const floor = heightAt(cx, cz, world.time) + c.minClearance
  if (cy < floor) cy = floor
  cam.position.set(cx, cy, cz)

  // look target: ahead of and above the glider; pulled toward the boat when it is far off the view axis
  const bfx = -Math.sin(st.gYaw)
  const bfz = -Math.cos(st.gYaw)
  _look.set(_fp.x + bfx * c.lookAhead, st.gAnchorY + c.lookRise, _fp.z + bfz * c.lookAhead)
  let want = 0
  if (gl.active) {
    _d1.subVectors(_look, cam.position).normalize()
    _d2.set(_bt.x - cx, _bt.y + 1 - cy, _bt.z - cz).normalize()
    const ang = Math.acos(MathUtils.clamp(_d1.dot(_d2), -1, 1))
    want = MathUtils.clamp((ang - c.boatAngle) / c.boatRamp, 0, 1) * c.boatBlend
  }
  st.gBoatW += (want - st.gBoatW) * damp(2, dt)
  _look.x += (_bt.x - _look.x) * st.gBoatW
  _look.y += (_bt.y + 1 - _look.y) * st.gBoatW
  _look.z += (_bt.z - _look.z) * st.gBoatW
  // roll follow: tilt the camera's up vector about the view axis (right bank = clockwise)
  const bank = gl.active ? gl.bank : 0
  st.gRoll += (bank * c.rollFollow - st.gRoll) * damp(3, dt)
  _view.subVectors(_look, cam.position).normalize()
  cam.up.set(0, 1, 0).applyAxisAngle(_view, st.gRoll)
  cam.lookAt(_look)

  // FOV widens with the glider's speed
  const spd = gl.active ? gl.airspeed : world.towboat.speed
  const f = c.fovMin + (c.fovMax - c.fovMin) * MathUtils.clamp(spd / c.fovSpeed, 0, 1)
  st.gFov += (f - st.gFov) * damp(3, dt)
  if (Math.abs(cam.fov - st.gFov) > 0.01) {
    cam.fov = st.gFov
    cam.updateProjectionMatrix()
  }
}

/**
 * Camera modes. Chase (default) follows the boat's yaw only; right-drag orbits and springs back.
 * Debug is a free orbit camera. `C` toggles (see SimRunner).
 */
export function CameraRig({ mode }: { mode: CameraMode }) {
  const controls = useRef<ElementRef<typeof OrbitControls>>(null)
  const st = useMemo(
    () => ({ yaw: 0, init: false, anchorY: 0, orbitYaw: 0, orbitPitch: 0, fov: 60, lastMode: '' as CameraMode | '', inspectInit: false, towInit: false, tYaw: 0, fx: 0, fy: 0, fz: 0, tFov: 62, gInit: false, gYaw: 0, gAnchorY: 0, gRoll: 0, gBoatW: 0, gFov: 66, gOrbitYaw: 0, gOrbitPitch: 0, gHold: false, gLastState: '' }),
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
    cam.up.set(0, 1, 0)
    if (mode === 'glider') {
      gliderCamera(cam, st, rawDt)
      st.lastMode = mode
      st.init = false
      st.towInit = false
      st.inspectInit = false
      return
    }
    st.gInit = false
    st.gHold = false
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
    if (mode === 'tow') {
      towCamera(cam, st, rawDt)
      st.lastMode = mode
      st.init = false
      return
    }
    st.towInit = false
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
