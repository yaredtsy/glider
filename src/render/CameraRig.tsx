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
import { seabedHeightAt } from '../sim/seabed'
import { riderView } from './riderView'
import { uwConfig } from './underwaterConfig'

const _pos = new Vector3()
const _fwd = new Vector3()
const _q = new Quaternion()
const _qi = new Quaternion()
const _look = new Vector3()
const _delta = new Vector3()
/** inspect start offset, in the rider's frame: right, up, forward (three-quarter front view, ~4 m) */
const INSPECT_OFFSET = { right: 2.4, up: 0.7, forward: 3.0 }
const _mouse = { x: 0, y: 0 }

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const clamp = MathUtils.clamp

/** Frame-rate independent exponential smoothing factor. */
const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)

/** A critically damped spring state (position x, velocity v). */
interface Spr {
  x: number
  v: number
}
const mkSpr = (x = 0): Spr => ({ x, v: 0 })
/**
 * Exact critically-damped spring step toward `target` with natural frequency `omega` (rad/s): frame-rate
 * independent, never overshoots, no allocation.
 */
function spring(s: Spr, target: number, omega: number, dt: number): number {
  const x = s.x - target
  const e = Math.exp(-omega * dt)
  const t = (s.v + omega * x) * dt
  s.x = target + (x + t) * e
  s.v = (s.v - omega * t) * e
  return s.x
}
/** Spring on an angle: takes the short way round. */
function springAngle(s: Spr, target: number, omega: number, dt: number): number {
  return spring(s, s.x + wrapAngle(target - s.x), omega, dt)
}

/** Smooth lower clamp: identity above floor + soft, eases exponentially toward the floor below it (C1, never under). */
function softFloor(y: number, floor: number, soft: number): number {
  const d = y - floor
  if (d >= soft) return y
  return floor + soft * Math.exp((d - soft) / soft)
}

/** smooth value noise in [-1, 1] from incommensurate sines (allocation-free shake source) */
function wobble(t: number, seed: number): number {
  return (
    0.5 * Math.sin(t * 1.0 + seed) +
    0.3 * Math.sin(t * 2.31 + seed * 1.7 + 1.3) +
    0.2 * Math.sin(t * 3.97 + seed * 2.9 + 2.1)
  )
}

const DEG = Math.PI / 180

// ---------------------------------------------------------------------------------------------------------
// shared per-frame motion samples (computed once per frame from the simulation clock)
// ---------------------------------------------------------------------------------------------------------
const motion = { chop: 0, lastT: -1, pvy: 0, tension: 0 }
/** the boat hitting chop: smoothed vertical acceleration of the hull, 0..1 (1 = 10 m/s^2) */
function sampleMotion(dt: number) {
  // rope tension, low-passed (~0.5 s) so snatches do not shake the camera
  const tow = world.tow
  const raw = tow.mode === 'docked' ? 0 : clamp(Math.max(tow.rope.tensionA, tow.rope.tensionB) / config.rope.maxTension, 0, 1)
  motion.tension += (raw - motion.tension) * damp(2, Math.min(dt, 0.1))
  const t = world.time
  if (t === motion.lastT) return
  const ds = t - motion.lastT
  const vy = world.towboat.body.vel.y
  if (motion.lastT >= 0 && ds > 1e-4 && ds < 0.2) {
    const ay = Math.abs(vy - motion.pvy) / ds
    motion.chop += (clamp(ay / 10, 0, 1) - motion.chop) * 0.15
  } else motion.chop = 0
  motion.pvy = vy
  motion.lastT = t
}

/** Everything the chase solver needs about what it follows (filled every frame, interpolated). */
interface Focus {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  /** heading (unit, xz) used when the velocity is too small to define one */
  hx: number
  hz: number
  /** the body's nose direction (unit, 3D), used by the under-water path direction */
  nx: number
  ny: number
  nz: number
  /** bank / lean (rad, + = right side down) */
  bank: number
  speed: number
  /** rope tension, 0..1 of the maximum */
  tension: number
}
const mkFocus = (): Focus => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, hx: 0, hz: -1, nx: 0, ny: 0, nz: -1, bank: 0, speed: 0, tension: 0 })
type CineParams = typeof config.followCam

