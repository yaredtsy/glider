import { create } from 'zustand'

export type QualityLevel = 'low' | 'medium' | 'high'
export type QualitySetting = 'auto' | QualityLevel

/** What each level scales: the ocean grid, the sky / ocean shader octaves, the spray pool and the drifters, and the pixel ratio cap. */
export interface QualityPreset {
  /** ocean grid segments per side (triangles = 2 * n^2) */
  oceanSegments: number
  /** ripple octaves in the ocean fragment shader (1..3) */
  detailOctaves: number
  /** sky cloud fbm octaves (1..3) and whether the second (self-shadow) fbm is evaluated */
  skyOctaves: number
  skyShadow: boolean
  /** share of the 3200 spray particles / emission, and of the drifter objects */
  sprayScale: number
  drifterScale: number
  /** pixel ratio cap (never above 1.5) */
  dpr: number
}

export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  low: { oceanSegments: 192, detailOctaves: 1, skyOctaves: 1, skyShadow: false, sprayScale: 0.4, drifterScale: 0.4, dpr: 1 },
  medium: { oceanSegments: 320, detailOctaves: 2, skyOctaves: 2, skyShadow: false, sprayScale: 0.7, drifterScale: 0.7, dpr: 1.25 },
  high: { oceanSegments: 448, detailOctaves: 3, skyOctaves: 3, skyShadow: true, sprayScale: 1, drifterScale: 1, dpr: 1.5 },
}

/** The applied level (resolved from the setting; `auto` starts high and steps down when frames are slow). */
export const useQuality = create<{ level: QualityLevel; setLevel: (l: QualityLevel) => void }>((set) => ({
  level: 'high',
  setLevel: (level) => set({ level }),
}))

export const currentPreset = (): QualityPreset => QUALITY_PRESETS[useQuality.getState().level]
