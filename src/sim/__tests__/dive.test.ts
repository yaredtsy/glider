import { Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { config } from '../../game/config'
import { buildRider } from '../../render/riderModel'
import { computeRenderWingPose, computeWingPose, featherSpread, keyQuat, makeWingPose, type JointName } from '../gliderKinematics'
import { RiderState } from '../rider'

const JOINTS: JointName[] = ['shoulder', 'elbow', 'wrist']
const FOLDS = [0, 0.1, 0.3, 0.45, 0.6, 0.85, 1]

describe('dive pose', () => {
  it('dive = 0 gives exactly the fold pose (joint quaternions)', () => {
    for (const f of FOLDS) {
      const a = computeWingPose(f)
      const b = computeWingPose(f, makeWingPose(), 0)
      for (const j of JOINTS) expect(b[j].equals(a[j])).toBe(true)
    }
  })

  it('fold endpoints are still the config keyframes', () => {
    const g = config.glider
    const p0 = computeWingPose(0)
    const p1 = computeWingPose(1)
    const q = new Quaternion()
    for (const j of JOINTS) {
      expect(p0[j].angleTo(keyQuat(g.keyPacked, j, q))).toBeLessThan(1e-6)
      expect(p1[j].angleTo(keyQuat(g.keyOpen, j, q))).toBeLessThan(1e-6)
    }
  })

  it('dive = 1 reaches keyDive from any fold', () => {
    const q = new Quaternion()
    for (const f of FOLDS) {
      const p = computeWingPose(f, makeWingPose(), 1)
      for (const j of JOINTS) expect(p[j].angleTo(keyQuat(config.glider.keyDive, j, q))).toBeLessThan(1e-6)
    }
  })

  it("stagger: at a small dive the shoulder has moved but the hand has not", () => {
    const base = computeWingPose(1)
    const p = computeWingPose(1, makeWingPose(), 0.2)
    expect(p.shoulder.angleTo(base.shoulder)).toBeGreaterThan(1e-3)
    expect(p.wrist.angleTo(base.wrist)).toBeLessThan(1e-9)
  })

  it('rig at dive = 0 matches the rig with no dive field touched (all object transforms)', () => {
    const snap = (dive: number | null, fold: number) => {
      const rig = buildRider()
      const r = new RiderState()
      r.fold = fold
      r.pose = 1
      if (dive !== null) r.dive = dive
      r.updateAttachments()
      rig.update(r)
      const out: number[] = []
      rig.root.traverse((o) => out.push(...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray(), o.visible ? 1 : 0))
      out.push(...r.gripLeft.toArray(), ...r.gripRight.toArray())
      return out
    }
    for (const f of [0, 0.5, 1]) expect(snap(0, f)).toEqual(snap(null, f))
  })

  it('dive = 1 tucks the hands to the tuck points and phases are ordered', () => {
    const r = new RiderState()
    r.pose = 1
    r.dive = 1
    r.updateAttachments()
    const t = config.glider.dive.body.gripTuck
    expect(r.gripLeft.distanceTo(new Vector3(...t[0]))).toBeLessThan(1e-9)
    expect(r.gripRight.distanceTo(new Vector3(...t[1]))).toBeLessThan(1e-9)
    const d = config.glider.dive
    expect(d.shoulder[0]).toBeLessThan(d.elbow[0])
    expect(d.elbow[0]).toBeLessThan(d.wrist[0])
  })

  it('render-only wing pose: endpoints are the render keyframes, and the shared physics keyframes are not used for them', () => {
    const g = config.glider
    const q = new Quaternion()
    const p0 = computeRenderWingPose(0)
    const p1 = computeRenderWingPose(1)
    const pd = computeRenderWingPose(0.3, makeWingPose(), 1)
    for (const j of JOINTS) {
      expect(p0[j].angleTo(keyQuat(g.render.keyPacked, j, q))).toBeLessThan(1e-6)
      expect(p1[j].angleTo(keyQuat(g.render.keyOpen, j, q))).toBeLessThan(1e-6)
      expect(pd[j].angleTo(keyQuat(g.keyDive, j, q))).toBeLessThan(1e-6)
    }
  })

  it('feather spread is untouched by dive', () => {
    expect(featherSpread(1, 0.5)).toBe(1)
  })
})
