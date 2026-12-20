import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { config } from '../game/config'
import { useQuality, type QualityLevel } from '../game/quality'

/** frames averaged per auto decision, and the average frame times (s) that step the quality down */
const WINDOW = 90
const SLOW_MEDIUM = 0.024
const SLOW_LOW = 0.032

/**
 * Applies config.quality.setting. `auto` starts at high and measures the average frame time over a window (after a short warm-up);
 * if it is high it steps down to medium, then low. It never steps back up (no flapping).
 */
export function QualityManager() {
  const acc = useRef({ t: 0, n: 0, skip: 60 })
  useFrame((_, delta) => {
    const setting = config.quality.setting
    const q = useQuality.getState()
    if (setting !== 'auto') {
      if (q.level !== setting) q.setLevel(setting as QualityLevel)
      return
    }
    const a = acc.current
    if (a.skip > 0) {
      a.skip--
      return
    }
    if (delta > 0.25) return // tab was hidden / a hitch: not representative
    a.t += delta
    a.n++
    if (a.n < WINDOW) return
    const avg = a.t / a.n
    a.t = 0
    a.n = 0
    if (q.level === 'high' && avg > SLOW_MEDIUM) q.setLevel('medium')
    else if (q.level === 'medium' && avg > SLOW_LOW) q.setLevel('low')
  })
  return null
}
