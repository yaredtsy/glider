import { useFrame } from '@react-three/fiber'
import { Euler } from 'three'
import { world } from '../sim/world'
import { heightAt } from '../sim/waves'

/**
 * Debug / screenshot aid only: `?uwdebug=depth,pitchDeg,speed` (for example `?uwdebug=8,-45,10`) pins the tow boat at that depth
 * below the surface with that pitch, moving along its nose at that speed. It overwrites the boat body every frame before the
 * sim steps, so the real chase camera and the under-water look can be seen without flying the real dive. Absent in normal play.
 */
const param = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('uwdebug') : null
const spec = param ? param.split(',').map(Number) : null
const _eu = new Euler()

export function UnderwaterDebug() {
  useFrame(() => {
    if (!spec) return
    const [depth = 6, pitchDeg = 0, speed = 8] = spec
    const b = world.towboat.body
    const pitch = (pitchDeg * Math.PI) / 180
    b.quat.setFromEuler(_eu.set(pitch, 0, 0))
    b.prevQuat.copy(b.quat)
    b.pos.y = heightAt(b.pos.x, b.pos.z, world.time) - depth
    b.prevPos.copy(b.pos)
    b.vel.set(0, Math.sin(pitch) * speed, -Math.cos(pitch) * speed)
    b.angVel.set(0, 0, 0)
  }, -2)
  return null
}
