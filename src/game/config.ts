/** Single mutable tunables object. Leva (DebugPanel) writes into it. */
export const config = {
  waves: {
    /** Global amplitude multiplier, 0..1.5 */
    seaState: 1.0,
    /** Fixed-point iterations used to invert horizontal displacement in heightAt */
    iterations: 5,
  },
  sim: {
    gravity: 9.81,
    timeScale: 1.0,
  },
  buoyancy: {
    /** Rest draft (m): per-point spring k is derived as m*g / (n * draft) */
    draft: 0.25,
    /** Max depth the spring responds to (m) */
    maxDepth: 1.0,
    /** Vertical damping as a fraction of critical damping of the heave mode */
    dampingRatio: 0.5,
    /** Horizontal damping relative to vertical damping */
    horizontalDampingFactor: 0.08,
  },
  ocean: {
    size: 1200,
    segments: 448,
    deepColor: '#0a4f78',
    shallowColor: '#1fb5b0',
    foamAmount: 0.6,
    sunSpecular: 1.0,
  },
  environment: {
    sunElevationDeg: 38,
    sunAzimuthDeg: 140,
    fogColor: '#bcd9ea',
    fogDensity: 0.0035,
  },
  camera: {
    debugStart: [25, 12, 25] as [number, number, number],
  },
  debug: {
    showLeva: true,
    paused: false,
  },
}

export type Config = typeof config