class ChaseState {
  init = false
  yaw = mkSpr()
  anchorY = mkSpr()
  offX = mkSpr()
  offY = mkSpr()
  offZ = mkSpr()
  lookX = mkSpr()
  lookY = mkSpr()
  lookZ = mkSpr()
  roll = mkSpr()
  fov = mkSpr(60)
  pull = mkSpr()
  boatW = mkSpr()
  /** dive mode: how submerged the followed body is (0..1, smoothed) and the smoothed pitch of its path (rad) */
  sub = 0
  pitch = mkSpr()
  pullI = 0
  raise = 0
  rawYaw = 0
  headingRate = 0
  kick = 0
  accel = 0
  lastSimT = -1
  /** previous speed (m/s) */
  pvx = 0
  shakeT = 0
  orbitYaw = 0
  orbitPitch = 0
  lastGState = ''
  // crash hold
  hold = false
  holdX = 0
  holdY = 0
  holdZ = 0
}

/** Subtle camera shake, scaled by speed, rope tension and chop. Applied after the look-at. */
function applyShake(cam: PerspectiveCamera, shakeT: number, speed01: number, tension: number) {
  const c = config.camera
  if (!c.shakeEnabled) return
  const a = clamp(c.shakeSpeed * Math.pow(speed01, c.shakeSpeedPow) + c.shakeTension * tension + c.shakeChop * motion.chop, 0, 1.5)
  if (a < 1e-3) return
  const rot = a * c.shakeRotDeg * DEG
  cam.rotateX(rot * wobble(shakeT, 1.0))
  cam.rotateY(rot * wobble(shakeT, 7.3))
  cam.rotateZ(rot * 0.5 * wobble(shakeT, 13.1))
  const pm = a * c.shakePosM
  cam.position.x += pm * wobble(shakeT, 19.7)
  cam.position.y += pm * wobble(shakeT, 23.9)
  cam.position.z += pm * wobble(shakeT, 31.3)
}

const _bt = new Vector3()
const _d1 = new Vector3()
const _d2 = new Vector3()
const _view = new Vector3()
const _up = new Vector3()
const smooth01 = (x: number) => {
  const t = clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}

/**
 * The cinematic chase solver shared by the boat and glider cameras.
 * - heading, anchor height, offset and look target are critically damped springs (separate stiffnesses);
 *   the camera is rigid in translation with the focus (no lag in distance), only its direction is smoothed
 * - look target leads along the velocity, camera swings to the outside of turns, rolls with the bank
 * - FOV widens with speed and kicks on launch / big accelerations
 * - never under the water (smooth floor), subtle shake
 * `boat` (optional) enables the framing assist and the boat blend of the look target.
 */
