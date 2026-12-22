import { describe, expect, it } from 'vitest'
import { Box3, BufferGeometry, CapsuleGeometry, Matrix4, Mesh, Object3D, SphereGeometry, Vector3 } from 'three'
import { RiderState } from '../rider'
import { buildRider, type RiderRig } from '../../render/riderModel'

/** flip to print the per-pose reports while tuning keyframes */
const DEBUG = false as boolean
const FOLDS = [0, 0.25, 0.45, 0.7, 1]
/** the unfold, every 0.05: the wing must never pass through the body */
const FINE_FOLDS = Array.from({ length: 21 }, (_, i) => i / 20)
const POSES = [0, 1]

function posed(rig: RiderRig, r: RiderState, fold: number, pose: number, lean = 0) {
  r.fold = fold
  r.pose = pose
  r.lean = lean
  r.bodyLeanFwd = r.bodyLeanSide = 0
  rig.update(r)
  rig.root.updateMatrixWorld(true)
}

/** world-space vertices of every mesh under the named groups */
function vertices(root: Object3D, groupName: string): Vector3[] {
  const out: Vector3[] = []
  root.traverse((o) => {
    if (o.name !== groupName) return
    o.traverse((m) => {
      const mesh = m as Mesh
      if (!mesh.isMesh) return
      const pos = mesh.geometry.getAttribute('position')
      for (let i = 0; i < pos.count; i++) out.push(new Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld))
    })
  })
  return out
}

/** convex body parts (capsules / spheres, any scale) tagged userData.body */
function bodyParts(root: Object3D) {
  const parts: { inv: Matrix4; kind: 'capsule' | 'sphere'; r: number; half: number; name: string }[] = []
  root.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh || !mesh.userData.body) return
    const g = mesh.geometry as BufferGeometry
    const inv = new Matrix4().copy(mesh.matrixWorld).invert()
    if (g instanceof CapsuleGeometry) parts.push({ inv, kind: 'capsule', r: g.parameters.radius, half: g.parameters.height / 2, name: 'capsule' })
    else if (g instanceof SphereGeometry) parts.push({ inv, kind: 'sphere', r: g.parameters.radius, half: 0, name: 'sphere' })
  })
  return parts
}

function penetrations(rig: RiderRig, verts: Vector3[]) {
  const parts = bodyParts(rig.root)
  const p = new Vector3()
  let worst = 0
  let count = 0
  for (const v of verts) {
    for (const b of parts) {
      p.copy(v).applyMatrix4(b.inv)
      const cy = Math.max(-b.half, Math.min(b.half, p.y))
      const d = Math.hypot(p.x, p.y - cy, p.z)
      // 12% shrink: skimming contact is fine, going through the body is not
      if (d < b.r * 0.88) {
        count++
        worst = Math.max(worst, 1 - d / b.r)
        break
      }
    }
  }
  return { count, worst }
}

describe('rider + glider rig', () => {
  const rig = buildRider()
  const r = new RiderState()

  it('builds and poses without NaN at all sampled folds and poses', () => {
    for (const pose of POSES)
      for (const fold of FOLDS)
        for (const lean of [0, 1, -1]) {
          posed(rig, r, fold, pose, lean)
          rig.root.traverse((o) => {
            expect(Number.isFinite(o.position.x + o.position.y + o.position.z)).toBe(true)
            expect(Number.isFinite(o.quaternion.x + o.quaternion.y + o.quaternion.z + o.quaternion.w)).toBe(true)
            expect(Number.isFinite(o.scale.x + o.scale.y + o.scale.z)).toBe(true)
          })
        }
  })

  it('rider is about 1.8 m tall standing', () => {
    posed(rig, r, 0, 0)
    const box = new Box3().setFromObject(rig.root)
    // the packed wing tops rise above the head; measure the body only
    const body = new Box3()
    rig.root.traverse((o) => {
      if ((o as Mesh).isMesh && o.userData.body) body.expandByObject(o)
    })
    expect(box.min.y).toBeGreaterThan(-0.05)
    expect(body.max.y).toBeGreaterThan(1.65)
    expect(body.max.y).toBeLessThan(1.9)
  })

  it('open span is 2.45-2.8 m (standing and prone; the winglets are canted up, which shortens the 2.64 m flat span)', () => {
    for (const pose of POSES) {
      posed(rig, r, 1, pose)
      const v = vertices(rig.glider.root, 'wing')
      const xs = v.map((p) => p.x)
      const span = Math.max(...xs) - Math.min(...xs)
      if (DEBUG) console.log('span pose', pose, span.toFixed(3))
      expect(span).toBeGreaterThan(2.45)
      expect(span).toBeLessThan(2.8)
    }
  })

  it('PACKED standing: wings hang down the flanks behind the back plane, tops below the head (not raised)', () => {
    posed(rig, r, 0, 0)
    const wing = vertices(rig.glider.root, 'wing')
    // head top = top of the helmet
    let head = -Infinity
    rig.root.traverse((o) => {
      const m = o as Mesh
      if (m.isMesh && m.geometry instanceof SphereGeometry && Math.abs(m.geometry.parameters.radius - 0.125) < 1e-6) head = Math.max(head, new Box3().setFromObject(m).max.y)
    })
    const top = Math.max(...wing.map((p) => p.y))
    // feather tips: the vertices farthest from their root are the lowest ones; every wing vertex must be behind the back plane
    const backPlane = 0.1
    const minZ = Math.min(...wing.map((p) => p.z))
    if (DEBUG) console.log('packed: head top', head.toFixed(2), 'wing top', top.toFixed(2), 'min z', minZ.toFixed(2))
    expect(top).toBeLessThan(head - 0.1)
    expect(minZ).toBeGreaterThan(backPlane)
  })

  it('no wing or empennage intersects the body, head or cable mount in any sampled pose', () => {
    const report: string[] = []
    let total = 0
    for (const pose of POSES)
      for (const fold of FINE_FOLDS) {
        posed(rig, r, fold, pose)
        const wing = vertices(rig.glider.root, 'wing')
        const tail = vertices(rig.root, 'empennage')
        const pen = penetrations(rig, [...wing, ...tail])
        // cable mount keep-out (glider frame): the red block + ring above the spine
        const inv = new Matrix4().copy(rig.glider.root.matrixWorld).invert()
        let mount = 0
        for (const v of wing) {
          const g = v.clone().applyMatrix4(inv)
          if (Math.abs(g.x) < 0.065 && g.y > 0.23 && g.y < 0.45 && g.z > -0.53 && g.z < -0.37) mount++
        }
        report.push(`pose ${pose} fold ${fold}: body verts ${pen.count} (worst ${pen.worst.toFixed(2)}), mount ${mount}`)
        total += mount + pen.count
      }
    if (DEBUG) console.log(report.join('\n'))
    expect(total).toBe(0)
  })
})
