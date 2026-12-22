import { afterAll, describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { config } from '../../game/config'
import { FIRE_KEYS, readPlayerInput } from '../../game/controls'
import { input } from '../../game/input'
import { makePlayerInput } from '../../game/stateMachine'
import { Collision, makeHit } from '../collide'
import { MAPS, MAP_IDS } from '../maps'
import { BOB, GATE_CLEAR, COLLIDER_CLEAR, TARGETS_PER_KIND, WATER_CLEAR, nearGate, targetsFor } from '../maps/targets'
import type { TargetDef } from '../maps/targets'
import type { MapDef } from '../maps/types'
import { seaFloorHeight, setActiveGround } from '../seabed'
import { Shooter } from '../shooting'
import type { ShotBody } from '../shooting'
import { World } from '../world'
import { Rig, straightMap } from './flightRig'

afterAll(() => setActiveGround(seaFloorHeight))

const DT = 1 / 60
const hit = makeHit()
const q = (pitchDeg = 0) => new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), (pitchDeg * Math.PI) / 180)
const body = (x: number, y: number, z: number, pitchDeg = 0): ShotBody => ({ pos: new Vector3(x, y, z), quat: q(pitchDeg), vel: new Vector3() })

/** a Shooter over fake bodies: the glider (flying) at `g`, the boat at `b` */
function rig(map: MapDef, g: ShotBody | null, b: ShotBody) {
  const col = new Collision()
  col.setMap(map)
  const game = { state: 'TOWED', input: { fire: false } }
  const glider = { active: g !== null, crashed: false, body: g ?? body(0, 500, 0) }
  const s = new Shooter({ boat: { body: b }, glider, game, collision: col })
  let t = 0
  return {
    s,
    game,
    glider,
    run(seconds: number) {
      for (let i = 0; i < Math.round(seconds / DT); i++) s.step(DT, (t += DT))
    },
  }
}
const air = (x: number, y: number, z: number): TargetDef => ({ x, y, z, r: 1.6, kind: 'air' })
const water = (x: number, y: number, z: number): TargetDef => ({ x, y, z, r: 1.5, kind: 'water' })

describe('targets', () => {
  for (const id of MAP_IDS) {
    it(`${id}: 6 above + 6 under water, clear of the ground, colliders and gates`, () => {
      const map = MAPS[id]
      const ts = targetsFor(id)
      expect(ts.filter((t) => t.kind === 'air').length).toBe(TARGETS_PER_KIND)
      expect(ts.filter((t) => t.kind === 'water').length).toBe(TARGETS_PER_KIND)
      const col = new Collision()
      col.setMap(map)
      const p = new Vector3()
      for (const t of ts) {
        const bob = BOB[t.kind]
        const g = map.groundHeightAt(t.x, t.z)
        for (const dy of [-bob, 0, bob]) {
          const y = t.y + dy
          expect(col.sphere(p.set(t.x, y, t.z), t.r + COLLIDER_CLEAR - 0.01, hit), `${id} ${t.kind} ${t.x.toFixed(0)},${t.z.toFixed(0)} hits scenery`).toBe(false)
          if (t.kind === 'water') {
            expect(y + t.r, 'under the surface').toBeLessThanOrEqual(-WATER_CLEAR + 1e-6)
            expect(y - t.r - g, 'above the bed').toBeGreaterThanOrEqual(WATER_CLEAR - 1e-6)
          } else {
            expect(y - t.r, 'above the water').toBeGreaterThanOrEqual(2)
            expect(y - t.r, 'above the ground').toBeGreaterThan(g)
          }
        }
        for (const gt of map.gates) expect(nearGate(gt, t.x, t.y, t.z, t.r + GATE_CLEAR - 0.01), 'in a gate').toBe(false)
      }
      // some air targets are low enough for the boat's deck, some high
      const airs = ts.filter((t) => t.kind === 'air')
      expect(Math.min(...airs.map((t) => t.y))).toBeLessThanOrEqual(6)
      expect(Math.max(...airs.map((t) => t.y))).toBeGreaterThanOrEqual(20)
    })
  }

  it('open sea targets stay clear of the far landmarks', () => {
    const w = new World()
    for (const t of targetsFor('sea')) for (const l of w.landmarks) expect(Math.hypot(t.x - l.x, t.z - l.z)).toBeGreaterThan(l.radius + 10)
  })
})