function chaseSolve(cam: PerspectiveCamera, st: ChaseState, p: CineParams, f: Focus, rawDt: number, boat: Vector3 | null, ropeL: number) {
  const dt = Math.min(Math.max(rawDt, 1e-4), 0.1)
  const t = world.time
  const gstate = world.game.state

  // ---- accelerations (measured in sim time) for the FOV kick
  const spd = Math.hypot(f.vx, f.vy, f.vz)
  if (t !== st.lastSimT) {
    const ds = t - st.lastSimT
    if (st.lastSimT >= 0 && ds > 1e-4 && ds < 0.2) {
      // longitudinal acceleration (change of speed), so steady turns do not kick the FOV
      const am = Math.abs(spd - st.pvx) / ds
      st.accel += (am - st.accel) * 0.25
    } else st.accel = 0
    st.pvx = spd
    st.lastSimT = t
  }

  // ---- heading
  const sp = Math.hypot(f.vx, f.vz)
  let targetYaw = st.rawYaw
  if (sp > 2.5) targetYaw = Math.atan2(-f.vx, -f.vz)
  else if (Math.hypot(f.hx, f.hz) > 0.2) targetYaw = Math.atan2(-f.hx, -f.hz)
  if (!st.init) {
    st.rawYaw = targetYaw
    st.yaw.x = targetYaw
    st.yaw.v = 0
    st.anchorY.x = f.y
    st.anchorY.v = 0
    st.offX.v = st.offY.v = st.offZ.v = 0
    st.lookX.v = st.lookY.v = st.lookZ.v = 0
    st.pull.x = st.pull.v = 0
    st.pullI = 0
    st.roll.x = st.roll.v = 0
    st.boatW.x = st.boatW.v = 0
    st.sub = 0
    st.pitch.x = st.pitch.v = 0
    st.fov.x = cam.fov
    st.fov.v = 0
    st.kick = 0
    st.accel = 0
    st.headingRate = 0
    st.orbitYaw = st.orbitPitch = 0
    st.offX.x = -Math.sin(targetYaw) * -p.distance
    st.offZ.x = -Math.cos(targetYaw) * -p.distance
    st.offY.x = p.height
    st.lookX.x = -Math.sin(targetYaw) * p.lookAhead
    st.lookY.x = p.lookRise
    st.lookZ.x = -Math.cos(targetYaw) * p.lookAhead
    st.lastGState = gstate
    st.init = true
  }
  const rate = clamp(wrapAngle(targetYaw - st.rawYaw) / dt, -2.5, 2.5)
  st.rawYaw = targetYaw
  st.headingRate += (rate - st.headingRate) * damp(4, dt)
  const yaw0 = springAngle(st.yaw, targetYaw, p.headingStiff, dt)
  spring(st.anchorY, f.y, p.heightStiff, dt)

  // ---- dive mode: how submerged the followed body is. 0 = exactly the above-water camera below.
  const cu = uwConfig.cam
  const subT = smooth01((heightAt(f.x, f.z, t) - f.y - cu.startDepth) / cu.rampDepth)
  st.sub += (subT - st.sub) * damp(cu.subRate, dt)
  if (subT === 0 && st.sub < 1e-3) st.sub = 0
  const sub = st.sub
  // path direction: velocity blended with the nose, pitch smoothed by a critically damped spring (kept at 0 above water)
  let upx = 0
  let upy = 1
  let upz = 0
  let dpx = 0
  let dpy = 0
  let dpz = 0
  if (sub > 0) {
    let dx = f.nx
    let dy = f.ny
    let dz = f.nz
    const vs = Math.hypot(f.vx, f.vy, f.vz)
    if (vs > cu.minSpeed) {
      const w = 1 - cu.noseBlend
      dx = (f.vx / vs) * w + f.nx * cu.noseBlend
      dy = (f.vy / vs) * w + f.ny * cu.noseBlend
      dz = (f.vz / vs) * w + f.nz * cu.noseBlend
    }
    const lim = cu.maxPitchDeg * DEG
    spring(st.pitch, clamp(Math.atan2(dy, Math.hypot(dx, dz)), -lim, lim), cu.pitchOmega, dt)
  } else {
    st.pitch.x = st.pitch.v = 0
  }

  // ---- launch kick
  if (gstate !== st.lastGState) {
    if (gstate === 'LAUNCHING') st.kick = Math.max(st.kick, p.fovKickLaunch)
    st.lastGState = gstate
  }

  // ---- right-drag orbit with spring-back
  if (input.rightDown) {
    st.orbitYaw -= _mouse.x * 0.005
    st.orbitPitch = clamp(st.orbitPitch + _mouse.y * 0.004, -0.5, 1.0)
  } else {
    const k = damp(p.orbitReturn, dt)
    st.orbitYaw -= wrapAngle(st.orbitYaw) * k
    st.orbitPitch -= st.orbitPitch * k
  }
  const yaw = yaw0 + st.orbitYaw
  const fx = -Math.sin(yaw)
  const fz = -Math.cos(yaw)

  // ---- desired offset: behind (plus framing pull-back), swung to the outside of the turn
  const swing = clamp(st.headingRate * p.turnSwing, -p.swingMax, p.swingMax)
  const horiz = p.distance * Math.cos(st.orbitPitch) + st.pull.x
  const vert = p.height + p.distance * Math.sin(st.orbitPitch)
  let tOffX = -fx * horiz - fz * swing
  let tOffY = vert + st.raise
  let tOffZ = -fz * horiz + fx * swing
  if (sub > 0) {
    // under water: sit behind the body along its path in 3D (d = path direction, u = its "up"), pitching with it
    const cpt = Math.cos(st.pitch.x)
    const spt = Math.sin(st.pitch.x)
    dpx = fx * cpt
    dpy = spt
    dpz = fz * cpt
    upx = -fx * spt
    upy = cpt
    upz = -fz * spt
    tOffX += (-dpx * cu.distance + upx * cu.lift - tOffX) * sub
    tOffY += (-dpy * cu.distance + upy * cu.lift - tOffY) * sub
    tOffZ += (-dpz * cu.distance + upz * cu.lift - tOffZ) * sub
  }
  spring(st.offX, tOffX, p.posStiff, dt)
  spring(st.offZ, tOffZ, p.posStiff, dt)
  spring(st.offY, tOffY, p.posStiff, dt)
  const cx = f.x + st.offX.x
  const cz = f.z + st.offZ.x
  // under water the height anchor is rigid (a 60 degree dive outruns the lagging anchor)
  const ay = st.anchorY.x + (f.y - st.anchorY.x) * sub
  const cy0 = ay + st.offY.x
  let cy = softFloor(cy0, heightAt(cx, cz, t) + p.minClearance, config.camera.waterSoftness)
  if (sub > 0) {
    // the surface floor only applies while the subject is above water; under water the camera keeps off the sea floor instead
    const cyU = softFloor(cy0, seabedHeightAt(cx, cz) + cu.floorClearance, 1.5)
    cy += (cyU - cy) * sub
  }
  cam.position.set(cx, cy, cz)

  // ---- look target: ahead along the heading and the velocity (more at speed), above the focus
  const bfx = -Math.sin(yaw0)
  const bfz = -Math.cos(yaw0)
  let lax = f.vx * p.lookAheadTime
  let laz = f.vz * p.lookAheadTime
  const lan = Math.hypot(lax, laz)
  if (lan > p.lookAheadMax) {
    lax *= p.lookAheadMax / lan
    laz *= p.lookAheadMax / lan
  }
  let tLookX = bfx * p.lookAhead + lax
  let tLookZ = bfz * p.lookAhead + laz
  // the vertical lead is deliberately small on the way down: a camera that pitches along a dive path would flatten the
  // glider's nose-down attitude on screen. The view follows heading and height only, never the body pitch.
  let tLookY = p.lookRise + clamp(f.vy * p.lookAheadTime, -p.lookDownMax, 2)
  if (sub > 0) {
    // under water the view does follow the path pitch: look along it (a 60 degree dive looks down the dive)
    tLookX += (dpx * cu.lookAhead + upx * cu.lookLift - tLookX) * sub
    tLookY += (dpy * cu.lookAhead + upy * cu.lookLift - tLookY) * sub
    tLookZ += (dpz * cu.lookAhead + upz * cu.lookLift - tLookZ) * sub
  }
  spring(st.lookX, tLookX, p.lookStiff, dt)
  spring(st.lookY, tLookY, p.lookStiff, dt)
  spring(st.lookZ, tLookZ, p.lookStiff, dt)
  _look.set(f.x + st.lookX.x, ay + st.lookY.x, f.z + st.lookZ.x)

  // ---- boat: pull the look target toward it when it is far off-axis, pull back / raise to keep it in frame
  let wantBlend = 0
  if (boat) {
    _d1.subVectors(_look, cam.position).normalize()
    _d2.set(boat.x - cx, boat.y + 1 - cy, boat.z - cz).normalize()
    const ang = Math.acos(clamp(_d1.dot(_d2), -1, 1))
    const fc = config.flightCam
    wantBlend = clamp((ang - fc.boatAngle) / fc.boatRamp, 0, 1) * fc.boatBlend
    // framing: the half field of view that is actually limiting (vertical or horizontal)
    const vh = cam.fov * DEG * 0.5
    const hh = Math.atan(Math.tan(vh) * cam.aspect)
    const half = Math.min(vh, hh)
    const allowed = fc.frameFill * half
    const pullMax = fc.framePull0 + fc.framePullPerL * ropeL
    if (ang > allowed) st.pullI += clamp(((ang - allowed) / half) * 14, 0, 14) * dt
    else if (ang < allowed * 0.85) st.pullI -= 2 * dt
    st.pullI = clamp(st.pullI, 0, pullMax)
    spring(st.pull, st.pullI, fc.frameStiff, dt)
    st.raise = st.pull.x * fc.frameRaise
  } else {
    st.pullI = 0
    spring(st.pull, 0, 2, dt)
    st.raise = 0
  }
  spring(st.boatW, wantBlend, 2, dt)
  if (boat) {
    const w = st.boatW.x
    _look.x += (boat.x - _look.x) * w
    _look.y += (boat.y + 1 - _look.y) * w
    _look.z += (boat.z - _look.z) * w
  }

  // ---- roll follows the bank (up vector rotated about the view axis; + = right side down = clockwise)
  spring(st.roll, f.bank * p.bankFollow, p.rollStiff, dt)
  _view.subVectors(_look, cam.position).normalize()
  cam.up.set(0, 1, 0).applyAxisAngle(_view, st.roll.x)
  cam.lookAt(_look)

  // ---- shake
  st.shakeT += dt * config.camera.shakeFreq
  const speed01 = clamp(f.speed / p.fovSpeed, 0, 1.2)
  applyShake(cam, st.shakeT, speed01, f.tension)

  // ---- FOV: widens with speed; kicks on big accelerations (fast rise, slow fall) and on launch
  const tk = clamp((st.accel - p.accelThreshold) * p.fovKickAccel, 0, p.fovKickMax)
  st.kick += (tk - st.kick) * damp(tk > st.kick ? 6 : p.kickDecay, dt)
  const base = p.fovMin + (p.fovMax - p.fovMin) * clamp(f.speed / p.fovSpeed, 0, 1)
  spring(st.fov, base + st.kick, 4, dt)
  if (Math.abs(cam.fov - st.fov.x) > 0.01) {
    cam.fov = st.fov.x
    cam.updateProjectionMatrix()
  }
}

