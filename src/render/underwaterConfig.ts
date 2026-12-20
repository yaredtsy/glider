import { Color } from 'three'

/**
 * Render-side tunables for dive mode: the under-water chase camera, the under-water look (fog, sky tint, ceiling) and the
 * placeholder sea floor. Pure render; nothing here is read by the simulation.
 */
export const uwConfig = {
  /** the look fades in over this many metres below the surface. Kept short: once the camera is in the water, everything around it is water, so a long fade leaves above-water fog and sky colours leaking into the view just under the surface */
  fadeM: 0.12,

  // ---- fog: exp2, colour and density blend from shallow to deep over `deepM` metres of camera depth
  fogShallow: '#1f9fb2',
  fogDeep: '#04243e',
  /** exp2 density (1/m): exp(-(d r)^2) = 2 % at r = 1.98 / d, so 0.04 is ~50 m of visibility, 0.05 ~40 m */
  densityShallow: 0.034,
  densityDeep: 0.05,
  deepM: 30,

  // ---- the surface seen from below
  /** colour of the bright window (Snell's window) and of the dark total-reflection ring outside it */
  ceilingBright: '#bff4ee',
  ceilingDark: '#0d5f78',
  /** ripple (caustic-like) drift speed multiplier */
  ceilingRipple: 1,

  // ---- chase camera, used when the followed body is under water (blended in by `sub`)
  cam: {
    /** the subject counts as submerged from `startDepth` m (centre) to fully at `startDepth + rampDepth` */
    startDepth: 0.6,
    rampDepth: 1.4,
    /** rate (1/s) at which the submerged weight follows its target: ~1 s to cross the surface */
    subRate: 2.5,
    /** weight of the body's nose against the velocity direction in the path direction (0 = pure velocity) */
    noseBlend: 0.35,
    /** below this speed (m/s) the nose is used alone */
    minSpeed: 1.0,
    /** natural frequency (rad/s) of the critically damped spring that smooths the path pitch */
    pitchOmega: 2.6,
    /** the camera never pitches past this (deg) */
    maxPitchDeg: 72,
    /** distance behind (m) and lift above the path (m); a little farther back than above water so a dive reads */
    distance: 8.5,
    lift: 2.2,
    /** look-ahead along the path (m) and lift of the look point (m) */
    lookAhead: 9,
    lookLift: 0.8,
    /** the camera keeps this far above the sea floor (m) */
    floorClearance: 1.5,
  },

  // ---- sea floor
  floor: {
    /** square side of the sand grid (m); it recentres on the camera in whole cells, so it never ends */
    size: 256,
    /** grid segments per side at low / medium / high */
    segments: [64, 96, 128] as const,
    sand: '#c9b27c',
    sandDark: '#8f7a52',
  },
  scenery: {
    /** scatter cell (m) and the half-width of the instanced window in cells at low / medium / high */
    cell: 12,
    radius: [5, 6, 7] as const,
  },
  particles: {
    count: [120, 220, 360] as const,
    /** side of the box around the camera the motes live in (m) */
    box: 36,
  },
}

/** Shared per-frame state written by `Underwater` and read by the ocean, the sky dome and the debug tools. */
export const uwState = {
  /** camera depth below the local water surface (m, negative = above it) */
  depth: -100,
  /** 0 = above water, 1 = fully under (smooth over uwConfig.fadeM) */
  amount: 0,
  /** camera is below the surface (the ocean draws its under-side) */
  under: false,
  /** current under-water fog colour (already blended with depth) */
  color: new Color(uwConfig.fogShallow),
}
