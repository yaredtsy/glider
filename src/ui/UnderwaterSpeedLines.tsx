import { useEffect, useRef } from 'react'
import { uwConfig, uwState } from '../render/underwaterConfig'

const N = 90

/**
 * Cyan, additive radial streaks for fast travel under water: the under-water sibling of SpeedLines. Fades in above
 * `uwConfig.motion.linesStart` m/s, full at `linesFull`; invisible above water. Own rAF loop, pooled typed arrays.
 */
export function UnderwaterSpeedLines() {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    const ctx = cv.getContext('2d')
    if (!ctx) return
    const ang = new Float32Array(N)
    const rad = new Float32Array(N)
    const len = new Float32Array(N)
    const spd = new Float32Array(N)
    const wid = new Float32Array(N)
    const alp = new Float32Array(N)
    const respawn = (i: number, far: boolean) => {
      ang[i] = Math.random() * Math.PI * 2
      rad[i] = far ? 0.25 + Math.random() * 0.85 : 0.25 + Math.random() * 0.1
      len[i] = 0.08 + Math.random() * 0.22
      spd[i] = 1 + Math.random() * 1.8
      wid[i] = 0.5 + Math.random() * 1.5
      alp[i] = 0.3 + Math.random() * 0.6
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
    let cleared = true
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const m = uwConfig.motion
      let k = (uwState.speed - m.linesStart) / Math.max(1, m.linesFull - m.linesStart)
      k = k < 0 ? 0 : k > 1 ? 1 : k
      const inten = k * k * (3 - 2 * k) * uwState.amount
      if (inten < 0.01) {
        if (!cleared) ctx.clearRect(0, 0, w, h)
        cleared = true
        return
      }
      cleared = false
      ctx.clearRect(0, 0, w, h)
      const cx = w * 0.5
      const cy = h * 0.5
      const R = Math.hypot(cx, cy)
      ctx.lineCap = 'round'
      ctx.strokeStyle = '#a8f6ff'
      ctx.globalCompositeOperation = 'lighter'
      const shown = Math.min(N, Math.floor(N * (0.3 + 0.7 * inten)))
      for (let i = 0; i < shown; i++) {
        rad[i] += spd[i] * (0.6 + 1.8 * inten) * dt
        if (rad[i] > 1.1) {
          respawn(i, false)
          continue
        }
        const r0 = rad[i]
        const r1 = r0 + len[i] * (0.4 + 1.3 * inten) * (0.5 + r0)
        const ca = Math.cos(ang[i])
        const sa = Math.sin(ang[i])
        const fade = Math.min(1, (r0 - 0.24) * 5) * Math.min(1, (1.1 - r0) * 6)
        ctx.globalAlpha = alp[i] * inten * m.linesAlpha * Math.max(0, fade)
        ctx.lineWidth = wid[i] * (0.7 + 0.6 * r0)
        ctx.beginPath()
        ctx.moveTo(cx + ca * r0 * R, cy + sa * r0 * R)
        ctx.lineTo(cx + ca * r1 * R, cy + sa * r1 * R)
        ctx.stroke()
      }
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
    }
  }, [])

  return <canvas ref={ref} style={{ position: 'fixed', inset: 0, pointerEvents: 'none', width: '100%', height: '100%' }} />
}