// ---------------------------------------------------------------------------------------------------------
// per-mode focus
// ---------------------------------------------------------------------------------------------------------
const _focus = mkFocus()

function ropeTension01(): number {
  return motion.tension
}

/** boat roll (+ = right side down) from its interpolated orientation in `_q` */
function boatBank(): number {
  _up.set(0, 1, 0).applyQuaternion(_qi.copy(_q).invert())
  return Math.asin(clamp(-_up.x, -1, 1))
}

/** Boat chase: behind and above the boat, along its (smoothed) heading. */
function boatCamera(cam: PerspectiveCamera, st: ChaseState, rawDt: number) {
  const body = world.towboat.body
  const a = loop.alpha
  _pos.lerpVectors(body.prevPos, body.pos, a)
  _q.slerpQuaternions(body.prevQuat, body.quat, a)
  _fwd.set(0, 0, -1).applyQuaternion(_q)
  const f = _focus
  f.x = _pos.x
  f.y = _pos.y
  f.z = _pos.z
  f.vx = body.vel.x
  f.vy = body.vel.y
  f.vz = body.vel.z
  f.hx = _fwd.x
  f.hz = _fwd.z
  f.nx = _fwd.x
  f.ny = _fwd.y
  f.nz = _fwd.z
  f.bank = boatBank()
  f.speed = world.towboat.speed
  f.tension = ropeTension01()
  chaseSolve(cam, st, config.followCam, f, rawDt, null, 0)
}

