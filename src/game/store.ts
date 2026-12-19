import { create } from 'zustand'

/** HUD values, pushed at ~10 Hz. Never per-frame physics. */
export interface HudState {
  fps: number
  simTime: number
  seaState: number
  paused: boolean
  set: (p: Partial<Omit<HudState, 'set'>>) => void
}

export const useHud = create<HudState>((set) => ({
  fps: 0,
  simTime: 0,
  seaState: 0,
  paused: false,
  set: (p) => set(p),
}))
