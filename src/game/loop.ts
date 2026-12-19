import { config } from './config'

export const FIXED_DT = 1 / 60
export const MAX_FRAME_DT = 0.1
export const MAX_STEPS = 5

/** Fixed-step accumulator. `alpha` is the interpolation fraction for rendering. */
class Loop {
  accumulator = 0
  alpha = 0
  paused = false
  /** Total fixed steps run (diagnostics) */
  steps = 0

  advance(frameDelta: number, step: (dt: number) => void): number {
    if (this.paused || config.debug.paused) {
      // Keep alpha as-is so meshes hold their pose.
      return 0
    }
    const dt = Math.min(Math.max(frameDelta, 0), MAX_FRAME_DT) * config.sim.timeScale
    this.accumulator += dt
    let n = 0
    while (this.accumulator >= FIXED_DT && n < MAX_STEPS) {
      step(FIXED_DT)
      this.accumulator -= FIXED_DT
      n++
    }
    // Drop backlog if we hit the step cap, to avoid a spiral of death.
    if (n >= MAX_STEPS && this.accumulator >= FIXED_DT) this.accumulator = 0
    this.steps += n
    this.alpha = this.accumulator / FIXED_DT
    return n
  }

  togglePause() {
    config.debug.paused = !config.debug.paused
  }
}

export const loop = new Loop()

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    loop.paused = document.hidden
    if (!document.hidden) loop.accumulator = 0
  })
}