/**
 * Glider chase: behind and above the glider, along its velocity heading. Looks ahead of and above it, keeps the
 * boat in frame when it can (pull back / raise, scaled by the rope length), rolls with the bank, and after a wipeout
 * holds where it was and looks at the splash.
 */
function gliderCamera(cam: PerspectiveCamera, st: ChaseState, rawDt: number) {
  const dt = Math.min(Math.max(rawDt, 1e-4), 0.1)
  const a = loop.alpha
  const gl = world.tow.glider
  const gstate = world.game.state
  const boat = world.towboat.body
  _bt.lerpVectors(boat.prevPos, boat.pos, a)

  if (gstate === 'CRASHED' && !st.hold) {
    st.hold = true
    st.holdX = cam.position.x
    st.holdY = cam.position.y
    st.holdZ = cam.position.z
  }
  if (gstate !== 'CRASHED') {
    if (st.hold) st.init = false // snap the springs to the respawned rider (the pose blend hides the cut)
    st.hold = false
  }
  if (st.hold) {
    const y = softFloor(st.holdY, heightAt(st.holdX, st.holdZ, world.time) + config.flightCam.minClearance, config.camera.waterSoftness)
    cam.position.set(st.holdX, y, st.holdZ)
    cam.up.set(0, 1, 0)
    cam.lookAt(world.game.crashPos.x, world.game.crashPos.y + 1, world.game.crashPos.z)
    st.lastGState = gstate
    st.shakeT += dt
    return
  }

  const f = _focus
  if (gl.active) {
    _pos.lerpVectors(gl.body.prevPos, gl.body.pos, a)
    f.x = _pos.x
    f.y = _pos.y
    f.z = _pos.z
    f.vx = gl.body.vel.x
    f.vy = gl.body.vel.y
    f.vz = gl.body.vel.z
    _q.slerpQuaternions(gl.body.prevQuat, gl.body.quat, a)
    _fwd.set(0, 0, -1).applyQuaternion(_q)
    f.hx = _fwd.x
    f.hz = _fwd.z
    f.nx = _fwd.x
    f.ny = _fwd.y
    f.nz = _fwd.z
    f.bank = gl.bank
    f.speed = gl.airspeed
  } else {
    f.x = riderView.chest.x
    f.y = riderView.chest.y
    f.z = riderView.chest.z
    f.vx = boat.vel.x
    f.vy = boat.vel.y
    f.vz = boat.vel.z
    _q.slerpQuaternions(boat.prevQuat, boat.quat, a)
    _fwd.set(0, 0, -1).applyQuaternion(_q)
    f.hx = _fwd.x
    f.hz = _fwd.z
    f.nx = _fwd.x
    f.ny = _fwd.y
    f.nz = _fwd.z
    f.bank = boatBank()
    f.speed = world.towboat.speed
  }
  f.tension = ropeTension01()
  chaseSolve(cam, st, config.flightCam, f, rawDt, gl.active ? _bt : null, world.tow.rope.L)
}

