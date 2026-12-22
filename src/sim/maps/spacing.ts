import type { Route } from './route'
import type { Gate } from './types'

/**
 * Measured capability of the craft (real physics, full throttle from a standing start; `__tests__/measure.test.ts` prints
 * and checks them) and the spacing rule built on them. Distances in metres along the route.
 * docs/MAPS_PLAN.md section 4 has the table.
 */
export const MEASURED = {
  /** spawn -> glider airborne and TOWED */
  launch: 30,
  /** distance from the launch to reach an altitude with W held + the winch paying out: [height m, distance m] */
  climb: [[0, 0], [5, 67], [10, 121], [20, 274], [30, 476], [40, 592]] as [number, number][],
  /** boat surfaces again after a dive (Up held) from -20 m */
  surface: 41,
  /** extra to get the glider flying again after the boat dive (it was dragged down on the rope) */
  relaunch: 45,
  /** S held from a flying altitude: horizontal distance per metre of height lost (25 m -> 10 m took 59 m, -> water 107 m) */
  descent: 4.0,
  /** boat dive from the surface to depth [m, distance m] (Down held) */
  boatDive: [[0, 0], [5, 27], [10, 33], [15, 42], [20, 55]] as [number, number][],
}
/** the glider trails the boat by about the rope length: a boat / dive gate right after a fly gate is reached by the boat this much sooner than by the glider */
export const ROPE_LAG = 100
export const SAFETY = 1.5
/** no two consecutive gates closer than this */
export const MIN_GAP = 40
/** the first gate is at least this far from the spawn */
export const MIN_FIRST = 60

function lerpTable(t: [number, number][], x: number): number {
  if (x <= t[0][0]) return t[0][1]
  for (let i = 1; i < t.length; i++) {
    if (x <= t[i][0]) return t[i - 1][1] + ((t[i][1] - t[i - 1][1]) * (x - t[i - 1][0])) / (t[i][0] - t[i - 1][0])
  }
  return t[t.length - 1][1] + (x - t[t.length - 1][0]) * 12
}
export const climbDist = (h: number) => lerpTable(MEASURED.climb, h)
export const boatDiveDist = (d: number) => lerpTable(MEASURED.boatDive, d)

export interface GateReq {
  index: number
  s: number
  /** distance (m) required back to the reference gate, safety included */
  need: number
  /** the reference: -1 = the spawn */
  from: number
  have: number
  why: string
}

/**
 * The spacing rule. Each gate needs `SAFETY` x the measured transition distance from the gate that last set the glider state:
 *  - the spawn: on the ground. To a fly gate of height h: launch + climb(h).
 *  - a fly gate (height h0): flying at h0. To a fly gate h1: climb(h1) - climb(h0) if higher, else descent x (h0 - h1).
 *  - a dive gate: the boat is down, the glider on the water: to a fly gate: surface + relaunch + climb(h).
 *  - boat gates keep the state. Every gate: >= MIN_GAP from the previous one; a boat gate after a dive also needs the surfacing distance;
 *    a dive gate needs the boat dive distance to its depth from the previous gate. After a fly gate, a boat / dive gate also needs ROPE_LAG
 *    (the boat is that far ahead of the glider). The first gate is >= MIN_FIRST from the spawn.
 */
export function spacing(gates: Gate[], route: Route, spawnS: number): GateReq[] {
  const out: GateReq[] = []
  let ref = -1
  let refS = spawnS
  let refKind: 'ground' | 'fly' | 'dive' = 'ground'
  let refH = 0
  gates.forEach((g, i) => {
    const s = route.project(g.x, g.z)
    const prevS = i === 0 ? spawnS : out[i - 1].s
    const prevDive = i > 0 && gates[i - 1].kind === 'dive'
    let need = i === 0 ? MIN_FIRST : MIN_GAP
    let from = i - 1
    let why = i === 0 ? 'first gate' : 'min gap'
    const consider = (n: number, f: number, w: string, base: number, extra = 0) => {
      // n is the distance from `base` (a position along the route); convert to the distance from the previous gate
      const total = base + n * SAFETY + extra - prevS
      if (total > need) {
        need = total
        from = f
        why = w
      }
    }
    if (g.kind === 'fly') {
      const h = g.y
      if (refKind === 'ground') consider(MEASURED.launch + climbDist(h), -1, `launch + climb ${h} m`, refS)
      else if (refKind === 'dive') consider(MEASURED.surface + MEASURED.relaunch + climbDist(h), ref, `surface + relaunch + climb ${h} m`, refS)
      else if (h > refH) consider(climbDist(h) - climbDist(refH), ref, `climb ${refH} -> ${h} m`, refS)
      else consider(MEASURED.descent * (refH - h), ref, `descend ${refH} -> ${h} m`, refS)
    } else if (g.kind === 'dive') {
      consider(boatDiveDist(-g.y), i - 1, `boat dive to ${-g.y} m`, prevS, i > 0 && gates[i - 1].kind === 'fly' ? ROPE_LAG : 0)
      if (i === 0) need = Math.max(need, MIN_FIRST + boatDiveDist(-g.y) * SAFETY)
    } else {
      if (prevDive) consider(MEASURED.surface, i - 1, 'surface after the dive', prevS)
      else if (i > 0 && gates[i - 1].kind === 'fly') consider(0, i - 1, 'rope lag after a fly gate', prevS, ROPE_LAG)
    }
    // `consider` returns a distance from the previous gate including the safety on the transition only; the min gaps are plain
    const have = s - prevS
    out.push({ index: i, s, need: Math.round(need * 10) / 10, from, have: Math.round(have * 10) / 10, why })
    if (g.kind === 'fly') {
      ref = i
      refS = s
      refKind = 'fly'
      refH = g.y
    } else if (g.kind === 'dive') {
      ref = i
      refS = s
      refKind = 'dive'
    }
  })
  return out
}
