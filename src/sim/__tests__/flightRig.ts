import { config } from '../../game/config'
import { channelTerrain } from '../maps/channel'
import type { Collider, Gate, MapDef } from '../maps/types'
import { World } from '../world'

export const DT = 1 / 60

/** a long straight deep channel along -Z (spawn at the origin, heading -Z), for flight measurements and detection tests */
export function straightMap(gates: Gate[] = [], colliders: Collider[] = []): MapDef {
  const ground = channelTerrain({ path: [{ x: 0, z: 400 }, { x: 0, z: -3000 }], width: 400, bedY: -90, bankY: 3, slope: 6 })
  return {
    id: 'venice',
    name: 'flight rig',
    spawn: { x: 0, z: 0, yaw: 0 },
    groundHeightAt: ground,
    bounds: { minX: -400, maxX: 400, minZ: -3000, maxZ: 400 },
    colliders,
    openSea: false,
    gates,
  }
}

/** the real path: World (map + gates + game flow + tow) driven only through `world.game.input` */
export class Rig {
  readonly w = new World()
  constructor(map: MapDef) {
    this.w.setMapDef(map)
  }
  get g() {
    return this.w.tow.glider
  }
  get boat() {
    return this.w.towboat
  }
  get input() {
    return this.w.game.input
  }
  step() {
    this.w.step(DT)
    this.input.action = false
  }
  /** run up to `seconds`; stops early when `until` returns true */
  run(seconds: number, until?: () => boolean, each?: () => void): boolean {
    const n = Math.round(seconds / DT)
    for (let i = 0; i < n; i++) {
      this.step()
      each?.()
      if (until?.()) return true
    }
    return false
  }
  /** full throttle until the launch speed, Space, wait for TOWED */
  launch() {
    this.input.leverDir = 1
    this.run(40, () => this.boat.speed > config.game.launchSpeed + 0.5)
    this.input.action = true
    this.step()
    this.run(4, () => this.w.game.state === 'TOWED')
  }
  /** distance travelled from the spawn along the route (straight map: -z) */
  get dist() {
    return -this.boat.body.pos.z
  }
}
