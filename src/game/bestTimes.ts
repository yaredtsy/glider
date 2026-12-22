/** Best gate-run time per map (seconds), kept in localStorage (UI side; the sim does not know about it). */
const key = (mapId: string) => `towline.best.${mapId}`

export function getBest(mapId: string): number {
  try {
    const v = parseFloat(localStorage.getItem(key(mapId)) ?? '')
    return Number.isFinite(v) && v > 0 ? v : 0
  } catch {
    return 0
  }
}

/** Record a finished run; returns the best time after it. */
export function recordTime(mapId: string, t: number): number {
  const best = getBest(mapId)
  if (best > 0 && best <= t) return best
  try {
    localStorage.setItem(key(mapId), String(t))
  } catch {
    /* storage unavailable: the best only lives for this run */
  }
  return t
}

/** m:ss.s */
export function fmtTime(t: number): string {
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`
}