// ---------------------------------------------------------------------------------------------------------
// tow camera
// ---------------------------------------------------------------------------------------------------------
class TowState {
  init = false
  yaw = mkSpr()
  fx = mkSpr()
  fy = mkSpr()
  fz = mkSpr()
  fov = mkSpr(62)
  shakeT = 0
}
const _boat = new Vector3()
const _far = new Vector3()

/**
 * Tow camera: behind and above the boat, framing both the boat and the far end of the rope. It looks at a
 * point weighted toward the far end; distance and height grow with rope length and kite altitude.
 */
function towCamera(cam: PerspectiveCamera, st: TowState, rawDt: number) {
  const c = config.towCam
  const dt = Math.min(Math.max(rawDt, 1e-4), 0.1)
  const a = loop.alpha
  const tow = world.tow
  const body = world.towboat.body
  _boat.lerpVectors(body.prevPos, body.pos, a)
  _q.slerpQuaternions(body.prevQuat, body.quat, a)
  _fwd.set(0, 0, -1).applyQuaternion(_q)
  const flat = Math.hypot(_fwd.x, _fwd.z)
  const targetYaw = flat > 0.2 ? Math.atan2(-_fwd.x, -_fwd.z) : st.yaw.x
  tow.rope.renderPoint(tow.rope.n, a, _far)
  const w = tow.mode !== 'docked' ? c.farWeight : 0
  const tx = _boat.x + (_far.x - _boat.x) * w
  const ty = _boat.y + (_far.y - _boat.y) * w
  const tz = _boat.z + (_far.z - _boat.z) * w
  if (!st.init) {
    st.yaw.x = targetYaw
    st.yaw.v = 0
    st.fx.x = tx
    st.fy.x = ty
    st.fz.x = tz
    st.fx.v = st.fy.v = st.fz.v = 0
    st.fov.x = cam.fov
    st.fov.v = 0
    st.init = true
  }
  springAngle(st.yaw, targetYaw, c.yawFollow, dt)
  spring(st.fx, tx, c.follow, dt)
  spring(st.fy, ty, c.follow, dt)
  spring(st.fz, tz, c.follow, dt)

  const L = tow.rope.L
  const alt = tow.mode !== 'docked' ? Math.max(0, _far.y - heightAt(_far.x, _far.z, world.time)) : 0
  const back = c.back0 + c.backPerL * L
  const height = c.height0 + c.heightPerL * L + c.heightPerAlt * alt
  const fx = -Math.sin(st.yaw.x)
  const fz = -Math.cos(st.yaw.x)
  const cx = st.fx.x - fx * back
  const cz = st.fz.x - fz * back
  const cy = softFloor(st.fy.x + height, heightAt(cx, cz, world.time) + c.minClearance, config.camera.waterSoftness)
  cam.position.set(cx, cy, cz)
  cam.lookAt(st.fx.x, st.fy.x + 0.5, st.fz.x)
  st.shakeT += dt * config.camera.shakeFreq
  applyShake(cam, st.shakeT, clamp(world.towboat.speed / config.followCam.fovSpeed, 0, 1.2), ropeTension01())
  // wider lens for long lines
  spring(st.fov, clamp(60 + L * 0.12, 60, 74), 2.5, dt)
  if (Math.abs(cam.fov - st.fov.x) > 0.01) {
    cam.fov = st.fov.x
    cam.updateProjectionMatrix()
  }
}

