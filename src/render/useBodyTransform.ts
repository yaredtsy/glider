import { useFrame } from '@react-three/fiber'
import { Quaternion, Vector3, type Object3D } from 'three'
import { loop } from '../game/loop'
import type { RigidBody } from '../sim/rigidBody'

const _p = new Vector3()
const _q = new Quaternion()

/** Each frame, place `ref` at the pose interpolated between the body's previous and current sim state. */
export function useBodyTransform(ref: { current: Object3D | null }, body: RigidBody) {
  useFrame(() => {
    const o = ref.current
    if (!o) return
    const a = loop.alpha
    _p.lerpVectors(body.prevPos, body.pos, a)
    _q.slerpQuaternions(body.prevQuat, body.quat, a)
    o.position.copy(_p)
    o.quaternion.copy(_q)
  })
}
