import { afterAll, describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { GateRun } from '../gates'
import { Collision, makeHit } from '../collide'
import { MAPS, MAP_IDS } from '../maps'
import type { Gate } from '../maps/types'
import { seaFloorHeight, setActiveGround } from '../seabed'

afterAll(() => setActiveGround(seaFloorHeight))

const DT = 1 / 60
const boat = new Vector3()
const glider = { active: true, crashed: false, body: { pos: new Vector3() } }
const mk = (kind: Gate['kind'], x = 0, y = 2, z = -10, yaw = 0): Gate => ({ x, y, z, yaw, w: 10, h: 6, kind })
/** move the boat / glider to (x, y, z) and step the run once */
function put(run: GateRun, gates: Gate[], b: [number, number, number], g?: [number, number, number]) {
  boat.set(...b)
  if (g) glider.body.pos.set(...g)
  run.step(DT, gates, boat, glider)
}
function pass(run: GateRun, gates: Gate[], who: 'boat' | 'glider', x = 0, y = 2, z = -10) {
  const f = (zz: number): [number, number, number] => [x, y, zz]
  if (who === 'boat') {
    put(run, gates, f(z + 1), [0, 500, 500])
    put(run, gates, f(z - 1), [0, 500, 500])
  } else {
    put(run, gates, [0, 500, 500], f(z + 1))
    put(run, gates, [0, 500, 500], f(z - 1))
  }
}

describe('GateRun', () => {
  it('passes with the right body only', () => {
    const gates = [mk('fly'), mk('boat')]
    const r = new GateRun()
    pass(r, gates, 'boat') // boat on a fly gate: no
    expect(r.next).toBe(0)
    pass(r, gates, 'glider')
    expect(r.next).toBe(1)
    pass(r, gates, 'glider') // glider on a boat gate: no
    expect(r.next).toBe(1)
    pass(r, gates, 'boat')
    expect(r.next).toBe(2)
    expect(r.finished).toBe(true)
  })

  it('an inactive or crashed glider does not count', () => {
    const gates = [mk('fly')]
    const r = new GateRun()
    glider.crashed = true
    pass(r, gates, 'glider')
    glider.crashed = false
    glider.active = false
    pass(r, gates, 'glider')
    glider.active = true
    expect(r.next).toBe(0)
  })

  it('a crossing the wrong way does not count; a rotated gate uses its own forward', () => {
    const gates = [mk('boat')]
    const r = new GateRun()
    put(r, gates, [0, 2, -11])
    put(r, gates, [0, 2, -9]) // heading +Z
    expect(r.next).toBe(0)
    // yaw pi/2: forward = -X
    const g2 = [mk('boat', 0, 2, 0, Math.PI / 2)]
    const r2 = new GateRun()
    put(r2, g2, [1, 2, 0])
    put(r2, g2, [-1, 2, 0])
    expect(r2.next).toBe(1)
    const r3 = new GateRun()
    put(r3, g2, [-1, 2, 0])
    put(r3, g2, [1, 2, 0])
    expect(r3.next).toBe(0)
  })

  it('outside the rectangle does not count', () => {
    const gates = [mk('boat')]
    const r = new GateRun()
    pass(r, gates, 'boat', 5.5) // w = 10
    pass(r, gates, 'boat', 0, 5.5) // h = 6, centre 2
    pass(r, gates, 'boat', 0, -1.5)
    expect(r.next).toBe(0)
    pass(r, gates, 'boat', 4.5, 4.5)
    expect(r.next).toBe(1)
  })

  it('dive gates count for the boat or the glider, below y = 0 only', () => {
    const gates = [mk('dive', 0, -5, -10), mk('dive', 0, -5, -30)]
    const r = new GateRun()
    pass(r, gates, 'boat', 0, -5, -10)
    expect(r.next).toBe(1)
    pass(r, gates, 'glider', 0, -5, -30)
    expect(r.next).toBe(2)
    const high = [{ ...mk('dive'), y: 2 }]
    const r2 = new GateRun()
    pass(r2, high, 'glider')
    expect(r2.next).toBe(0)
  })

  it('out-of-order gates are ignored', () => {
    const gates = [mk('boat', 0, 2, -10), mk('boat', 0, 2, -30)]
    const r = new GateRun()
    pass(r, gates, 'boat', 0, 2, -30)
    expect(r.next).toBe(0)
    expect(r.running).toBe(false)
    pass(r, gates, 'boat', 0, 2, -10)
    expect(r.next).toBe(1)
  })

  it('the timer starts at gate 0 and stops at the last gate', () => {
    const gates = [mk('boat', 0, 2, -10), mk('boat', 0, 2, -30), mk('boat', 0, 2, -50)]
    const r = new GateRun()
    for (let i = 0; i < 30; i++) put(r, gates, [0, 2, 0])
    expect(r.elapsed).toBe(0)
    pass(r, gates, 'boat', 0, 2, -10)
    expect(r.running).toBe(true)
    for (let i = 0; i < 60; i++) put(r, gates, [0, 2, -20])
    expect(r.elapsed).toBeGreaterThan(0.99)
    pass(r, gates, 'boat', 0, 2, -30)
    pass(r, gates, 'boat', 0, 2, -50)
    expect(r.finished).toBe(true)
    expect(r.running).toBe(false)
    const t = r.elapsed
    for (let i = 0; i < 60; i++) put(r, gates, [0, 2, -70])
    expect(r.elapsed).toBe(t)
  })

  it('reset clears the run; a jump is not a crossing', () => {
    const gates = [mk('boat')]
    const r = new GateRun()
    pass(r, gates, 'boat')
    expect(r.finished).toBe(true)
    r.reset()
    expect(r.next).toBe(0)
    expect(r.finished).toBe(false)
    expect(r.elapsed).toBe(0)
    put(r, gates, [0, 2, 400]) // teleport across the plane
    put(r, gates, [0, 2, -400])
    expect(r.next).toBe(0)
  })
})

describe('map gates', () => {
  const hit = makeHit()
  const p = new Vector3()
  for (const id of MAP_IDS) {
    if (id === 'sea') continue
    it(`${id}: 6-10 gates, clear of colliders, sane heights`, () => {
      const map = MAPS[id]
      expect(map.gates.length).toBeGreaterThanOrEqual(6)
      expect(map.gates.length).toBeLessThanOrEqual(10)
      const col = new Collision()
      col.setMap(map)
      map.gates.forEach((g, i) => {
        const tag = `${id} gate ${i} (${g.kind})`
        const c = Math.cos(g.yaw)
        const s = Math.sin(g.yaw)
        const pts: [number, number][] = [[0, 0]]
        for (const u of [-1, 1]) for (const v of [-1, 1]) pts.push([u * (g.w / 2 - 1), v * (g.h / 2 - 1)])
        for (const [u, v] of pts) {
          p.set(g.x + u * c, g.y + v, g.z - u * s)
          expect(col.sphere(p, 0.05, hit), `${tag} point ${u},${v} inside a solid`).toBe(false)
        }
        const lo = g.y - g.h / 2
        const hi = g.y + g.h / 2
        for (const u of [-1, 0, 1]) {
          const gx = g.x + u * (g.w / 2) * c
          const gz = g.z - u * (g.w / 2) * s
          const ground = map.groundHeightAt(gx, gz)
          expect(ground, `${tag} ground at u=${u}`).toBeLessThan(lo - 0.5)
        }
        if (g.kind === 'fly') {
          expect(g.y).toBeGreaterThanOrEqual(6)
          expect(g.y).toBeLessThanOrEqual(60)
        }
        if (g.kind === 'boat') {
          expect(g.y).toBeGreaterThanOrEqual(1)
          expect(g.y).toBeLessThanOrEqual(2)
        }
        if (g.kind === 'dive') expect(hi).toBeLessThan(-2)
      })
    })
  }
})
