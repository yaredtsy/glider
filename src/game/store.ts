import { create } from 'zustand'

export type CameraMode = 'chase' | 'tow' | 'inspect' | 'debug'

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
  /** towline */
  towMode: 'docked' | 'kite'
  ropeLength: number
  ropeTarget: number
  reelState: 'OUT' | 'IN' | 'HOLD'
  /** end tension (N) and the cap (N) */
  tension: number
  maxTension: number
  kiteAltitude: number
  kiteAirspeedKmh: number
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
  towMode: 'docked',
  ropeLength: 0,
  ropeTarget: 0,
  reelState: 'HOLD',
  tension: 0,
  maxTension: 8000,
  kiteAltitude: 0,
  kiteAirspeedKmh: 0,
  set: (p) => set(p),
}))

const CYCLE: CameraMode[] = ['chase', 'tow', 'inspect', 'debug']

/** Low-frequency game UI state (changes on key presses). */
export const useGame = create<{ cameraMode: CameraMode; cycleCamera: () => void; setCamera: (m: CameraMode) => void }>((set) => ({
  cameraMode: 'chase',
  cycleCamera: () => set((s) => ({ cameraMode: CYCLE[(CYCLE.indexOf(s.cameraMode) + 1) % CYCLE.length] })),
  setCamera: (m) => set({ cameraMode: m }),
}))
