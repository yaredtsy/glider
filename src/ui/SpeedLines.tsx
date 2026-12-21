import { useEffect, useRef } from 'react'
import { config } from '../game/config'
import { world } from '../sim/world'
import { uwState } from '../render/underwaterConfig'

const N = 110

/**
 * Screen-space speed lines: thin white streaks flying outward from the middle of the screen. They start at
 * config.speedFx.linesStartKmh and are full at linesFullKmh. Works for every camera (it reads the boat / glider speed).
 * Own rAF loop, pooled typed arrays, no per-frame allocation.
 */
export function SpeedLines() {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    const ctx = cv.getContext('2d')
    if (!ctx) return
    const ang = new Float32Array(N)
    const rad = new Float32Array(N) // 0 = centre .. 1 = screen corner
    const len = new Float32Array(N)
    const spd = new Float32Array(N)
    const wid = new Float32Array(N)
    const alp = new Float32Array(N)
    const respawn = (i: number, far: boolean) => {
      ang[i] = Math.random() * Math.PI * 2
      rad[i] = far ? 0.3 + Math.random() * 0.75 : 0.3 + Math.random() * 0.12
      len[i] = 0.06 + Math.random() * 0.2
      spd[i] = 0.8 + Math.random() * 1.6
      wid[i] = 0.6 + Math.random() * 1.8
      alp[i] = 0.25 + Math.random() * 0.5
    }
    for (let i = 0; i < N; i++) respawn(i, true)
    let w = 0
    let h = 0
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = window.innerWidth
      h = window.innerHeight
      cv.width = Math.round(w * dpr)
      cv.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      ctx.globalAlpha = 1
      ctx.clearRect(0, 0, w, h)
      const c = config.speedFx
      const g = world.tow.glider
      const kmh = Math.max(world.towboat.speed, g.active ? g.airspeed : 0) * 3.6
      let k = (kmh - c.linesStartKmh) / Math.max(1, c.linesFullKmh - c.linesStartKmh)
      k = k < 0 ? 0 : k > 1 ? 1 : k
      // under water the cyan UnderwaterSpeedLines take over
      const inten = k * k * (3 - 2 * k) * c.linesAmount * (1 - uwState.amount)
      if (inten < 0.01) return
      const cx = w * 0.5
      const cy = h * 0.5
      const R = Math.hypot(cx, cy)
      ctx.lineCap = 'round'
      ctx.strokeStyle = '#ffffff'
      const shown = Math.min(N, Math.floor(N * (0.25 + 0.75 * Math.min(1, inten))))
      for (let i = 0; i < shown; i++) {
        rad[i] += spd[i] * (0.5 + 1.6 * inten) * dt
        if (rad[i] > 1.12) {
          respawn(i, false)
          continue
        }
        const r0 = rad[i]
        const r1 = r0 + len[i] * (0.4 + 1.2 * inten) * (0.5 + r0)
        const ca = Math.cos(ang[i])
        const sa = Math.sin(ang[i])
        // fade in from the clear middle, out at the very edge
        const fade = Math.min(1, (r0 - 0.28) * 5) * Math.min(1, (1.12 - r0) * 6)
        ctx.globalAlpha = alp[i] * Math.min(1, inten) * 0.6 * Math.max(0, fade)
        ctx.lineWidth = wid[i] * (0.7 + 0.6 * r0)
        ctx.beginPath()
        ctx.moveTo(cx + ca * r0 * R, cy + sa * r0 * R)
        ctx.lineTo(cx + ca * r1 * R, cy + sa * r1 * R)
        ctx.stroke()
      }
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
    }
  }, [])

  return <canvas ref={ref} style={{ position: 'fixed', inset: 0, pointerEvents: 'none', width: '100%', height: '100%' }} />
}
