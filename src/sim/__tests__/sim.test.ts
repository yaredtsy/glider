import { beforeEach, describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { config } from '../../game/config'
import { displace, heightAt, normalAt, packWaves, NUM_WAVES, WAVES, waterVelocityAt } from '../waves'
import { RigidBody } from '../rigidBody'
import { applyBuoyancy, buoyancyParamsFor, hullPoints } from '../buoyancy'

function rng(seed: number) {
  let a = seed
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0
    return a / 4294967296
  }
}

beforeEach(() => {
  config.waves.seaState = 1
})

describe('waves', () => {
  it('steepness sum at max sea state stays <= 0.85', () => {
    const sum = WAVES.reduce((a, w) => a + w.steepness, 0) * 1.5
    expect(sum).toBeLessThanOrEqual(0.85 + 1e-9)
  })

  for (const ss of [0.5, 1.0, 1.5]) {
    it(`heightAt matches displaced y within 2 cm (seaState ${ss})`, () => {
      config.waves.seaState = ss
      const r = rng(42)
      const p = { x: 0, y: 0, z: 0 }
      let worst = 0
      for (let i = 0; i < 2000; i++) {
        const x0 = (r() - 0.5) * 400
        const z0 = (r() - 0.5) * 400
        const t = r() * 100
        displace(x0, z0, t, p)
        worst = Math.max(worst, Math.abs(heightAt(p.x, p.z, t) - p.y))
      }
      expect(worst).toBeLessThan(0.02)
    })
  }

  it('normalAt is unit length and points up', () => {
    config.waves.seaState = 1.5
    const r = rng(7)
    const n = { x: 0, y: 0, z: 0 }
    for (let i = 0; i < 500; i++) {
      normalAt((r() - 0.5) * 300, (r() - 0.5) * 300, r() * 50, n)
      expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 6)
      expect(n.y).toBeGreaterThan(0.5)
    }
  })

  it('calm sea is flat', () => {
    config.waves.seaState = 0
    const n = { x: 0, y: 0, z: 0 }
    expect(heightAt(3, 4, 5)).toBe(0)
    normalAt(3, 4, 5, n)
    expect(n.y).toBeCloseTo(1, 9)
    waterVelocityAt(3, 4, 5, n)
    expect(Math.hypot(n.x, n.y, n.z)).toBe(0)
  })

  it('water velocity matches finite-difference of displacement', () => {
    const a = { x: 0, y: 0, z: 0 }
    const b = { x: 0, y: 0, z: 0 }
    const v = { x: 0, y: 0, z: 0 }
    const x0 = 12, z0 = -7, t = 3.3, h = 1e-5
    displace(x0, z0, t - h, a)
    displace(x0, z0, t + h, b)
    // velocity lookup is by displaced position
    displace(x0, z0, t, a)
    waterVelocityAt(a.x, a.z, t, v)
    const fx = (b.x - (displace(x0, z0, t - h, { x: 0, y: 0, z: 0 }).x)) / (2 * h)
    expect(v.x).toBeCloseTo(fx, 2)
  })

  it('packWaves fills 8 floats per wave', () => {
    const arr = new Float32Array(NUM_WAVES * 8)
    packWaves(arr)
    expect(arr[2]).toBeCloseTo(WAVES[0].k, 5)
    expect(arr[4]).toBeCloseTo(WAVES[0].amp, 5)
  })
})

describe('buoyancy', () => {
  it('350 kg box settles on calm water at the expected draft', () => {
    config.waves.seaState = 0
    const m = 350
    const w = 1.2, h = 0.9, l = 3.2
    const body = new RigidBody(m, RigidBody.boxInertia(m, w, h, l))
    const pts = hullPoints(w, l, -h / 2)
    expect(pts.length).toBe(8)
    const params = buoyancyParamsFor(m, 8, config.buoyancy, config.sim.gravity)
    body.reset(new Vector3(0, 1.5, 0))
    const dt = 1 / 60
    for (let i = 0; i < 20 * 60; i++) {
      body.force.set(0, -m * config.sim.gravity, 0)
      applyBuoyancy(body, pts, params, i * dt)
      body.integrate(dt)
    }
    expect(Number.isFinite(body.pos.y)).toBe(true)
    expect(body.vel.length()).toBeLessThan(0.01)
    expect(body.angVel.length()).toBeLessThan(0.01)
    const depth = -(body.pos.y - h / 2)
    const expected = (m * config.sim.gravity) / (8 * params.k)
    expect(Math.abs(depth - expected) / expected).toBeLessThan(0.05)
  })
})

describe('rigid body', () => {
  it('pure torque about a principal axis gives alpha = tau / I and keeps quaternion normalized', () => {
    const b = new RigidBody(10, new Vector3(2, 5, 3))
    const dt = 1 / 60
    const tau = 7
    const n = 60
    for (let i = 0; i < n; i++) {
      b.torque.set(0, tau, 0)
      b.integrate(dt)
      expect(b.quat.length()).toBeCloseTo(1, 9)
    }
    expect(b.angVel.y).toBeCloseTo((tau / 5) * n * dt, 9)
    expect(b.angVel.x).toBeCloseTo(0, 9)
    expect(b.angVel.z).toBeCloseTo(0, 9)
    // semi-implicit Euler angle ≈ ½ α t² (within discretisation error)
    const angle = 2 * Math.atan2(b.quat.y, b.quat.w)
    expect(angle).toBeCloseTo(0.5 * (tau / 5) * (n * dt) ** 2, 1)
  })

  it('force at a point produces torque and linear acceleration', () => {
    const b = new RigidBody(2, new Vector3(1, 1, 1))
    b.addForceAtPoint(new Vector3(0, 10, 0), new Vector3(1, 0, 0))
    expect(b.force.y).toBe(10)
    expect(b.torque.z).toBeCloseTo(10, 9) // r=(1,0,0) x F=(0,10,0) = (0,0,10)
    b.integrate(0.1)
    expect(b.vel.y).toBeCloseTo(0.5, 9)
  })
})