// ---------------------------------------------------------------------------------------------------------
// the rig
// ---------------------------------------------------------------------------------------------------------
/** Blend between camera modes / game states: the pose at the switch fades into the new camera's pose. */
class Blend {
  t = 1
  readonly pos = new Vector3()
  readonly quat = new Quaternion()
  fov = 60
  lastMode = ''
  lastSerial = -1
  have = false
}

/**
 * Camera modes. `glider` (default in flight) and `chase` (boat) are cinematic spring cameras; `tow` frames the
 * rope; `inspect` / `debug` are orbit cameras. `C` cycles (see SimRunner). Switching mode or game state
 * blends the camera pose over `config.camera.blendTime`.
 */
export function CameraRig({ mode }: { mode: CameraMode }) {
  const controls = useRef<ElementRef<typeof OrbitControls>>(null)
  const st = useMemo(
    () => ({
      boat: new ChaseState(),
      glider: new ChaseState(),
      tow: new TowState(),
      blend: new Blend(),
      inspectInit: false,
    }),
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
    sampleMotion(rawDt)
    const cam = camera as PerspectiveCamera
    const bl = st.blend
    const serial = world.game.serial
    // start a blend when the mode or the game state changed (from the pose the camera has right now)
    if (bl.have && (bl.lastMode !== mode || bl.lastSerial !== serial) && config.camera.blendTime > 0) {
      bl.t = 0
      bl.pos.copy(cam.position)
      bl.quat.copy(cam.quaternion)
      bl.fov = cam.fov
    }
    bl.lastMode = mode
    bl.lastSerial = serial
    cam.up.set(0, 1, 0)

    const solved = mode === 'glider' || mode === 'chase' || mode === 'tow'
    if (mode === 'glider') {
      st.boat.init = false
      st.tow.init = false
      st.inspectInit = false
      gliderCamera(cam, st.glider, rawDt)
    } else if (mode === 'chase') {
      st.glider.init = false
      st.glider.hold = false
      st.tow.init = false
      st.inspectInit = false
      boatCamera(cam, st.boat, rawDt)
    } else if (mode === 'tow') {
      st.boat.init = false
      st.glider.init = false
      st.glider.hold = false
      st.inspectInit = false
      towCamera(cam, st.tow, rawDt)
    } else {
      st.boat.init = st.glider.init = st.tow.init = false
      st.glider.hold = false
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
      } else st.inspectInit = false
      if (cam.fov !== 60) {
        cam.fov = 60
        cam.updateProjectionMatrix()
      }
    }
    bl.have = true

    if (solved && bl.t < 1) {
      bl.t = Math.min(1, bl.t + Math.min(rawDt, 0.1) / Math.max(1e-3, config.camera.blendTime))
      const w = smooth01(bl.t)
      cam.position.lerpVectors(bl.pos, cam.position, w)
      _q.copy(cam.quaternion)
      cam.quaternion.slerpQuaternions(bl.quat, _q, w)
      const fov = bl.fov + (cam.fov - bl.fov) * w
      if (Math.abs(fov - cam.fov) > 0.01) {
        cam.fov = fov
        cam.updateProjectionMatrix()
      }
    } else if (!solved) bl.t = 1
  })

  if (mode === 'inspect') {
    return <OrbitControls key="inspect" ref={controls} makeDefault minDistance={1} maxDistance={30} enableDamping={false} />
  }
  if (mode === 'debug') {
    return <OrbitControls key="debug" makeDefault target={debugTarget} maxPolarAngle={Math.PI / 2 - 0.02} minDistance={2} maxDistance={400} />
  }
  return null
}
