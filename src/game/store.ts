import { create } from 'zustand'

export type CameraMode = 'glider' | 'chase' | 'tow' | 'inspect' | 'debug'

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
  towMode: 'docked' | 'kite' | 'glider'
  ropeLength: number
  ropeTarget: number
  reelState: 'OUT' | 'IN' | 'HOLD'
  /** end tension (N) and the cap (N) */
  tension: number
  maxTension: number
  kiteAltitude: number
  kiteAirspeedKmh: number
  /** game flow */
  gameState: 'RIDING' | 'LAUNCHING' | 'TOWED' | 'DOCKING' | 'CRASHED'
  prompt: string
  /** boat throttle lever (-1..1) */
  lever: number
  /** flight block (glider or test kite on the line) */
  flying: boolean
  flightAlt: number
  flightSpeedKmh: number
  /** vertical speed (m/s, + = climbing) */
  vsi: number
  stallWarn: boolean
  stalled: boolean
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
  gameState: 'RIDING',
  prompt: '',
  lever: 0,
  flying: false,
  flightAlt: 0,
  flightSpeedKmh: 0,
  vsi: 0,
  stallWarn: false,
  stalled: false,
  set: (p) => set(p),
}))

const CYCLE: CameraMode[] = ['glider', 'chase', 'tow', 'inspect', 'debug']

/** Low-frequency game UI state (changes on key presses). */
export const useGame = create<{ cameraMode: CameraMode; cycleCamera: () => void; setCamera: (m: CameraMode) => void }>((set) => ({
  cameraMode: 'chase',
  cycleCamera: () => set((s) => ({ cameraMode: CYCLE[(CYCLE.indexOf(s.cameraMode) + 1) % CYCLE.length] })),
  setCamera: (m) => set({ cameraMode: m }),
}))
