import { Color, Vector3 } from 'three'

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
    count: [160, 300, 480] as const,
    /** side of the box around the camera the motes live in (m) */
    box: 36,
  },

  // ---- motion effects (speed cues). All scale with the followed body's speed; ~5 m/s barely, ~28 m/s full
  motion: {
    /** speed (m/s) at which the cues start and are full; the smoothed speed rate (1/s) */
    startSpeed: 4,
    fullSpeed: 28,
    speedRate: 3.5,
    /** streaking motes: streak length = speed * streakTime (s), capped at streakMax (m); half width multiplier; peak alpha at low / full speed */
    streakTime: 0.045,
    streakMax: 2.4,
    streakWidth: 0.8,
    alphaLow: 0.4,
    alphaFull: 0.75,
    /** cyan screen-space speed lines: fade in over these speeds (m/s) */
    linesStart: 11,
    linesFull: 26,
    linesAlpha: 0.55,
    /** camera: extra FOV (deg) at full speed, shake amplitude (rad) at full speed, and the smoothing rate (1/s) */
    fovAdd: 9,
    shake: 0.0042,
    camRate: 3,
  },

  // ---- bubbles (pooled): pool size at low / medium / high and emission rates (per second at full speed)
  bubbles: {
    pool: [350, 700, 1100] as const,
    nozzleRate: 240,
    sternRate: 70,
    tipRate: 110,
    handRate: 45,
    glowRate: 55,
    /** bubble buoyant rise (m/s) */
    rise: 1.6,
    /** surface-crossing burst: bubble and spray counts at 12 m/s (scaled by speed), max */
    burstBubbles: 70,
    burstSpray: 45,
    burstMax: 2.2,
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
  /** smoothed speed (m/s) and velocity of the followed body (boat or rider), and 0..1 how strong the speed cues are (0 above water) */
  speed: 0,
  vel: new Vector3(),
  fx01: 0,
}
