import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, MathUtils, Points, ShaderMaterial, Vector3 } from 'three'
import { useQuality } from '../game/quality'
import { heightAt } from '../sim/waves'
import { world } from '../sim/world'
import { uwConfig } from './underwaterConfig'
import { bubbleFragmentShader, bubbleVertexShader } from './underwaterShader'
import { riderView } from './riderView'

const LEVEL_INDEX = { low: 0, medium: 1, high: 2 } as const
const BUBBLE = 0
const SPRAY = 1
const GLOW = 2
const smooth01 = (x: number) => {
  const t = MathUtils.clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}
const rnd = Math.random

const _n = new Vector3()
const _a = new Vector3()

/** a point emitter: remembers where it was so fast movers lay an even trail instead of a dotted line */
class Emitter {
  has = false
  acc = 0
  readonly last = new Vector3()
}

/**
 * Pooled bubbles, white-water spray and cyan glow (one Points object, ring buffer, no per-frame allocation):
 *  - the boat's hydrojet nozzle and stern while under water (rate follows throttle and speed)
 *  - the rider's wing tips and hands while folded and moving: thin streams that trail back and drift up, plus a short cyan glow
 *  - a burst of bubbles under, and spray over, the surface whenever the boat or the rider crosses it (entry and breach)
 * Particles live in world space, so the camera flies through its own trail. Nothing here is visible above water except the
 * crossing spray.
 */