describe('fire key', () => {
  const held = (input as unknown as { held: Set<string> }).held
  const pressed = (input as unknown as { pressed: Set<string> }).pressed
  it('Ctrl (either side) and F fire; a tap between steps is not lost', () => {
    const inp = makePlayerInput()
    readPlayerInput(inp)
    expect(inp.fire).toBe(false)
    for (const k of FIRE_KEYS) {
      held.add(k)
      readPlayerInput(inp)
      expect(inp.fire, k).toBe(true)
      held.delete(k)
      // pressed and released before the step: the edge still counts
      pressed.add(k)
      readPlayerInput(inp)
      expect(inp.fire, k + ' tap').toBe(true)
      pressed.clear()
    }
    expect(FIRE_KEYS).toEqual(expect.arrayContaining(['ControlLeft', 'ControlRight', 'KeyF']))
    readPlayerInput(inp)
    expect(inp.fire).toBe(false)
  })
})

describe('Shooter', () => {
  it('holding fire shoots every fireInterval', () => {
    const r = rig(MAPS.sea, null, body(0, 0, 0))
    r.s.setTargets([])
    r.game.input.fire = true
    r.run(1)
    const expected = 1 / config.shooting.fireInterval
    expect(r.s.shots).toBeGreaterThanOrEqual(Math.floor(expected))
    expect(r.s.shots).toBeLessThanOrEqual(Math.ceil(expected) + 1)
    // a single-step tap fires once
    const r2 = rig(MAPS.sea, null, body(0, 0, 0))
    r2.s.setTargets([])
    r2.game.input.fire = true
    r2.run(DT)
    r2.game.input.fire = false
    r2.run(1)
    expect(r2.s.shots).toBe(1)
  })

  it('the boat pops an air target ahead; a miss does not', () => {
    const r = rig(MAPS.sea, null, body(0, 6, 0))
    r.s.setTargets([air(0, 6, -60), air(80, 6, -60)])
    r.game.input.fire = true
    r.run(1)
    expect(r.s.targets[0].alive).toBe(false)
    expect(r.s.targets[1].alive).toBe(true)
    expect(r.s.airDown).toBe(1)
    expect(r.s.score).toBe(config.shooting.scoreAir)
    expect(r.s.hitSerial).toBe(1)
  })

  it('a boat under water pops a water target', () => {
    const r = rig(MAPS.sea, null, body(0, -4, 0))
    r.s.setTargets([water(0, -4, -50)])
    r.game.input.fire = true
    r.run(1.5)
    expect(r.s.waterDown).toBe(1)
    expect(r.s.score).toBe(config.shooting.scoreWater)
  })

  it('a shot from the air into the water works', () => {
    // glider at 12 m with the nose 24 deg down, target 5 m down 38 m ahead: the bolt goes through the surface
    const r = rig(MAPS.sea, body(0, 12, 0, -24), body(0, 500, 0))
    r.s.setTargets([water(0, -5, -38)])
    r.game.input.fire = true
    r.run(1.5)
    expect(r.s.waterDown).toBe(1)
    // flying level the same target is missed: no aim assist, the player has to aim at it
    const level = rig(MAPS.sea, body(0, 12, 0), body(0, 500, 0))
    level.s.setTargets([water(0, -5, -38)])
    level.game.input.fire = true
    level.run(1.5)
    expect(level.s.waterDown).toBe(0)
  })

  it('no aim assist: a target a little off the nose line is missed', () => {
    const r = rig(MAPS.sea, null, body(0, 6, 0))
    r.s.setTargets([air(5, 6, -60)])
    r.game.input.fire = true
    r.run(1)
    expect(r.s.shots).toBeGreaterThan(3)
    expect(r.s.targets[0].alive).toBe(true)
  })

  it('the glider is the shooter while it flies, else the boat', () => {
    // glider far off to the side; the boat sits in line with the target, but the glider fires
    const r = rig(MAPS.sea, body(300, 40, 0), body(0, 6, 0))
    r.s.setTargets([air(0, 6, -60)])
    r.game.input.fire = true
    r.run(1)
    expect(r.s.srcBoat).toBe(false)
    expect(r.s.airDown).toBe(0)
    // glider down: the boat fires
    r.glider.active = false
    r.run(1)
    expect(r.s.srcBoat).toBe(true)
    expect(r.s.airDown).toBe(1)
  })

  it('no firing while crashed', () => {
    const r = rig(MAPS.sea, null, body(0, 0, 0))
    r.s.setTargets([air(0, 6, -60)])
    r.game.state = 'CRASHED'
    r.game.input.fire = true
    r.run(1)
    expect(r.s.shots).toBe(0)
    expect(r.s.targets[0].alive).toBe(true)
  })

  it('a wall in between: the bolt stops, the target behind survives', () => {
    const walled: MapDef = { ...MAPS.sea, colliders: [{ kind: 'box', cx: 0, cy: 10, cz: -25, hx: 20, hy: 20, hz: 2, yaw: 0 }] }
    const r = rig(walled, null, body(0, 4, 0))
    r.s.setTargets([air(0, 4, -60)])
    r.game.input.fire = true
    r.run(2)
    expect(r.s.shots).toBeGreaterThan(5)
    expect(r.s.targets[0].alive).toBe(true)
    // the bolts died on the wall (none left past it)
    for (let i = 0; i < r.s.bAlive.length; i++) if (r.s.bAlive[i]) expect(r.s.bz[i]).toBeGreaterThan(-28)
    // without the wall the same shot pops it
    const r2 = rig(MAPS.sea, null, body(0, 4, 0))
    r2.s.setTargets([air(0, 4, -60)])
    r2.game.input.fire = true
    r2.run(1)
    expect(r2.s.targets[0].alive).toBe(false)
  })

  it('reset restores targets, bolts and score', () => {
    const r = rig(MAPS.sea, null, body(0, 6, 0))
    r.s.setTargets([air(0, 6, -60), water(10, -4, -60)])
    r.game.input.fire = true
    r.run(1)
    expect(r.s.score).toBeGreaterThan(0)
    r.s.reset()
    expect(r.s.score).toBe(0)
    expect(r.s.airDown + r.s.waterDown).toBe(0)
    expect(r.s.targets.every((t) => t.alive)).toBe(true)
    expect(r.s.bAlive.every((b) => b === 0)).toBe(true)
  })

  it('targets bob gently', () => {
    const r = rig(MAPS.sea, null, body(0, 0, 0))
    r.s.setTargets([air(0, 10, -100)])
    let lo = Infinity
    let hi = -Infinity
    for (let i = 0; i < 600; i++) {
      r.run(DT)
      lo = Math.min(lo, r.s.targets[0].y)
      hi = Math.max(hi, r.s.targets[0].y)
    }
    expect(hi - lo).toBeGreaterThan(0.3)
    expect(hi - lo).toBeLessThanOrEqual(2 * BOB.air + 1e-6)
  })
})

describe('firing does not touch the physics', () => {
  it('the boat and the towed glider move identically with and without shooting', () => {
    const run = (fire: boolean) => {
      const rg = new Rig(straightMap())
      rg.launch()
      rg.input.pitch = 1
      rg.input.fire = fire
      rg.run(6)
      return [rg.boat.body.pos.toArray(), rg.g.body.pos.toArray(), rg.g.body.quat.toArray()]
    }
    expect(run(true)).toEqual(run(false))
  })

  it('the world fires through its own input and resets the shooter', () => {
    const w = new World()
    // the boat's deck gun points level just above the water
    w.shooter.setTargets([air(0, 0.5, -40)])
    w.game.input.fire = true
    for (let i = 0; i < 90; i++) w.step(DT)
    expect(w.shooter.airDown).toBe(1)
    w.reset()
    expect(w.shooter.airDown).toBe(0)
    expect(w.shooter.targets[0].alive).toBe(true)
  })
})
