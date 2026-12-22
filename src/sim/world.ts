import { Quaternion, Vector3 } from 'three'
import { config } from '../game/config'
import { applyBuoyancy, buoyancyParamsFor, hullPoints, type BuoyancyParams } from './buoyancy'
import { GameFlow } from '../game/stateMachine'
import { RigidBody } from './rigidBody'
import { RiderState } from './rider'
import { TowBoat } from './towboat'
import { TowSystem } from './tow'
import { heightAt } from './waves'
import { Collision, collideBoat, collideGlider } from './collide'
import { applyMapEnv } from '../game/mapEnv'
import { getMap, MAPS } from './maps'
import type { MapDef, MapId } from './maps'
import { setActiveGround } from './seabed'
import { GateRun } from './gates'
import { Shooter } from './shooting'

export interface Buoy {
  body: RigidBody
  /** visual only */
  hasFlag: boolean
  points: Vector3[]
  buoyancy: BuoyancyParams
  /** reset pose seed */
  home: { x: number; z: number; yaw: number }
}

export interface Landmark {
  x: number
  z: number
  radius: number
  height: number
  kind: 'cone' | 'rock'
  seed: number
}

const BUOY_COUNT = 20
const BUOY_AREA = 200 // half-extent of the scatter area (m)
const BUOY_CLEAR = 18 // keep the spawn area clear (m)
/** angular water damping per kg (N m s/rad/kg) */
const BUOY_ANG_DAMP = 1.2
/** righting torque per kg per rad (weighted keel) */
const BUOY_RIGHTING = 12
/** buoys farther than this from the boat (m) skip the rigid-body physics: they just ride the surface height, refreshed every BUOY_FAR_EVERY steps */
const BUOY_NEAR = 140
const BUOY_FAR_EVERY = 6
const BUOY_SIZE = { radius: 0.32, height: 0.9 }

