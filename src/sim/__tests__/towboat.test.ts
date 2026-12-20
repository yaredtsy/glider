import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { config } from '../../game/config'
import { TowBoat } from '../towboat'
import { heightAt } from '../waves'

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

  it('reaches top speed ~28 m/s (100 km/h, +-5 %) at full throttle and accelerates punchily but not instantly', () => {
    const boat = new TowBoat()
    boat.controls.throttle = 1
    let s5 = 0
    let t20 = -1
    run(boat, 20, (t) => {
      if (Math.abs(t - 5) < DT / 2) s5 = boat.speed
      if (t20 < 0 && boat.speed >= 20) t20 = t
    })
    console.log(`[towboat] speed@5s=${s5.toFixed(1)} 0-20 at ${t20.toFixed(2)}s top=${boat.speed.toFixed(1)} planing=${boat.planing.toFixed(2)}`)
    expect(boat.speed).toBeGreaterThan(28 * 0.95)
    expect(boat.speed).toBeLessThan(28 * 1.05)
    expect(s5).toBeGreaterThanOrEqual(22)
    // not instant: 0-20 m/s takes most of a second on the hull alone (the 1 s player throttle ramp comes on top)
    expect(t20).toBeGreaterThan(0.8)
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

  /** full throttle, boat alone: settle 30 s, then sample 20 s of ground speed and of the hull height vs the surface */
  function steadiness(sea: number) {
    config.waves.seaState = sea
    const boat = new TowBoat()
    boat.controls.throttle = 1
    const t0 = run(boat, 30)
    let mn = 1e9
    let mx = -1e9
    let sum = 0
    let n = 0
    let devSum = 0
    let yMin = 1e9
    let yMax = -1e9
    run(
      boat,
      20,
      (t) => {
        const v = Math.hypot(boat.body.vel.x, boat.body.vel.z)
        mn = Math.min(mn, v)
        mx = Math.max(mx, v)
        sum += v
        devSum += Math.abs(boat.body.pos.y - heightAt(boat.body.pos.x, boat.body.pos.z, t))
        yMin = Math.min(yMin, boat.body.pos.y)
        yMax = Math.max(yMax, boat.body.pos.y)
        n++
      },
      t0,
    )
    return { p2p: mx - mn, mean: sum / n, meanDev: devSum / n, yRange: yMax - yMin }
  }

  it('boat speed does not depend on the waves: full-throttle peak-to-peak <= 1.0 m/s at sea 0.2, <= 4 m/s at sea 1, mean within 3 % of calm', () => {
    const calm = steadiness(0)
    const small = steadiness(0.2)
    const rough = steadiness(1)
    console.log(`[towboat] steadiness calm mean ${calm.mean.toFixed(2)} | sea 0.2 p2p ${small.p2p.toFixed(2)} mean ${small.mean.toFixed(2)} | sea 1 p2p ${rough.p2p.toFixed(2)} mean ${rough.mean.toFixed(2)} dev ${rough.meanDev.toFixed(2)} yRange ${rough.yRange.toFixed(2)}`)
    expect(calm.p2p).toBeLessThan(0.05)
    // limits scaled with the top speed (24 -> 39 m/s, x1.6): 0.6 -> 1.0 m/s (still ~2.6 % of the speed), 2.5 -> 4 m/s
    expect(small.p2p).toBeLessThanOrEqual(1.0)
    // sea 1 = 3 m crests at 39 m/s: the hull really leaves the water there
    expect(rough.p2p).toBeLessThanOrEqual(4)
    expect(Math.abs(small.mean - calm.mean)).toBeLessThan(0.03 * calm.mean)
    expect(Math.abs(rough.mean - calm.mean)).toBeLessThan(0.03 * calm.mean)
  })

  it('still rides the waves at sea 1: follows the surface height and is not frozen flat', () => {
    const rough = steadiness(1)
    console.log(`[towboat] rides waves: mean |y - surface| ${rough.meanDev.toFixed(2)} y range ${rough.yRange.toFixed(2)}`)
    expect(rough.meanDev).toBeLessThan(0.75)
    expect(rough.yRange).toBeGreaterThan(0.8)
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
