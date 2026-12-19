import { describe, expect, it } from 'vitest'
import { Box3, Vector3 } from 'three'
import { RiderState } from '../rider'
import { buildRider } from '../../render/riderModel'

describe('rider rig', () => {
  it('builds and poses without NaN; sane proportions', () => {
    const rig = buildRider()
    const r = new RiderState()
    const box = new Box3()
    const size = new Vector3()
    for (const [fold, pose, lean] of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 1], [0.5, 0.5, -1]]) {
      r.fold = fold
      r.pose = pose
      r.lean = lean
      r.bodyLeanFwd = 0.1
      r.bodyLeanSide = -0.1
      rig.update(r)
      rig.root.updateMatrixWorld(true)
      rig.root.traverse((o) => {
        expect(Number.isFinite(o.position.x + o.position.y + o.position.z)).toBe(true)
        expect(Number.isFinite(o.quaternion.x + o.quaternion.w)).toBe(true)
      })
      box.setFromObject(rig.root)
      box.getSize(size)
      expect(size.y).toBeGreaterThan(0.5)
    }
    r.fold = 0
    r.pose = 0
    r.lean = 0
    r.bodyLeanFwd = r.bodyLeanSide = 0
    rig.update(r)
    rig.root.updateMatrixWorld(true)
    box.setFromObject(rig.root)
    expect(box.max.y).toBeGreaterThan(1.6)
    expect(box.max.y).toBeLessThan(1.95)
    expect(box.min.y).toBeGreaterThan(-0.05)
  })
})
