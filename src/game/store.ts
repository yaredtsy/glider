import { create } from 'zustand'
import type { MapId } from '../sim/maps'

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
  /** boat depth below the surface (m) and ballast fill (%) */
  boatDepth: number
  ballastPct: number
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
  /** the autopilot is out of alpha and the glider is still sinking: the tow is too slow */
  lowSpeed: boolean
  /** boat too slow for the glider to stay up (warn before it sinks) / glider floating after a gentle splashdown */
  lowTow: boolean
  splashdown: boolean
  /** held rope keys: +1 Q (out), -1 E (in), 0 none; max rope length (m) */
  winchKey: number
  ropeMax: number
  /** flight block (glider or test kite on the line) */
  flying: boolean
  flightAlt: number
  flightSpeedKmh: number
  /** vertical speed (m/s, + = climbing) */
  vsi: number
  stallWarn: boolean
  stalled: boolean
  /** why the glider crashed ('' while flying): impact / tumble / wing / obstacle */
  crashReason: string
  /** gate run (`gateTotal` 0: the map has no gates) */
  gateTotal: number
  gatePassed: number
  gateTime: number
  gateFinished: boolean
  /** gates skipped (+penalty on the time) */
  gateMissed: number
  /** the next gate: '' (none), 'FLY 14 m', 'BOAT', 'DIVE'; and the distance to it (m) */
  gateNext: string
  gateNextDist: number
  /** best time on this map (s, 0 = none) */
  gateBest: number
  /** shooting: targets down / total (above the water, under it) and the score (`tgtTotal` 0: none) */
  tgtAirDown: number
  tgtAirTotal: number
  tgtWaterDown: number
  tgtWaterTotal: number
  tgtScore: number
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
  boatDepth: 0,
  ballastPct: 0,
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
  lowSpeed: false,
  lowTow: false,
  splashdown: false,
  winchKey: 0,
  ropeMax: 140,
  flying: false,
  flightAlt: 0,
  flightSpeedKmh: 0,
  vsi: 0,
  stallWarn: false,
  stalled: false,
  crashReason: '',
  gateTotal: 0,
  gatePassed: 0,
  gateTime: 0,
  gateFinished: false,
  gateMissed: 0,
  gateNext: '',
  gateNextDist: 0,
  gateBest: 0,
  tgtAirDown: 0,
  tgtAirTotal: 0,
  tgtWaterDown: 0,
  tgtWaterTotal: 0,
  tgtScore: 0,
  set: (p) => set(p),
}))

const CYCLE: CameraMode[] = ['glider', 'chase', 'tow', 'inspect', 'debug']

/** Low-frequency game UI state (changes on key presses). */
export const useGame = create<{
  cameraMode: CameraMode
  cycleCamera: () => void
  setCamera: (m: CameraMode) => void
  winchUses: number
  noteWinchUse: () => void
  /** the active map (mirrors `world.map.id`; change it with `switchMap` in game/maps.ts) */
  mapId: MapId
}>((set) => ({
  mapId: 'sea',
  cameraMode: 'chase',
  /** how many times the player has pressed Q / E (the rope helper fades after a few) */
  winchUses: 0,
  noteWinchUse: () => set((s) => ({ winchUses: s.winchUses + 1 })),
  cycleCamera: () => set((s) => ({ cameraMode: CYCLE[(CYCLE.indexOf(s.cameraMode) + 1) % CYCLE.length] })),
  setCamera: (m) => set({ cameraMode: m }),
}))
