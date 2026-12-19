import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { config } from '../../game/config'
import { TowBoat } from '../towboat'

const DT = 1 / 60
const UP = new Vector3(0, 1, 0)
const _v = new Vector3()

function rng(seed: number) {
  let a = seed
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0
    return a / 4294967296
  }
}

/** Run the boat; `each` gets the time before every step. Returns the final time. */
function run(boat: TowBoat, seconds: number, each?: (t: number) => void, t0 = 0) {
  const n = Math.round(seconds / DT)
  let t = t0
  for (let i = 0; i < n; i++) {
    each?.(t)
    boat.step(DT, t)
    t += DT
  }
  return t
}

const upDot = (b: TowBoat) => _v.copy(UP).applyQuaternion(b.body.quat).dot(UP)

let savedSea = 1
beforeEach(() => {
  savedSea = config.waves.seaState
  config.waves.seaState = 0
})
afterEach(() => {
  config.waves.seaState = savedSea
})

describe('TowBoat', () => {
  it('floats level at rest near the rest draft', () => {
    const boat = new TowBoat()
    boat.body.pos.y += 0.5 // drop from a bit above
    boat.body.prevPos.copy(boat.body.pos)
    run(boat, 8)
    const draft = -(boat.body.pos.y + config.towboat.bottomY)
    expect(Math.abs(draft - config.buoyancy.draft)).toBeLessThan(0.03)
    expect(upDot(boat)).toBeGreaterThan(0.999)
    expect(boat.body.vel.length()).toBeLessThan(0.05)
  })

  it('reaches top speed ~24 m/s and accelerates punchily', () => {
    const boat = new TowBoat()
    boat.controls.throttle = 1
    let s5 = 0
    let t20 = -1
    run(boat, 20, (t) => {
      if (Math.abs(t - 5) < DT / 2) s5 = boat.speed
      if (t20 < 0 && boat.speed >= 20) t20 = t
    })
    console.log(`[towboat] speed@5s=${s5.toFixed(1)} 0-20 at ${t20.toFixed(2)}s top=${boat.speed.toFixed(1)} planing=${boat.planing.toFixed(2)}`)
    expect(boat.speed).toBeGreaterThan(24 * 0.85)
    expect(boat.speed).toBeLessThan(24 * 1.15)
    expect(s5).toBeGreaterThanOrEqual(15)
  })

  for (const side of [1, -1]) {
    it(`turns ${side > 0 ? 'right' : 'left'} and leans into the turn at ~18 m/s`, () => {
      const boat = new TowBoat()
      boat.body.vel.set(0, 0, -18)
      boat.controls.throttle = 0.8
      const t0 = run(boat, 3) // settle at speed
      boat.controls.steer = side
      let yawSum = 0
      let spdSum = 0
      let n = 0
      let rightY = 0
      run(
        boat,
        4,
        (t) => {
          if (t > t0 + 1.5) {
            yawSum += boat.body.angVel.y
            spdSum += boat.speed
            n++
          }
          rightY = _v.set(1, 0, 0).applyQuaternion(boat.body.quat).y
        },
        t0,
      )
      const yawRate = yawSum / n
      const radius = spdSum / n / Math.abs(yawRate)
      console.log(`[towboat] turn side=${side} yawRate=${yawRate.toFixed(2)} speed=${(spdSum / n).toFixed(1)} radius=${radius.toFixed(1)} rightY=${rightY.toFixed(3)}`)
      // right steer => negative yaw about +Y (heading -Z turns toward +X)
      expect(Math.sign(yawRate)).toBe(-side)
      // lean into the turn: right turn => right-hand vector tilts down (negative y)
      expect(Math.sign(rightY)).toBe(-side)
      expect(Math.abs(rightY)).toBeGreaterThan(0.05)
      expect(radius).toBeGreaterThan(10)
      expect(radius).toBeLessThan(35)
    })
  }

  it('survives 60 s of random driving at seaState 1', () => {
    config.waves.seaState = 1
    const boat = new TowBoat()
    const r = rng(7)
    let thr = 0
    let str = 0
    let minUp = 1
    let maxAbsY = 0
    let bad = false
    let maxSpeed = 0
    run(boat, 60, (t) => {
      if (Math.floor(t * 60) % 90 === 0) {
        thr = r() < 0.8 ? r() : -r()
        str = (r() - 0.5) * 2
        if (r() < 0.4) str = Math.sign(str)
        if (r() < 0.4) thr = 1
      }
      boat.controls.throttle = thr
      boat.controls.steer = str
      const p = boat.body.pos
      if (!Number.isFinite(p.x + p.y + p.z + boat.body.quat.x + boat.body.quat.w)) bad = true
      minUp = Math.min(minUp, upDot(boat))
      maxAbsY = Math.max(maxAbsY, Math.abs(p.y))
      maxSpeed = Math.max(maxSpeed, boat.speed)
    })
    console.log(`[towboat] random: minUp=${minUp.toFixed(2)} max|y|=${maxAbsY.toFixed(2)} maxSpeed=${maxSpeed.toFixed(1)}`)
    expect(bad).toBe(false)
    expect(minUp).toBeGreaterThan(0.3)
    expect(maxAbsY).toBeLessThan(4)
  })

  it('full throttle straight at seaState 1 stays upright', () => {
    config.waves.seaState = 1
    const boat = new TowBoat()
    boat.controls.throttle = 1
    let minUp = 1
    run(boat, 30, () => {
      minUp = Math.min(minUp, upDot(boat))
    })
    console.log(`[towboat] straight sea1: minUp=${minUp.toFixed(3)} speed=${boat.speed.toFixed(1)}`)
    expect(minUp).toBeGreaterThan(0.8)
  })

  it('coasts to a stop with zero throttle', () => {
    const boat = new TowBoat()
    boat.controls.throttle = 1
    const t0 = run(boat, 15)
    expect(boat.speed).toBeGreaterThan(15)
    boat.controls.throttle = 0
    let tStop = -1
    run(
      boat,
      25,
      (t) => {
        if (tStop < 0 && boat.speed < 2) tStop = t - t0
      },
      t0,
    )
    console.log(`[towboat] coast: <2 m/s after ${tStop.toFixed(1)}s, final ${boat.speed.toFixed(2)}`)
    expect(boat.speed).toBeLessThan(2)
  })
})

describe('World buoys', () => {
  it('buoys stay afloat and upright for 30 s at seaState 1', async () => {
    config.waves.seaState = 1
    const { World } = await import('../world')
    const w = new World()
    expect(w.buoys.length).toBe(20)
    for (let i = 0; i < 60 * 30; i++) w.step(DT)
    for (const b of w.buoys) {
      const up = _v.copy(UP).applyQuaternion(b.body.quat).dot(UP)
      expect(up).toBeGreaterThan(0.5)
      expect(Math.abs(b.body.pos.y)).toBeLessThan(4)
    }
    expect(Number.isFinite(w.towboat.body.pos.y)).toBe(true)
  }, 30000) // 30 s of world sim: generous so a loaded machine does not trip the 5 s default
})
