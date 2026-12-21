import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { MathUtils, Quaternion, Vector3, type Group } from 'three'
import { config } from '../game/config'
import { loop } from '../game/loop'
import { world } from '../sim/world'
import { buildRider } from './riderModel'
import { riderView } from './riderView'

const _fwd = new Vector3()
const _bp = new Vector3()
const _bq = new Quaternion()
const _gp = new Vector3()
const _gq = new Quaternion()
const _o = new Vector3()
const _pp = new Vector3()

const smooth01 = (x: number) => {
  const t = MathUtils.clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}

/**
 * The rider (with the glider on the back). The group IS the rig root (origin between the feet, standing frame).
 * - RIDING: on the tow boat's plate (boat interpolated transform).
 * - LAUNCHING / TOWED / DOCKING / CRASHED: follows the glider body. The rig's glider frame is the body frame
 *   pitched up by (1 - pose) * 90 deg (a standing rider has the glider on his back, vertical), so the root
 *   orientation is exactly the body quaternion, and the root sits at body - R * (hips->CG + pelvis height).
 * - the first ~0.2 s of LAUNCHING blends from the plate transform to the body transform.
 */
export function RiderGliderRig() {
  const group = useRef<Group>(null)
  const rig = useMemo(() => buildRider(), [])

  useFrame(() => {
    const g = group.current
    if (!g) return
    const a = loop.alpha
    const boat = world.towboat.body
    _bp.lerpVectors(boat.prevPos, boat.pos, a)
    _bq.slerpQuaternions(boat.prevQuat, boat.quat, a)
    // plate pose
    _pp.copy(world.towboat.plateStandPoint).applyQuaternion(_bq).add(_bp)
    const gl = world.tow.glider
    const st = world.game.state
    if (st === 'RIDING' || !gl.active) {
      g.position.copy(_pp)
      g.quaternion.copy(_bq)
    } else {
      _gp.lerpVectors(gl.body.prevPos, gl.body.pos, a)
      _gq.slerpQuaternions(gl.body.prevQuat, gl.body.quat, a)
      gl.hipsToCg(_o)
      _o.y += world.rider.pelvisHeight()
      _o.applyQuaternion(_gq)
      _gp.sub(_o)
      const w = st === 'LAUNCHING' ? smooth01(world.game.stateTime / Math.max(1e-3, config.game.launchBlend)) : 1
      if (w < 1) {
        g.position.lerpVectors(_pp, _gp, w)
        g.quaternion.slerpQuaternions(_bq, _gq, w)
      } else {
        g.position.copy(_gp)
        g.quaternion.copy(_gq)
      }
    }
    rig.update(world.rider)
    // anchors for the inspect camera (matrices are current: the transform was set just above)
    rig.chest.updateWorldMatrix(true, false)
    riderView.chest.setFromMatrixPosition(rig.chest.matrixWorld)
    rig.root.getWorldDirection(_fwd) // +Z of the rider (backwards)
    const n = Math.hypot(_fwd.x, _fwd.z) || 1
    riderView.fx = -_fwd.x / n
    riderView.fz = -_fwd.z / n
    for (let i = 0; i < 2; i++) {
      rig.glider.tips[i].updateWorldMatrix(true, false)
      riderView.tips[i].setFromMatrixPosition(rig.glider.tips[i].matrixWorld)
      rig.hands[i].updateWorldMatrix(true, false)
      riderView.hands[i].setFromMatrixPosition(rig.hands[i].matrixWorld)
    }
    riderView.anchors = true
  })

  return (
    <group ref={group}>
      <primitive object={rig.root} />
    </group>
  )
}
