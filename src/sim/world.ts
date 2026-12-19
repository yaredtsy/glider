import { Quaternion, Vector3 } from 'three'
import { config } from '../game/config'
import { applyBuoyancy, buoyancyParamsFor, hullPoints, type BuoyancyParams } from './buoyancy'
import { RigidBody } from './rigidBody'

export interface TestBox {
  body: RigidBody
  /** x width, y height, z length */
  size: [number, number, number]
  color: string
  points: Vector3[]
  buoyancy: BuoyancyParams
}

const SPECS: { size: [number, number, number]; mass: number; color: string }[] = [
  { size: [1, 0.5, 2], mass: 120, color: '#e4572e' },
  { size: [1.2, 0.8, 3], mass: 350, color: '#f3a712' }, // tow-boat sized
  { size: [0.6, 0.6, 0.6], mass: 40, color: '#a8c256' },
  { size: [2, 0.4, 2], mass: 200, color: '#29b6f6' },
  { size: [0.8, 0.8, 1.6], mass: 90, color: '#b36bd6' },
  { size: [1.5, 0.6, 1.0], mass: 150, color: '#f06292' },
]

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
const _euler = new Vector3()
const AXIS_X = new Vector3(1, 0, 0)
const AXIS_Y = new Vector3(0, 1, 0)
const AXIS_Z = new Vector3(0, 0, 1)
const _q2 = new Quaternion()

export class World {
  time = 0
  boxes: TestBox[] = []

  constructor() {
    for (const s of SPECS) {
      const [w, h, l] = s.size
      const body = new RigidBody(s.mass, RigidBody.boxInertia(s.mass, w, h, l))
      const points = hullPoints(w, l, -h / 2)
      this.boxes.push({
        body,
        size: s.size,
        color: s.color,
        points,
        buoyancy: buoyancyParamsFor(s.mass, points.length, config.buoyancy, config.sim.gravity),
      })
    }
    this.reset()
  }

  reset() {
    const rnd = mulberry32(1234)
    this.time = 0
    this.boxes.forEach((b, i) => {
      const ang = (i / this.boxes.length) * Math.PI * 2 + rnd() * 0.8
      const r = 6 + rnd() * 19
      _pos.set(Math.cos(ang) * r, 2 + rnd() * 2, Math.sin(ang) * r)
      _euler.set((rnd() - 0.5) * 0.9, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.9)
      _quat.setFromAxisAngle(AXIS_Y, _euler.y)
      _quat.multiply(_q2.setFromAxisAngle(AXIS_X, _euler.x))
      _quat.multiply(_q2.setFromAxisAngle(AXIS_Z, _euler.z))
      b.body.reset(_pos, _quat)
    })
  }

  step(dt: number) {
    const g = config.sim.gravity
    for (const b of this.boxes) {
      // buoyancy params depend on tunables; recompute so leva changes apply live
      b.buoyancy = buoyancyParamsFor(b.body.mass, b.points.length, config.buoyancy, g, b.buoyancy)
      _g.set(0, -b.body.mass * g, 0)
      b.body.addForce(_g)
      applyBuoyancy(b.body, b.points, b.buoyancy, this.time)
      b.body.integrate(dt)
    }
    this.time += dt
  }
}

export const world = new World()