export function UnderwaterFx() {
  const level = useQuality((s) => s.level)
  const li = LEVEL_INDEX[level]
  const pool = useMemo(() => {
    const n = uwConfig.bubbles.pool[li]
    const pos = new Float32Array(n * 3)
    const data = new Float32Array(n * 3)
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(pos, 3).setUsage(DynamicDrawUsage))
    g.setAttribute('aData', new BufferAttribute(data, 3).setUsage(DynamicDrawUsage))
    const mat = new ShaderMaterial({
      uniforms: { uPx: { value: 800 } },
      vertexShader: bubbleVertexShader,
      fragmentShader: bubbleFragmentShader,
      transparent: true,
      depthWrite: false,
    })
    const pts = new Points(g, mat)
    pts.frustumCulled = false
    pts.visible = false
    return {
      pts,
      n,
      pos,
      data,
      vel: new Float32Array(n * 3),
      age: new Float32Array(n),
      life: new Float32Array(n), // 0 = free
      size: new Float32Array(n),
      kind: new Uint8Array(n),
      next: 0,
      alive: 0,
      boatN: new Emitter(),
      boatS: new Emitter(),
      tipL: new Emitter(),
      tipR: new Emitter(),
      handL: new Emitter(),
      handR: new Emitter(),
      boatUnder: false,
      gliderUnder: false,
      init: false,
    }
  }, [li])
  useEffect(
    () => () => {
      pool.pts.geometry.dispose()
      ;(pool.pts.material as ShaderMaterial).dispose()
    },
    [pool],
  )

  useFrame(({ gl, camera }, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const t = world.time
    const bc = uwConfig.bubbles
    const P = pool
    const spawn = (x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, kind: number) => {
      const i = P.next
      P.next = (i + 1) % P.n
      P.pos[i * 3] = x
      P.pos[i * 3 + 1] = y
      P.pos[i * 3 + 2] = z
      P.vel[i * 3] = vx
      P.vel[i * 3 + 1] = vy
      P.vel[i * 3 + 2] = vz
      P.age[i] = 0
      P.life[i] = life
      P.size[i] = size
      P.kind[i] = kind
    }
    const surf = (x: number, z: number) => heightAt(x, z, t)

    // ---- emission: a trail along the segment the emitter moved this frame
    const trail = (e: Emitter, x: number, y: number, z: number, rate: number, kind: number, jitter: number, size: number, life: number, bx: number, bz: number) => {
      if (!e.has) {
        e.has = true
        e.last.set(x, y, z)
        e.acc = 0
      }
      e.acc += rate * dt
      const n = Math.min(40, Math.floor(e.acc))
      e.acc -= Math.floor(e.acc)
      for (let k = 0; k < n; k++) {
        const f = (k + rnd()) / Math.max(1, n)
        const px = e.last.x + (x - e.last.x) * f
        const py = e.last.y + (y - e.last.y) * f
        const pz = e.last.z + (z - e.last.z) * f
        spawn(
          px + (rnd() - 0.5) * jitter * 0.3,
          py + (rnd() - 0.5) * jitter * 0.3,
          pz + (rnd() - 0.5) * jitter * 0.3,
          bx + (rnd() - 0.5) * jitter,
          (rnd() - 0.3) * jitter * 0.6,
          bz + (rnd() - 0.5) * jitter,
          size * (0.6 + rnd() * 0.8),
          life * (0.6 + rnd() * 0.8),
          kind,
        )
      }
      e.last.set(x, y, z)
    }
    const burst = (x: number, z: number, vel: Vector3, entering: boolean) => {
      const sp = Math.hypot(vel.x, vel.y, vel.z)
      if (sp < 3) return
      const k = Math.min(bc.burstMax, sp / 12)
      const ys = surf(x, z)
      const nb = Math.floor(bc.burstBubbles * k * (entering ? 1.3 : 0.7))
      for (let i = 0; i < nb; i++) {
        _n.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize()
        const r = rnd() * 0.9
        spawn(x + _n.x * r, ys - 0.1 + _n.y * r * 0.7 - rnd() * 0.5, z + _n.z * r, _n.x * 2 + vel.x * 0.12, _n.y * 1.5 + 0.6, _n.z * 2 + vel.z * 0.12, 0.05 + rnd() * 0.11, 1.4 + rnd() * 1.6, BUBBLE)
      }
      const ns = Math.floor(bc.burstSpray * k * (entering ? 0.8 : 1.4))
      for (let i = 0; i < ns; i++) {
        const a = rnd() * 6.283
        const h = 1 + rnd() * 3.2
        spawn(x + Math.cos(a) * 0.3, ys + 0.05, z + Math.sin(a) * 0.3, Math.cos(a) * h + vel.x * 0.25, 3 + rnd() * 6 * k + (entering ? 0 : Math.max(0, vel.y) * 0.4), Math.sin(a) * h + vel.z * 0.25, 0.12 + rnd() * 0.3, 0.7 + rnd() * 0.9, SPRAY)
      }
    }

    const tb = world.towboat
    const bb = tb.body
    const gd = world.tow.glider
    const gb = gd.body
    const sBoat = Math.hypot(bb.vel.x, bb.vel.y, bb.vel.z)
    const boatUnder = tb.depth > 0.15
    if (!P.init) {
      P.boatUnder = boatUnder
      P.gliderUnder = false
      P.init = true
    } else if (boatUnder !== P.boatUnder) {
      P.boatUnder = boatUnder
      burst(bb.pos.x, bb.pos.z, bb.vel, boatUnder)
    }
    // boat: nozzle and stern
    if (boatUnder) {
      const s01 = smooth01(sBoat / 28)
      const thr = MathUtils.clamp(Math.abs(tb.controls.throttle), 0, 1)
      const nozzleRate = bc.nozzleRate * (0.2 + 0.8 * thr) * (0.3 + 0.7 * s01)
      _n.copy(tb.nozzlePoint).applyQuaternion(bb.quat).add(bb.pos)
      if (_n.y < surf(_n.x, _n.z) - 0.1) trail(P.boatN, _n.x, _n.y, _n.z, nozzleRate, BUBBLE, 0.9, 0.09, 2.2, -bb.vel.x * 0.12, -bb.vel.z * 0.12)
      else P.boatN.has = false
      _n.set(0, 0, 1.5).applyQuaternion(bb.quat).add(bb.pos)
      trail(P.boatS, _n.x, _n.y, _n.z, bc.sternRate * s01, BUBBLE, 0.7, 0.07, 1.6, 0, 0)
    } else {
      P.boatN.has = P.boatS.has = false
    }
    // rider: crossing + wing tip / hand streams while folded and moving
    if (gd.active && !gd.crashed) {
      const gUnder = surf(gb.pos.x, gb.pos.z) - gb.pos.y > 0.1
      if (gUnder !== P.gliderUnder) {
        P.gliderUnder = gUnder
        burst(gb.pos.x, gb.pos.z, gb.vel, gUnder)
      }
      const sg = Math.hypot(gb.vel.x, gb.vel.y, gb.vel.z)
      const s01 = smooth01((sg - 3) / 25)
      if (gd.folded && gUnder && s01 > 0.02 && riderView.anchors) {
        for (let i = 0; i < 2; i++) {
          const e = i === 0 ? P.tipL : P.tipR
          _a.copy(riderView.tips[i])
          if (_a.y < surf(_a.x, _a.z) - 0.05) {
            trail(e, _a.x, _a.y, _a.z, bc.tipRate * s01, BUBBLE, 0.25, 0.03, 1.6, 0, 0)
            if (rnd() < bc.glowRate * s01 * dt) spawn(_a.x, _a.y, _a.z, 0, 0.1, 0, 0.16, 0.5, GLOW)
          } else e.has = false
          const h = i === 0 ? P.handL : P.handR
          _a.copy(riderView.hands[i])
          if (_a.y < surf(_a.x, _a.z) - 0.05) trail(h, _a.x, _a.y, _a.z, bc.handRate * s01, BUBBLE, 0.2, 0.025, 1.3, 0, 0)
          else h.has = false
        }
      } else {
        P.tipL.has = P.tipR.has = P.handL.has = P.handR.has = false
      }
    } else {
      P.gliderUnder = false
      P.tipL.has = P.tipR.has = P.handL.has = P.handR.has = false
    }

    // ---- integrate
    let alive = 0
    const rise = bc.rise
    for (let i = 0; i < P.n; i++) {
      const life = P.life[i]
      if (life <= 0) continue
      const age = (P.age[i] += dt)
      const j = i * 3
      if (age >= life) {
        P.life[i] = 0
        P.data[j + 1] = 0
        continue
      }
      const kind = P.kind[i]
      const damp = kind === SPRAY ? 1 : Math.exp(-2.2 * dt)
      P.vel[j] *= damp
      P.vel[j + 2] *= damp
      if (kind === SPRAY) P.vel[j + 1] -= 9.8 * dt
      else if (kind === BUBBLE) P.vel[j + 1] += (rise - P.vel[j + 1]) * Math.min(1, 1.5 * dt)
      else P.vel[j + 1] *= damp
      P.pos[j] += P.vel[j] * dt
      P.pos[j + 1] += P.vel[j + 1] * dt
      P.pos[j + 2] += P.vel[j + 2] * dt
      const y = P.pos[j + 1]
      // bubbles pop at the surface, spray falls back into it
      if (y > -3 && y < 4) {
        const s = surf(P.pos[j], P.pos[j + 2])
        if ((kind !== SPRAY && y > s) || (kind === SPRAY && y < s - 0.05 && age > 0.05)) {
          P.life[i] = 0
          P.data[j + 1] = 0
          continue
        }
      }
      const f = age / life
      alive++
      P.data[j] = P.size[i] * (kind === SPRAY ? 0.8 + 0.8 * f : kind === GLOW ? 1 - 0.5 * f : 1)
      P.data[j + 1] = (kind === SPRAY ? 0.8 : kind === GLOW ? 0.9 : 0.85) * Math.min(1, age * 12) * (1 - f * f)
      P.data[j + 2] = kind
    }
    P.alive = alive
    P.pts.visible = alive > 0
    if (alive > 0) {
      P.pts.geometry.attributes.position.needsUpdate = true
      P.pts.geometry.attributes.aData.needsUpdate = true
      const cam = camera as { fov?: number }
      ;(P.pts.material as ShaderMaterial).uniforms.uPx.value = gl.domElement.height / (2 * Math.tan(((cam.fov ?? 60) * Math.PI) / 360))
    }
  })

  return <primitive object={pool.pts} />
}
