import { create } from 'zustand'

export type CameraMode = 'chase' | 'inspect' | 'debug'

/** HUD values, pushed at ~10 Hz. Never per-frame physics. */
export interface HudState {
  fps: number
  simTime: number
  seaState: number
  paused: boolean
  speedKmh: number
  throttle: number
  steer: number
  planing: boolean
  /** wing fold 0..1 */
  wingFold: number
  set: (p: Partial<Omit<HudState, 'set'>>) => void
}

export const useHud = create<HudState>((set) => ({
  fps: 0,
  simTime: 0,
  seaState: 0,
  paused: false,
  speedKmh: 0,
  throttle: 0,
  steer: 0,
  planing: false,
  wingFold: 0,
  set: (p) => set(p),
}))

/** Low-frequency game UI state (changes on key presses). */
export const useGame = create<{ cameraMode: CameraMode; cycleCamera: () => void }>((set) => ({
  cameraMode: 'chase',
  cycleCamera: () =>
    set((s) => ({ cameraMode: s.cameraMode === 'chase' ? 'inspect' : s.cameraMode === 'inspect' ? 'debug' : 'chase' })),
}))