/** Small deterministic PRNG so resets are repeatable. */
function mulberry32(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const _g = new Vector3()
const _pos = new Vector3()
const _quat = new Quaternion()
const AXIS_Y = new Vector3(0, 1, 0)
const _up = new Vector3()

export class World {
  time = 0
  towboat = new TowBoat()
  rider = new RiderState()
  tow = new TowSystem(this.towboat, this.rider)
  game = new GameFlow(this.towboat, this.rider, this.tow)
  buoys: Buoy[] = []
  /** Static scenery for orientation (no physics). */
  landmarks: Landmark[] = []
  /** the active map (ground, spawn, colliders, env); `setMap` swaps it */
  map: MapDef = MAPS.sea
  readonly collision = new Collision()
  /** the timed gate run over `map.gates` */
  readonly gates = new GateRun()
  /** bolts and targets (`map` targets, stepped after the collisions; firing never touches a body) */
  readonly shooter = new Shooter({ boat: this.towboat, glider: this.tow.glider, game: this.game, collision: this.collision })
  /** open-sea extras, kept so switching back to an `openSea` map restores them */
  private seaBuoys: Buoy[] = []
  private seaLandmarks: Landmark[] = []

  constructor() {
    const rnd = mulberry32(2024)
    while (this.buoys.length < BUOY_COUNT) {
      const x = (rnd() * 2 - 1) * BUOY_AREA
      const z = (rnd() * 2 - 1) * BUOY_AREA
      if (Math.hypot(x, z) < BUOY_CLEAR) continue
      const mass = 40 + rnd() * 20
      const points = hullPoints(BUOY_SIZE.radius * 2.6, BUOY_SIZE.radius * 2.6, -BUOY_SIZE.height / 2)
      const body = new RigidBody(mass, RigidBody.boxInertia(mass, 0.7, BUOY_SIZE.height, 0.7).multiplyScalar(1.5))
      this.buoys.push({
        body,
        hasFlag: rnd() < 0.4,
        points,
        buoyancy: buoyancyParamsFor(mass, points.length, config.buoyancy, config.sim.gravity),
        home: { x, z, yaw: rnd() * Math.PI * 2 },
      })
    }
    // Large far-off landmarks, spread around the compass.
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + rnd() * 0.5
      const dist = 330 + rnd() * 180
      this.landmarks.push({
        x: Math.cos(ang) * dist,
        z: Math.sin(ang) * dist,
        radius: 35 + rnd() * 45,
        height: 30 + rnd() * 60,
        kind: i % 2 === 0 ? 'cone' : 'rock',
        seed: rnd(),
      })
    }
    this.seaBuoys = this.buoys
    this.seaLandmarks = this.landmarks
    this.collision.setMap(this.map)
    this.shooter.setMap(this.map)
    this.reset()
  }

  /** Switch to a map: ground, colliders, env, open-sea extras; then reset the run. */
  setMap(id: MapId) {
    this.setMapDef(getMap(id))
  }

  setMapDef(def: MapDef) {
    this.map = def
    setActiveGround(def.groundHeightAt)
    this.collision.setMap(def)
    this.shooter.setMap(def)
    this.buoys = def.openSea ? this.seaBuoys : []
    this.landmarks = def.openSea ? this.seaLandmarks : []
    applyMapEnv(def)
    this.reset()
  }

  reset() {
    this.time = 0
    const sp = this.map.spawn
    // the boat rests on the water at the spawn, heading `yaw` (yaw 0 = the old default pose: identity quaternion)
    _pos.set(sp.x, heightAt(sp.x, sp.z, 0) - config.towboat.bottomY - config.buoyancy.draft, sp.z)
    if (sp.yaw !== 0) this.towboat.reset(_pos, _quat.setFromAxisAngle(AXIS_Y, sp.yaw))
    else this.towboat.reset(_pos)
    this.rider.reset()
    this.tow.reset()
    this.game.reset()
    this.gates.reset()
    this.shooter.reset()
    for (const b of this.buoys) {
      _pos.set(b.home.x, heightAt(b.home.x, b.home.z, 0) + BUOY_SIZE.height / 2 - config.buoyancy.draft, b.home.z)
      _quat.setFromAxisAngle(AXIS_Y, b.home.yaw)
      b.body.reset(_pos, _quat)
    }
  }

  private stepCount = 0

  step(dt: number) {
    const g = config.sim.gravity
    this.game.step(dt, this.time)
    this.tow.step(dt, this.time)
    collideBoat(this.collision, this.towboat)
    collideGlider(this.collision, this.tow.glider)
    this.gates.step(dt, this.map.gates, this.towboat.body.pos, this.tow.glider)
    this.shooter.step(dt, this.time)
    const bp = this.towboat.body.pos
    const k = this.stepCount++
    for (let bi = 0; bi < this.buoys.length; bi++) {
      const b = this.buoys[bi]
      const dx = b.body.pos.x - bp.x
      const dz = b.body.pos.z - bp.z
      if (dx * dx + dz * dz > BUOY_NEAR * BUOY_NEAR) {
        // far LOD: nobody can see the bobbing detail, so no rigid-body step; follow the surface height and stay upright
        b.body.prevPos.copy(b.body.pos)
        if ((k + bi) % BUOY_FAR_EVERY === 0) {
          b.body.pos.y = heightAt(b.body.pos.x, b.body.pos.z, this.time) + BUOY_SIZE.height / 2 - config.buoyancy.draft
          b.body.vel.set(0, 0, 0)
          b.body.angVel.set(0, 0, 0)
        }
        continue
      }
      // buoyancy params depend on tunables; recompute so leva changes apply live
      b.buoyancy = buoyancyParamsFor(b.body.mass, b.points.length, config.buoyancy, g, b.buoyancy)
      _g.set(0, -b.body.mass * g, 0)
      b.body.addForce(_g)
      applyBuoyancy(b.body, b.points, b.buoyancy, this.time)
      // weighted keel: righting torque toward upright (up x worldUp)
      _up.set(0, 1, 0).applyQuaternion(b.body.quat)
      b.body.addTorque(_g.crossVectors(_up, AXIS_Y).multiplyScalar(BUOY_RIGHTING * b.body.mass))
      b.body.addTorque(_g.copy(b.body.angVel).multiplyScalar(-BUOY_ANG_DAMP * b.body.mass))
      b.body.integrate(dt)
    }
    this.time += dt
  }
}

export const world = new World()
