/** Single mutable tunables object. Leva (DebugPanel) writes into it. */
export const config = {
  waves: {
    /** Global amplitude multiplier, 0..1.5 */
    seaState: 0.2, // calm for now (user request); raise for rougher seas
    /** Fixed-point iterations used to invert horizontal displacement in heightAt */
    iterations: 5,
  },
  sim: {
    gravity: 9.81,
    timeScale: 1.0,
  },
  buoyancy: {
    /** Rest draft (m): per-point spring k is derived as m*g / (n * draft) */
    draft: 0.25,
    /** Max depth the spring responds to (m) */
    maxDepth: 1.0,
    /** Vertical damping as a fraction of critical damping of the heave mode */
    dampingRatio: 0.5,
    /** Horizontal damping relative to vertical damping */
    horizontalDampingFactor: 0.08,
  },
  towboat: {
    mass: 350,
    length: 3.2,
    width: 1.2,
    height: 0.9,
    /** local y of the buoyancy points (hull bottom) */
    bottomY: -0.3,
    /** multiplies the box inertia (stability cheat) */
    inertiaScale: 2.0,
    maxThrust: 3000,
    /** speed hold (a governor for the CURRENT throttle, not a cruise control): the boat is held at throttle * speedHoldTarget
     *  (m/s; 28 = ~100 km/h at full throttle): thrust gain (N per m/s short of it), the extra thrust available on top of
     *  maxThrust (N), and the speed margin (m/s) over which thrust fades out above it. With the key released the throttle
     *  ramps to 0, so the target is 0 and the boat simply coasts on hull drag. */
    speedHoldTarget: 27.6,
    speedHoldGain: 8000,
    speedHoldMax: 2500,
    speedHoldFade: 0.8,
    reverseFactor: 0.3,
    nozzleMaxAngleDeg: 25,
    /** nozzle position (local): stern, below the waterline */
    nozzleY: -0.22,
    nozzleZ: 1.6,
    /** local y the thrust acts at (0 = through the centre of mass: no bow-up pitch from the thrust) */
    thrustLineY: 0,
    /** hull-side input smoothing (full range per second); the player-facing ramp (1 s up, 0.7 s down) is in config.controls */
    throttleRise: 3,
    throttleFall: 4,
    steerRate: 3.5,
    /** quadratic drag coefficients (N s^2/m^2), linear (N s/m) */
    dragForward: 42,
    dragForwardLinear: 22,
    dragLateral: 520,
    dragLateralLinear: 400,
    dragVertical: 300,
    /** linear heave damping of the planing hull (N s/m): it bobs on the waves instead of skipping off them */
    heaveDamp: 4500,
    /** time constant of the smoothed hull immersion used by drag / planing lift (s) */
    immersionTau: 0.45,
    /** while planing, the hull sees the surface averaged over +/- this distance along its heading (m) */
    planeFilterLen: 15,
    /** minimum nozzle feed while fully on plane (0..1) */
    planeNozzleWet: 1.0,
    /** heave damping ratio of the hull's own buoyancy points (the buoys keep config.buoyancy.dampingRatio) */
    hullDampingRatio: 0.5,
    /** spring depth clamp of the hull's buoyancy points (m): a planing hull's lift saturates instead of launching it */
    hullMaxDepth: 1.0,
    /** nozzle wetness release time constant (s): thrust fades instead of flickering when the stern skims a wave top */
    nozzleTau: 0.6,
    /** local z of the lateral (keel) center of pressure; + is aft (weathervane) */
    keelOffset: 0.35,
    /** planing: starts at planeStart, fully on plane at planeFull (m/s) */
    planeStart: 8,
    planeFull: 14,
    /** wetted fraction of the hull while fully on plane (what the drag / lift act on instead of momentary wave contact) */
    planeWetFraction: 0.84,
    /** forward drag multiplier when fully on plane */
    planeDragFactor: 0.045,
    /** bow-up pitch torque when on plane (N m) */
    planePitchTorque: 350,
    /** fraction of weight carried by dynamic lift when on plane */
    planeLiftFrac: 0.2,
    /** angular water damping (N m s/rad), body frame */
    rollDamp: 1100,
    pitchDamp: 2200,
    yawDamp: 2200,
    /** angular damping while airborne */
    airAngDamp: 1000,
    /** air-time torque aligning the hull with its flight path (N m/rad) */
    airAlign: 3000,
    /** air-time torque leveling the hull (N m/rad) */
    airLevel: 800,
    /** yaw torque per (steer * forward speed) from rudder/keel */
    rudder: 100,
    /** roll torque per (yawRate * speed); banks into the turn */
    lean: 20,
    /**
     * BALLAST TANKS (dive mode). A fill 0..1 of sea water adds weight (a real downward force at the centre of mass,
     * not extra inertia). The PLAYER NEVER DRIVES THE BALLAST (stage 2c): the pilot layer floods toward neutral buoyancy as the hull
     * goes under, holds neutral while submerged, and blows when the boat surfaces. The planes and the thrust do the flying.
     * Arithmetic: the hull buoyancy springs saturate at hullMaxDepth, so the most the hull can ever float is
     *   Bmax = n * k * hullMaxDepth = (m g / draft) * hullMaxDepth = 350 * 9.81 / 0.25 * 1.0 = 13.7 kN  (= 1400 kg of water).
     * The hull itself weighs 350 kg, so it is neutrally buoyant when the tanks hold 1400 - 350 = 1050 kg.
     * mass = 1100 kg: a FULL tank is 50 kg (490 N, 3.6 % of Bmax) heavier than neutral. The neutral fill is fNeutral = (Bmax - m) / mass = 0.955.
     * The tanks sit at the centre of mass. The boat's rigid-body mass stays 350 (the tanks only add weight).
     */
    ballast: {
      mass: 1100,
      /** fill per second while flooding toward neutral (the dive pitch needs the hull heavy within about a second) */
      floodRate: 1.0,
      /** fill per second while blowing (compressed air) when the boat is surfacing or out of the water: the tanks must be empty by the
       *  time a steep exit leaves the water, or the stored water (weight, not inertia) would pull the jump down harder than 1 g */
      blowRate: 1.5,
      /** fill per second at which a surfaced boat blows its tanks back to 0 */
      surfaceBlowRate: 0.7,
      /** the pilot starts flooding when the nose is held below this (deg, as a magnitude) with Down pressed: the dive intent on the surface */
      floodPitchDeg: 4,
      /** surfacing: with the nose up (pitch target above surfaceBlowPitchDeg) and the centre shallower than blowDepth (m) the tanks blow
       *  so the hull arrives at the surface light enough to float and plane. Deeper than blowDepth the ballast stays neutral whatever the keys do. */
      blowDepth: 6,
      surfaceBlowPitchDeg: 4,
      /** LOW-SPEED TRIM (fallback below about lowSpeed m/s, where the planes are too weak to fly the boat): the valves trim the fill
       *  around neutral by intentFill x (held pitch / max pitch), nose down = heavy. A standstill boat held nose-down sinks slowly
       *  (at most 4.5 % of the buoyancy = 490 N), nose up it rises slowly. Fades out above lowSpeed + lowSpeedBand. */
      intentFill: 0.045,
      lowSpeed: 1.5,
      lowSpeedBand: 2.5,
    },
    /** DIVE (stage 2 / 2c): everything that only matters with the hull under water */
    dive: {
      /** DEPTH LIMITS. The boat keeps `seabed.clearance` of water under it (measured from the hull bottom to the sea bed under the boat
       *  and a little ahead along its velocity) and stays above maxDepth (m below the surface, centre of mass). Both are soft:
       *  the pilot limits the descent RATE to (margin / limitTau) so the pitch eases toward level and then climbs; there is no clamp. */
      maxDepth: 22,
      limitTau: 1.0,
      /** the sea-bed lookahead (s) along the boat's velocity */
      lookAhead: 2.5,
      /** the hull "deep" factor: by how far its TOP corners are below the surface: 0 at deepStart (m), 1 at deepStart + deepRamp. Using
       *  the top means a boat riding waves never trips it. */
      deepStart: 0,
      /** ... and only with the ballast fill above this (it ramps in from 0): a surface boat with empty tanks that a big wave washes over is
       *  still a planing boat (sea state 1 has 3 m crests) */
      deepMinFill: 0.3,
      deepRamp: 0.4,
      /** ArrowUp does nothing unless the centre of mass is deeper than this (m): on the surface only ArrowDown works */
      surfaceDepth: 0.25,
      /** fully wetted forward drag (N s^2/m^2) = 0.5 x 1025 x Cd x A, so Cd x A = 0.0137 m2. With about 5.5 kN of thrust (maxThrust + speedHoldMax) the
       *  under-water top speed is sqrt((5500 - linear drag) / 7) = about 26.5 m/s, 95 % of the 27.9 m/s surface top speed (user: "the speed should not
       *  decrease underwater"). Reasoning: a planing hull on the surface pays wave and spray drag; a submerged one is a smooth closed body with
       *  no wave-making (Cd 0.025 on 0.55 m2 of frontal area: a jet-boat sized fuselage), so its drag per m/s^2 is a fraction of the old game-feel 36. */
      dragForwardSub: 7,
      /** fully wetted vertical (cross-flow) drag (N s^2/m^2): 0.5 * 1025 * 0.45 * 3.8 m^2 plan area. Together with the hull alignment
       *  below it makes the velocity follow the nose. */
      dragVerticalSub: 900,
      /** HULL ALIGNMENT: the vertical (and lateral, under water) cross-flow force acts at this local z (+ aft) so a velocity that is off
       *  the nose makes a weathervane torque (the hull is stable like an arrow, the velocity follows the nose). */
      alignOffset: 0.5,
      /** lateral cross-flow drag fully under water (N s^2/m^2): a submerged hull has no keel lift, the sides push against the water */
      dragLateralSub: 700,
      /** height (m, local) of the centre of buoyancy of the fully submerged hull = the hull volume centre (0.15 above the
       *  centre of mass). The buoyancy samples sit at the bottom (-0.3); the force moves up to here as the hull goes under,
       *  which gives a righting moment (otherwise the boat is upside-down-stable under water) */
      centreOfBuoyancyY: 0.15,
      /** PITCH CONTROL (like the glider's stick, but an ATTITUDE HOLD): ArrowDown / ArrowUp command a pitch RATE (deg/s) on the attitude
       *  target, limited to +-pitchMaxDeg. On release the pilot holds the attitude the hull has; it never levels the boat or holds a depth. */
      pitchRateDeg: 60,
      pitchMaxDeg: 60,
      /** pilot PD on pitch error (rad of plane deflection per rad) and rate (per rad/s) */
      pitchKp: 3,
      pitchKd: 1.0,
      /** gain scheduling: the plane command is scaled by (refSpeed / speed)^schedPow above this speed (m/s). Dynamic pressure grows
       *  with speed^2, so a power of 2 would keep the loop gain constant; 1 keeps more authority at planing speed (the hull
       *  buoyancy fights a nose-down pitch on the surface) and the loop still has margin at the 12 m/s under-water top speed. */
      refSpeed: 6,
      schedPow: 1,
      /** a boat that has been under water counts as a PROJECTILE out of the water (no air-control assist) until it has floated on the
       *  surface this long (s) */
      dwellMax: 1.5,
      /** while a projectile (see dwellMax) the heave dashpots (buoyancy and heaveDamp) are scaled by this: they are wave-radiation damping
       *  and would brake a 10 m/s exit with 20+ kN. A landing is then cushioned by buoyancy and the cross-flow drag only. */
      exitDampFactor: 0.1,
    },
    /** Dive planes: a bow pair and a stern pair of small hydrofoils. Lift = 1/2 rho v^2 S CL(alpha), alpha = deflection - w/u.
     *  They are wet-gated by their own depth and work when the hull is deep or the pilot is steering the attitude (they sit at hull-bottom height so a planing boat can use them at the surface). */
    planes: {
      /** local position of each pair: z (- is forward), y, and they are mirrored left/right so only the lift matters */
      bowZ: -1.1,
      sternZ: 1.35,
      y: -0.3,
      /** total area of one pair (m^2) */
      area: 0.12,
      /** lift slope (per rad, low aspect ratio) and the stall limit of CL */
      clAlpha: 3.5,
      clMax: 0.9,
      /** deflection limit (deg) and actuator speed (rad/s) */
      maxDeg: 25,
      rate: 1.5,
      /** depth of the plane below the surface over which it counts as wet (m) */
      wetRamp: 0.2,
      /** water density (kg/m^3) */
      rho: 1025,
    },
  },
  tow: {
    /** arcade: fraction of the rope reaction (force and torque) the BOAT feels; the glider feels all of it */
    boatReactionScale: 0, // one-way tow: the boat tows, the glider never pulls the boat back (user request)
    /** time constant (s) of the low-pass on the rope reaction applied to the boat */
    boatReactionTau: 0.4,
    /** tow damper: damping rate (1/s) of the glider's velocity relative to the boat along a taut rope */
    towDamp: 0,
    /** damping rate (1/s) of the glider's vertical swing across the taut rope (kills the elevation pendulum) */
    /** one-sided tow damper (1/s): resists the glider closing on the boat along a taut line (anti-slack; never pushes it forward), fades near the water */
    /** REMOVED arcade assists (kept at 0 so the leva panel / tests can switch them back on): pay-out follow push (1/s per m/s
     *  the line outruns the glider, capped at payFollowMaxG g), weight carry while paying out (fraction of weight at
     *  payAssistRate m/s), line-end snubber (1/s, capped at snubMaxG g, over the last snubTime s of slack) */
    payFollowGain: 0,
    payFollowMaxG: 2,
    payLiftAssist: 0,
    payAssistRate: 12,
    snubGain: 0,
    snubMaxG: 2,
    snubTime: 0.5,
    /** anti-closing damper (1/s, one-sided, high up only) and the vertical swing damper (1/s): the remaining stabilisers,
     *  much weaker than before; the rope's own Kelvin-Voigt damping and the wing's aerodynamic damping do the rest */
    towCloseDamp: 4,
    /** airbrake against overrunning the boat: braking rate (1/s) on the closing speed, active once the glider is nearer than
     *  overrunStart x the rope length behind the boat (along its heading), at full strength by overrunFull x the rope length */
    overrunBrake: 8,
    /** ... times this while the glider is wet / floating (it drifts on past a slowing boat otherwise: the water drag is small) */
    overrunWetBoost: 4,
    overrunStart: 1.0,
    overrunFull: 0.6,
    towSwingDamp: 2,
    /** cap (N) on the upward rope pull on the boat, so the nozzle stays in the water */
    boatPullUpMax: 120,
    /** kite window: the rope elevation (deg above the boat's horizontal plane) where lift starts to fade, and the
     *  elevation where it has faded to the limit (the soft cap on the elevation) */
    windowStartDeg: 40,
    maxElevationDeg: 55,
    /** same for the azimuth off the boat's wake direction (deg): the glider stays behind the boat */
    azimuthStartDeg: 60,
    azimuthEndDeg: 100,
    /** the window only acts while the line is tight: it fades in as (winch-mount distance / rope length) goes from this to 1 */
    tautStart: 0.9,
    /** damping (1/s) of the glider's forward motion relative to the boat at the azimuth edge (keeps it from overtaking) */
    windowDamp: 1.5,
    /** lift multiplier at the edge of the window */
    windowLiftMin: 0.6,
    /** nose-down trim added at the edge (deg of commanded alpha) */
    windowNoseDownDeg: 10,
    /** extra downward force at the edge, as a fraction of the glider's weight (grows with edge^2) */
    windowSinkG: 0.2,
    /** extra downward force (x weight) that ramps in over 8 deg beyond maxElevationDeg: the hard cap */
    windowHardG: 2,
  },
  rider: {
    /** prone preview: hip height above the plate (m) so the wings clear the boat */
    proneHipHeight: 1.5,
    /** leg swing at lean = +-1 (deg) */
    maxLegSwingDeg: 30,
    /** opposite torso counter-twist at lean = +-1 (deg) */
    torsoTwistDeg: 8,
    /** pitch posture: chest / head tilt (deg) at full S (forward-down) or full W (up) */
    torsoPitchDeg: 14,
    headPitchDeg: 30,
    /** seconds for the pose to blend standing <-> prone */
    poseTime: 0.9,
    /** lean input smoothing (1/s) */
    leanRate: 8,
    /** on-board reaction: deg of back-lean per m/s^2 of forward acceleration */
    leanAccelDegPerMs2: 0.7,
    /** on-board reaction: deg of side-lean per m/s^2 of centripetal acceleration */
    leanTurnDegPerMs2: 0.9,
    /** max reaction lean (deg) */
    leanMaxDeg: 9,
    /** smoothing of the reactions (1/s) */
    reactRate: 5,
    /** knee flex (deg) per m/s^2 of vertical boat acceleration, max (deg) */
    kneeDegPerMs2: 1.2,
    kneeMaxDeg: 22,
    /** max elevon flap deflection (deg) */
    maxFlapDeg: 35,
    /** pitch/roll command smoothing (1/s) */
    cmdRate: 10,
    /** local points in the glider frame (forward -Z, up +Y, origin at the rider's hips) */
    mountPoint: [0, 0.375, -0.45] as [number, number, number],
    /** hand grips in the glider frame, [left, right], standing and prone arm poses */
    gripStand: [[-0.27, -0.42, -0.22], [0.27, -0.42, -0.22]] as [number, number, number][],
    gripProne: [[-0.24, -0.1, -1.06], [0.24, -0.1, -1.06]] as [number, number, number][],
  },
  glider: {
    /** seconds for the wings to go from packed to fully open (includes the angel-display beat) */
    foldTime: 1.1,
    /** keyframes: Euler XYZ degrees per joint (matrix Rx*Ry*Rz), right wing, parent frame = glider frame
     *  (shoulder) or the parent bone frame (elbow, wrist). Bone axis = +X, feather plane = XZ, normal = +Y. */
    keyPacked: {
      shoulderX: 35,
      shoulderY: 72,
      shoulderZ: 0,
      elbowX: 0,
      elbowY: -162,
      elbowZ: 43,
      wristX: 0,
      wristY: -10,
      wristZ: 0,
    },
    keyDisplay: {
      shoulderX: 0,
      shoulderY: -10,
      shoulderZ: 60,
      elbowX: 0,
      elbowY: -8,
      elbowZ: 10,
      wristX: 0,
      wristY: -5,
      wristZ: -20,
    },
    keyOpen: {
      shoulderX: 0,
      shoulderY: -27,
      shoulderZ: 3,
      elbowX: 0,
      elbowY: 0,
      elbowZ: 0,
      wristX: 0,
      wristY: 0,
      wristZ: 0,
    },
    /** DIVE keyframe (render pose, also blended by the shared computeWingPose for tests): the protective SHIELD, right wing, glider frame.
     *  Three rigid panels hinged about their chord-wise (local Z) edges, so every joint is a pure Z rotation: inner panel (roof, droops 30 deg
     *  from the ridge), outer panel (flank wall, ~100 deg from the ridge), tip fin (belly facet, folds under toward the keel). Cross-section:
     *  a faceted hexagon around the body (see docs/refs/07-dive-front-sketch.png). The roof toes in 2 deg and the walls 12 deg and the belly fins 3 deg about the
     *  vertical (aft ends closer together), so the shell narrows toward the stern; the numbers are Ry(toe) * Rz(droop) per panel, composed to local joints. */
    keyDive: {
      shoulderX: 0,
      shoulderY: -2,
      shoulderZ: -30,
      elbowX: 5.04,
      elbowY: -8.65,
      elbowZ: -71.62,
      wristX: -8.81,
      wristY: -1.86,
      wristZ: -70.14,
    },
    /** RENDER-ONLY wing keyframes (stage 5a jet-wingsuit). The physics reads keyPacked / keyDisplay / keyOpen above through
     *  effectiveWingFactor, so those stay as they were; the rigid panels use their own packed and open poses. Same Euler XYZ degrees convention.
     *  Open: all panels flat in one plane, the sweep is in the panel shapes. Packed: the wing swings to point aft (shoulderY -90), then the
     *  outer panels accordion back over it (Z hinges at +-180), a slim slab flat against the pack, pointing down when standing. */
    render: {
      /** HANGING WING (docs/refs/11-wingsuit-packed-back.png): the wing pivots down on its shoulder pod and hangs along the flank, outside the arm,
       *  tilted 15 deg outward (shoulderY -75: the span runs down-and-out, the chord inward, the deck faces the back). The hinges stay straight
       *  (elbow 0), the winglet kicks OUTWARD in the wing plane (wristY 90, pivoted at the leading edge, see `tipPivot`). */
      keyPacked: {
        shoulderX: 0, shoulderY: -75, shoulderZ: 0,
        elbowX: 0, elbowY: 0, elbowZ: 0,
        wristX: 0, wristY: 90, wristZ: 0,
      },
      /** open: a little dihedral (the wing rises outward), the hinge line bends 3 deg, the winglets are canted up 50 deg */
      keyOpen: {
        shoulderX: 0, shoulderY: 0, shoulderZ: 6,
        elbowX: 0, elbowY: 0, elbowZ: 3,
        wristX: 0, wristY: 0, wristZ: 50,
      },
      /** the panel chords are telescoped to this fraction while stowed (plates slide under each other), 1 when open */
      packedChord: 0.4,
      /** the inner and outer panel spans are scaled to this while hanging (the winglet to `packedTip`), 1 when open */
      packedSpan: 0.7,
      packedTip: 0.85,
      /** the shoulder joint sits this far (m, glider frame, right wing) from the pod while hanging, so the wing hangs outside the arm; eases to 0 on the unfold */
      packedOffset: [0.44, 0, -0.06] as [number, number, number],
      /** the chord position (wing frame z) the winglet turns about when it kicks out: its leading-edge end, so it sticks out from the wing's outer edge */
      tipPivot: 0.5,
      /** hinge pin offsets (m) along the panel normal at the elbow and the wrist, so a folded panel lies on top of its parent */
      pin: [0.0115, 0.0173] as [number, number],
    },
    /** dive blend: dive = 0 is exactly the fold pose, dive = 1 is keyDive */
    dive: {
      /** seconds for rider.dive to travel 0 -> 1 */
      time: 0.8,
      /** transformer phases: [start, end] of dive (0..1) in which each part moves. Parts barely overlap so each move reads.
       *  shoulder: the roof panels rise and swing down into the ridge, elbow: the flank walls fold down, wrist: the tip fins tuck under the belly.
       *  tuck = arms, sticks, legs (runs first, clears the way).
       *  PHYSICS: `feathers` is read by featherDiveBlend, which the glider uses for its dive-plane area. Do not move it. */
      shoulder: [0.1, 0.35] as [number, number],
      elbow: [0.3, 0.55] as [number, number],
      wrist: [0.5, 0.7] as [number, number],
      feathers: [0.0, 0.4] as [number, number],
      tuck: [0.0, 0.15] as [number, number],
      /** shoulder rail: where the shoulder joint slides to at dive = 1 (glider frame, right wing): the ridge, above the back, with the leading edge ahead of the helmet */
      slide: [0.055, 0.46, -0.75] as [number, number, number],
      /** snap-lock overshoot at the end of each phase (fraction of the travel), the part clicks into place */
      overshoot: 0.08,
      /** body tuck at dive = 1 (all blended by eased dive, 0 = exactly the flying body) */
      body: {
        /** hip x (m) of each leg, normally 0.095: legs together */
        legX: 0.075,
        /** grip targets (glider frame, left then right) the hands tuck to along the flanks */
        gripTuck: [[-0.15, 0.0, -0.2], [0.15, 0.0, -0.2]] as [number, number, number][],
      },
    },
    fold: {
      /** fold value at which the DISPLAY keyframe is reached */
      displayFold: 0.45,
      /** feather spread (0 closed .. 1 open) at the display keyframe */
      displaySpread: 0.55,
      /** stagger: fraction of the fold travel each joint waits before starting */
      shoulderDelay: 0,
      elbowDelay: 0.12,
      wristDelay: 0.24,
      /** feather ripple: delay (fraction of travel) of the tip-most feather relative to the root-most */
      ripple: 0.3,
      /** snap-lock overshoot at full open, as a fraction of the last keyframe segment */
      overshoot: 0.06,
      /** the empennage spreads this much later than the wings */
      tailLag: 0.12,
    },
    wing: {
      /** shoulder joint position (right side) in the glider frame: the leading-edge root of the wing, beside the pack */
      root: [0.14, 0.2, -0.5] as [number, number, number],
      /** panel spans (m): inner panel on the humerus, outer panel on the forearm, tip fin on the hand. Open span = 2 (root x + sum) = 2.64 m */
      humerus: 0.46,
      forearm: 0.5,
      hand: 0.3,
      /**
       * PHYSICS ONLY: feather sets. The wing has no feathers any more, but `effectiveWingFactor` (the lift area vs fold) still reads these
       * numbers, so they must not change. Nothing renders them.
       */
      sets: [
        { name: 'coverts', bone: 0, n: 4, t0: 0.12, t1: 0.85, len0: 0.3, len1: 0.3, width: 0.1, layer: 0.034, closed0: 76, closed1: 70, open0: 27, open1: 27 },
        { name: 'secondaries', bone: 1, n: 6, t0: 0.04, t1: 0.94, len0: 0.7, len1: 0.5, width: 0.14, layer: 0.0, closed0: 80, closed1: 88, open0: -12, open1: 24 },
        { name: 'primaries', bone: 2, n: 6, t0: 0.06, t1: 0.7, len0: 0.52, len1: 0.3, width: 0.14, layer: -0.026, closed0: 80, closed1: 88, open0: 12, open1: 17 },
      ],
      /**
       * Panel planform, open pose, wing-plane coordinates relative to the shoulder (x outward, z aft). One entry per node: the shoulder root,
       * the elbow hinge, the wrist hinge, the tip. `le` / `te` are the leading and trailing edge z at that node. The hinge lines are the
       * straight edges x = const between the nodes. Leading edge: a root strake (LERX, 45 deg) on the inner panel, 33 deg outer and tip fin; trailing edge straight (z 0.74); the tip fin is a swept-back upturned winglet.
       */
      le: [-0.25, 0.2, 0.5, 0.7] as number[],
      te: [0.74, 0.74, 0.74, 0.74] as number[],
      /** tip fin (winglet) trailing point (x relative to the wrist hinge, z) */
      tipPoint: [0.17, 0.98] as [number, number],
      /** tip fin trailing point (x relative to the wrist hinge, z) */

    },
    /** UNDER WATER (stage 3, dive mode): the glider forces when the rider is in the dive pose. Every term is gated by the dive pose
     *  (`gateStart`..`foldedDive` of rider.dive), so an open wing behaves exactly as before. */
    underwater: {
      /** water density (kg/m3) */
      rhoWater: 1025,
      /** the medium (air -> water) blends over this height band (m) around the local surface, per aero / hull point */
      band: 0.3,
      /** effective lifting area (m2) in the dive pose: only the two hand tips act as dive planes (2 x 0.04) */
      diveArea: 0.08,
      /** dive pose counts as FOLDED above this rider.dive: no planing skim, no splashdown latch, no crash test */
      foldedDive: 0.85,
      /** the underwater forces start to blend in above this rider.dive */
      gateStart: 0.6,
      /** the dive planes (hand tips) hang this far (m) below the centre, in the body frame: the medium for the plane forces is sampled there */
      planeDrop: 0.35,
      /** hull drag (folded body): forward Cd and frontal area (m2). A streamlined torpedo (the dive pose of DIVE_PLAN section 2: prow, closed hull, stern fin): Cd x A = 0.006 m2, about 2.3 kN at 28 m/s (was 0.036 m2, 14 kN at 28 m/s: far over maxTension) */
      hullCd: 0.08,
      hullArea: 0.075,
      /** cross-flow drag of the prone hull (sideways and up / down): Cd and projected area (m2). Gives the hull its alignment with the flow */
      crossCd: 1.0,
      crossArea: 0.6,
      /** rider buoyancy as a fraction of body weight (slightly positive: a lung full of air) */
      buoyancy: 1.03,
      /** hull sample points along the body (m, hips frame z; forward is -z), they share drag and buoyancy equally and give the righting / pitch damping */
      hullZ: [-0.8, -0.3, 0.2] as [number, number, number],
      /** trim angle of attack (deg) of the dive planes with no input: ZERO lift (the flight alpha0Deg is 2, so the alpha is -2; it was +1 = CL 0.18, harmless at 12 m/s but 4.6 kN of lift at 26 m/s, which held the rider up at the surface against the rope) */
      trimDeg: -2,
      /** a folded rider keeps the stiff line under water, except while the boat is still faster than this (m/s; above the 12 m/s under-water top speed of the boat): the entry transient, where the soft (wet) line takes the snatch */
      softLineSpeed: 99,
      /** ... and only deeper than this (m below the surface): within it (the entry and exit transients) the soft line takes the snatch */
      softLineDepth: 4,
      /** above this speed (m/s) the pilot's plane deflection (alpha swing from the trim) is scaled by (ref / V)^2: the force on the planes and the cross-flow on the hull go with V^2, so the same force as at this speed is all a fast tow gets */
      planeRefSpeed: 14,
      /** cap (x air value) on the angular damping scale in water: a damping scaled by rho would be unstable at 60 Hz */
      dampMax: 2.5,
      /** open wing (or still folding) AND the dive is on (boat under water or rider mid fold): a sink rate above this (m/s) at water contact is a wipeout */
      crashEntrySink: 6,
      /** AUTO-FOLD: while the boat is under water the rider folds so that the dive pose is complete before contact */
      auto: {
        enabled: true,
        /** the boat counts as "under water" (the dive rules start) once its hull-deep factor (boat.deep, 0..1) is above this: early enough that the fold is done before the glider, slowed by the boat's drag, reaches the water */
        boatUnderDeep: 0.05,
        /** extra seconds on top of dive.time: the fold starts when the time to contact is below dive.time + margin */
        margin: 0.7,
        /** ... or whenever the centre is lower than this (m above the water) */
        lowAlt: 4,
        /** REOPEN: folded, centre above the water by more than this (m), climbing, boat nearer the surface than reopenBoatDepth (m) */
        reopenAbove: 0.5,
        reopenBoatDepth: 1,
        /** BREACH: folded with the boat nearer the surface than reopenBoatDepth + 1 m, the pilot climbs the rider to this height (m) above the water (the altitude hold, on the dive planes) */
        breachAlt: 8,
        /** ... at up to this climb rate (m/s) */
        breachClimb: 5,
        /** SELF-DIVE (paravane): TOWED, boat on the surface, S held. The rider dives itself and is towed from above. */
        self: {
          /** S counts as held above this smoothed pitch command (0..1) */
          sHeld: 0.5,
          /** the commit timer runs while S is held, the centre is lower than this (m), sinking faster than minSink (m/s), airspeed above minSpeed (m/s), wings open and not floating */
          alt: 8,
          minSink: 0.3,
          minSpeed: 14,
          /** S held this long (s) inside that zone = the player means it: the wings fold and the flare / S fade / altitude hold stand down. Shorter = a tap: it skims as before (the timer decays at 2x when S is let go) */
          commitTime: 0.6,
          /** ... but already after fastTime (s) when the time to contact is below fastTc (s): the fold needs dive.time (0.8 s) to finish before the water */
          fastTime: 0.3,
          fastTc: 2.2,
          /** soft depth limit for a self-dived rider (m below the surface): S authority fades from softDepth0 to nothing at softDepth1, and the dive planes add up to pullDeg of nose-up alpha there (plus 2 deg per m beyond it, at most 8 deg). No clamp */
          softDepth0: 6,
          softDepth1: 10,
          pullDeg: 4,
        },
      },
    },
    /** Phase 5 flight body. Body frame: forward -Z, up +Y, right +X (same as the rig). */
    flight: {
      mass: 95,
      /** body-frame principal inertia (kg m^2): x = pitch axis, y = yaw axis, z = roll (long) axis */
      inertia: [35, 40, 15] as [number, number, number],
      /** centre of mass relative to the rig origin (hips), glider frame. The rope mount is config.rider.mountPoint. */
      cg: [0, 0.3, -0.35] as [number, number, number],
      airDensity: 1.2,
      /** wing area (m2) at full fold, and the arcade multiplier on top of it */
      wingArea: 3.6,
      liftBoost: 1.4,
      /** above this airspeed (m/s) lift grows only at liftOverRate of the extra speed (lift ~ v^2 below it) */
      liftRefSpeed: 40,
      liftOverRate: 0.25,
      /** lift slope (1/rad), zero-lift offset (deg), stall angle (deg) and the width over which the stall develops (deg) */
      CLalpha: 3.4,
      alpha0Deg: 2,
      stallDeg: 16,
      stallWidthDeg: 10,
      /** post-stall flat-plate coefficients: CL = CLpost sin(2a), CD = CDpost sin^2(a) */
      CLpost: 1.0,
      CDpost: 1.3,
      CD0: 0.025,
      /** induced drag factor: CD = CD0 + k CL^2 */
      k: 0.115,
      /** extra body drag area that does not scale with the fold (m2) */
      bodyCdA: 0.12,
      /** structural / arcade load-factor limit: lift never exceeds this many g */
      maxG: 2.2,
      /** side force per rad of sideslip (in CL units) */
      CYbeta: 0.8,
      /** pitch: trim alpha (deg), stiffness (N m per Pa per rad), control (N m per Pa at full stick) */
      trimDeg: 8,
      /** W / S command the angle of attack: neutral = trimDeg, full W = maxAlphaDeg (just under the stall), full S = minAlphaDeg */
      maxAlphaDeg: 14.4,
      minAlphaDeg: -9,
      /** dive flare: S authority fades out between flareHiAlt and flareLoAlt (m above the water); below flareHiAlt a sink faster than flareSink (m/s) adds flareGain deg of alpha per m/s */
      /** full S settles at about this descent angle (deg) with diveHold rad of extra alpha per rad of steeper path */
      diveGammaDeg: 15,
      /** ... but never steeper than this sink rate (m/s): at 140 km/h a 15 deg dive would sink too fast for the flare */
      diveMaxSink: 8,
      diveHold: 1.5,
      flareHiAlt: 8,
      flareLoAlt: 3,
      flareSink: 3,
      flareGain: 2,
      /** ALTITUDE HOLD (autopilot on the commanded alpha while there is no W/S input): outer loop climb-rate target = holdKp * altitude
       *  error (clamped to +-holdMaxClimb m/s); inner loop alpha = feed-forward level alpha + holdKv * climb-rate error + integral
       *  (holdKi, anti-windup). On release the held altitude is where the glider would settle: y + climb rate * holdLead s.
       *  The held altitude never exceeds the kite window (rope elevation holdWindowDeg) and never goes below holdMinAlt m above the water. */
      holdKp: 0.8,
      holdKv: 0.1,
      holdKi: 0.04,
      holdMaxClimb: 3,
      holdLead: 0.8,
      holdWindowDeg: 38,
      holdMinAlt: 2,
      /** LOW SPEED hint: the autopilot is out of alpha (at maxAlpha) and the glider is still sinking faster than this (m/s) */
      lowSpeedSink: 0.8,
      /** flight-path feedback on the commanded alpha (phugoid damping): alpha target -= pathDamp * path angle */
      pathDamp: 0.35,
      pitchStiff: 14,
      /** extra auto-level of the pitch attitude toward 0 when there is no input (N m/rad) */
      pitchLevel: 0,
      /** roll: control (N m per Pa), auto-level spring (N m per Pa per rad of bank), dihedral (per rad of sideslip) */
      rollControl: 0.75,
      rollLevel: 0.9,
      dihedral: 0.5,
      /** yaw: weathervane (N m per Pa per rad), coordinated yaw per unit roll command */
      yawStiff: 1.2,
      yawCoord: 0.15,
      /** angular damping per m/s of airspeed (N m s/rad per m/s), pitch / yaw / roll */
      pitchDamp: 28,
      yawDamp: 6,
      rollDamp: 3.5,
      /** angular damping that does not depend on airspeed (N m s/rad), pitch / yaw / roll */
      baseDamp: [6, 8, 4] as [number, number, number],
      /** water contact */
      draft: 0.15,
      /** damping ratio of the water contact (>1: inelastic, skims instead of bouncing) */
      contactDamping: 1.4,
      waterLin: 30,
      waterQuad: 1.0,
      planeStart: 4,
      planeFull: 12,
      planeDragCut: 0.75,
      planeLift: 1.0,
      /** wingtip clearance (m) kept over the water when banking, and the half span (m): the bank command fades before a tip touches */
      tipClearance: 0.3,
      tipHalfSpan: 1.3,
      /** crash limits */
      /** CRASHED only when the glider really enters the water: vertical impact speed (m/s), nose-down pitch (deg) into the water.
       *  (No airborne rule, and no wingtip rule: a tip that touches just drags.) */
      /** gentle splashdown (floats, can take off again) vs wipeout: crash above this sink speed (m/s), nose-down pitch (deg) and with a wingtip
       *  in the water above this bank (deg) and water speed (m/s). Wet for splashDelay s with wetness over splashWet = SPLASHDOWN */
      crashBankDeg: 60,
      crashWingSpeed: 6,
      splashWet: 0.15,
      splashDelay: 0.25,
      /** wetted trim: restoring torque (N m / rad) toward skimTrimDeg and pitch-rate damping, scaled by how wet the glider is */
      skimTrimK: 1500,
      skimTrimDeg: 8,
      skimTrimDamp: 150,
      crashVy: 10,
      crashNoseDeg: 25,
      /** fully submerged: centre this far under the surface (m); stopped in the water: speed (m/s) */
      crashSubmerge: 0.5,
      /** arcade launch assist: upward force as a fraction of weight while the wings unfold (fades with the fold) */
      launchAssist: 0.8,
      /** low-speed attitude hold: below slowLevelV0 m/s airspeed a restoring pitch torque (N m / rad) holds the nose level (fades out by V1) */
      slowLevelK: 500,
      slowLevelV0: 12,
      slowLevelV1: 18,
      /** torque authority floor while the wings are still folding (fraction) */
      minAuthority: 0.5,
      /** alpha (fraction of stall) for the HUD stall warning */
      stallWarnFrac: 0.85,
    },
    preview: {
      /** -1 = off, else 0..1 */
      foldOverride: -1,
      /** -1 = off, else 0..1 */
      poseOverride: -1,
      /** -1 = off, else 0..1 */
      diveOverride: -1,
      useLeanOverride: false,
      leanOverride: 0,
      usePitchOverride: false,
      pitchOverride: 0,
      useRollOverride: false,
      rollOverride: 0,
    },
  },
  rope: {
    /** segments (particles = segments + 1). Read at construction. */
    segments: 32,
    /** XPBD substeps per 60 Hz step */
    substeps: 10,
    /** Newton iterations of the (tridiagonal-solved) XPBD system per substep */
    iterations: 2,
    /** linear density (kg/m) */
    density: 0.06,
    /** axial stiffness EA (N): a soft tow line, about 10 % stretch at 400 N */
    EA: 160000,
    /** axial stiffness (N) while the glider is wet / floating */
    EAWet: 12000,
    /** ... and below this altitude (m) */
    softAlt: 1.2,
    /** reel-in speed (m/s) while the player is not reeling (E / wheel): slipped-out line is wound back at this rate */
    returnRate: 1.2,
    /** rope diameter (m) for air drag */
    diameter: 0.009,
    airCd: 1.2,
    airDensity: 1.2,
    /** extra linear air/structural damping (1/s) */
    airDamp: 0.15,
    /** axial damping time tau = c / k (s): Kelvin-Voigt damping of every segment (kills axial ringing) */
    dampTime: 0.15,
    /** > 0: damping set per length for this damping ratio of a dampMass (kg) body at the end (see Rope.dampTau), capped at dampMax (s); 0 = use dampTime */
    dampRatio: 1.0,
    dampMass: 95,
    dampMax: 0.5,
    /** constant-tension winch (glider): slack (m) beyond this is reeled in automatically ... */
    takeUpStart: 1.5,
    /** ... at up to this rate (m/s); the player's chosen length is restored by payout once the line pulls again */
    takeUpRate: 7,
    /** the glider is closing on the boat faster than takeUpCloseSpeed (m/s) with more than takeUpCloseSlack (m) of slack: the drum reels at takeUpFastRate (m/s) */
    takeUpCloseSpeed: 0.3,
    takeUpCloseSlack: 0.2,
    /** tension (N) the constant-tension winch holds while the glider closes on the boat */
    takeUpTension: 400,
    takeUpFastRate: 30,
    /** no take-up while sinking faster than this (m/s), or below 3 m altitude, or while paying out with Q */
    takeUpMaxSink: 3,
    /** take-up stays off this long (s) after the player releases Q */
    takeUpHold: 0.1,
    /** net buoyancy at full immersion, in multiples of the rope weight (floats when > 1) */
    buoyancy: 1.6,
    /** immersion depth for full wetness (m) */
    wetDepth: 0.05,
    /** water drag rate (1/s) = waterLin + waterQuad * |v_rel| */
    waterLin: 3,
    waterQuad: 0.8,
    /** the end force is clamped to this (N). Becomes the weak link in Phase 6 */
    maxTension: 8000,
    /** HUD warning fraction */
    warnFrac: 0.85,
    minLength: 3,
    maxLength: 140,
    maxPayRate: 16,
    maxReelRate: 16,
    /** winch power (W): reel rate = min(maxReelRate, power / tension) */
    winchPower: 40000,
    /** winch speed change limit (m/s^2) */
    winchAccel: 80,
    /** winch braking (m/s^2) when the key is released or the target is reached: a gentle stop, so the glider is not snatched */
    winchBrake: 25,
    /** extra rope length beyond the winch -> mount distance while docked (m) */
    dockedSlack: 0.3,
    /** glider tow: pay-out slows to a stop as slack builds up past half of this, and stops at this much (m) */
    paySlackLimit: 3,
    /** ... the same for a folded (dive pose) rider: the water brakes it hard and at once, so the line may only run out about this far ahead of it (m) */
    paySlackLimitFolded: 0.4,
    /** ... and the pay-out speed cap for a folded rider (m/s): the winch inertia must not run the line out faster than the water lets the rider fall back */
    foldedPayRate: 2.5,
    /** pay-out speed cap with the glider on the line (m/s) */
    gliderPayRate: 16,
    /** drum drag brake: payout fades out as the glider's airspeed falls from (payAirspeedMin + payAirspeedBand) to payAirspeedMin of the boat speed */
    payAirspeedMin: 0.75,
    payAirspeedBand: 0.08,
    /** glider pay-out is drawn by the glider: it starts above payTensionMin (N) and reaches the full rate at payTensionFull */
    payTensionMin: 30,
    payTensionFull: 120,
    /** rope length when the kite test is started (m) */
    kiteLength: 25,
  },
  kite: {
    mass: 95,
    area: 3.6,
    CL: 0.9,
    /** lift lost per rad of climb angle (heave damping) */
    liftSlope: 2,
    CD: 0.15,
    airDensity: 1.2,
    /** rest draft of the floating kite (m) */
    draft: 0.1,
    /** water drag: linear (N s/m) and quadratic (N s^2/m^2) */
    waterLin: 40,
    waterQuad: 1.2,
    /** planing: speed (m/s) where the drag cut starts / is complete, fraction of drag removed, and the
     *  lift (fraction of weight) when fully planing */
    planeStart: 5,
    planeFull: 16,
    planeDragCut: 0.7,
    planeLift: 0.5,
    /** visual bank (rad) per m/s^2 of lateral acceleration, max (deg) */
    bankPerAccel: 0.06,
    bankMaxDeg: 50,
  },
  controls: {
    /** glider pitch / roll axis smoothing (full range per second) */
    axisRate: 12,
    /** hold-to-accelerate throttle: seconds from 0 to full while the throttle key (Shift) is held, and from full to 0 after it is released */
    throttleRiseTime: 1.0,
    throttleFallTime: 0.7,
    /** ... while the glider is wet / floating the throttle comes up over this many seconds (a gentle restart from the water) */
    throttleRiseWet: 4.0,
    /** DIVE TOW SPEED CAP (m/s): REMOVED (Infinity) in commit 3 of the dive work. Stage 2d added a 13 m/s cap while the rider is in the dive pose
     *  because the boat surfaced from 12 m/s (under water) to 28 m/s (planing) and the folded rider, whose drag was 0.036 m2 x q, was slingshot.
     *  Now the boat keeps its surface speed under water (dragForwardSub 7) and the rider is a streamlined torpedo (hull Cd x A 0.006 m2), so there is no speed jump
     *  to cap. The mechanism stays (boat.controls.speedLimit) for tuning. */
    diveTowSpeed: Infinity,
  },
  game: {
    /** boat speed (m/s) needed to launch */
    launchSpeed: 11,
    /** boat speed (m/s) needed to launch while the boat is under water (the rider leaves folded, the dive pose needs no flying speed; the boat tops out at 12 m/s under water) */
    launchSpeedUnder: 5,
    /** low-tow warning: boat speed below minTowSpeed x this */
    lowTowMargin: 1.25,
    /** jump impulse: up and backward (m/s) */
    jumpUp: 5.5,
    jumpBack: 1,
    /** extra rope length at launch (m) */
    launchSlack: 1,
    /** ... for the folded launch under water (m): the water brakes the rider at once, so the line is left nearly taut */
    launchSlackFolded: 0,
    /** the winch pays out to this length during the launch (m), so the jump does not snatch the rope */
    launchRope: 5,
    /** blend of the rig from the plate to the body at launch (s) */
    launchBlend: 0.2,
    /** dock conditions */
    dockMaxLength: 4,
    /** the dock prompt stays off for this long after the launch ends (s), so the short default line does not offer it at once */
    dockDelay: 2.5,
    dockDistance: 2.5,
    dockRelSpeed: 5,
    dockTime: 1.0,
    /** crash: camera hold / respawn delay (s) */
    respawnDelay: 2,
  },
  /** shared by the chase cameras (glider + boat). Stiffnesses are critically-damped spring frequencies (rad/s). */
  flightCam: {
    distance: 9,
    height: 2.6,
    /** look-at: metres ahead of the glider (at rest) and above it (puts the glider in the lower third) */
    lookAhead: 4,
    lookRise: 1.3,
    /** spring stiffness: heading (camera swinging round behind the velocity), height (anchor y), offset (pull-back, swing), look target */
    headingStiff: 3,
    heightStiff: 5,
    posStiff: 8,
    lookStiff: 9,
    /** velocity look-ahead: seconds of travel added to the look target, capped (m) */
    lookAheadTime: 0.22,
    lookAheadMax: 7,
    /** most the look target may drop with a descent (m): keeps the horizon steady so a nose-down glider reads nose-down */
    lookDownMax: 0.8,
    /** camera roll as a fraction of the glider bank, and its spring stiffness */
    bankFollow: 0.25,
    rollStiff: 5,
    /** turn swing: camera moves to the outside of a turn by turnSwing m per rad/s of heading rate, capped at swingMax m */
    turnSwing: 7,
    swingMax: 3.5,
    /** weight of the boat in the look target when it is far off-axis (0..1) */
    boatBlend: 0.5,
    /** angle (rad) off the view axis where the boat starts to pull the look target, and the ramp width */
    boatAngle: 0.3,
    boatRamp: 0.6,
    /** framing assist: keep the boat inside this fraction of the half field of view; otherwise pull back / raise.
     *  The most pull-back (m) is framePull0 + framePullPerL * rope length; raise = frameRaise * pull-back */
    frameFill: 0.8,
    framePull0: 3,
    framePullPerL: 0.12,
    frameRaise: 0.35,
    frameStiff: 1.5,
    /** field of view: widens fovMin -> fovMax with speed; kick (deg) on launch / on big accelerations, decays at kickDecay (1/s) */
    fovMin: 60,
    fovMax: 90,
    fovSpeed: 38,
    fovKickLaunch: 11,
    fovKickAccel: 0.6,
    accelThreshold: 4,
    fovKickMax: 10,
    kickDecay: 1.6,
    minClearance: 1.5,
    orbitReturn: 3,
  },
  towCam: {
    /** camera distance behind the focus = back0 + backPerL * L (m) */
    back0: 8,
    backPerL: 0.35,
    height0: 3.5,
    heightPerL: 0.1,
    heightPerAlt: 0.5,
    /** focus weight toward the far end of the rope */
    farWeight: 0.6,
    /** spring stiffness (rad/s) of the focus point and of the heading */
    follow: 3,
    yawFollow: 2.5,
    minClearance: 1.5,
  },
  followCam: {
    distance: 10.5,
    height: 3.9,
    lookAhead: 3,
    lookRise: 1.6,
    headingStiff: 4,
    heightStiff: 5,
    posStiff: 8,
    lookStiff: 9,
    lookAheadTime: 0.2,
    lookAheadMax: 6,
    lookDownMax: 2,
    /** boat lean follow (fraction of the boat's roll) */
    bankFollow: 0.15,
    rollStiff: 5,
    turnSwing: 5,
    swingMax: 2.5,
    fovMin: 60,
    fovMax: 90,
    fovSpeed: 38,
    fovKickLaunch: 11,
    fovKickAccel: 0.6,
    accelThreshold: 4,
    fovKickMax: 10,
    kickDecay: 1.6,
    minClearance: 1.2,
    orbitReturn: 3,
  },
  ocean: {
    size: 1200,
    segments: 448,
    deepColor: '#0a4f78',
    shallowColor: '#1fb5b0',
    foamAmount: 0.6,
    sunSpecular: 1.0,
    /** small-scale procedural surface detail (speed cue): ripple normal strength, ripple scale (1 = ~0.5-4 m ripples),
     *  foam flecks, sun sparkle */
    detail: 1.0,
    detailScale: 1.0,
    flecks: 0.7,
    sparkle: 1.0,
  },
  /** boat / glider water effects (spray particles + foam wake) */
  waterFx: {
    /** global multiplier on every emission rate (0 = off) */
    amount: 1.0,
    /** rooster tail from the stern jet: particles/s at full speed and throttle, launch speed (x), spread */
    roosterRate: 420,
    roosterPower: 1.0,
    roosterSpread: 0.35,
    /** bow / chine side sheets: particles/s at full speed, outward speed (m/s) */
    sheetRate: 300,
    sheetOut: 6,
    /** hull slam after airtime: burst size per m/s of landing speed; hard-turn spray rate (particles/s) */
    slamBurst: 40,
    turnRate: 260,
    /** glider skim spray: rate multiplier */
    gliderRate: 1.0,
    /** foam wake: lifetime (s), width multiplier, brightness */
    wakeLife: 5,
    wakeWidth: 1.0,
    wakeBrightness: 1.0,
  },
  /** speed cues: screen-space speed lines and the drifting world reference objects */
  speedFx: {
    /** the lines start at linesStartKmh and are full at linesFullKmh */
    linesStartKmh: 60,
    linesFullKmh: 140,
    linesAmount: 1.0,
    /** instanced reference objects wrapped around the camera: marker buoys, foam patches, seabirds; range (m) */
    drifters: true,
    markerBuoys: 56,
    foamPatches: 90,
    seabirds: 26,
    range: 340,
  },
  /** render quality: auto (starts high, steps down to medium / low when the average frame time is high) or a fixed level.
   *  Scales the ocean grid, ocean / sky shader octaves, spray + drifter counts and the pixel ratio (capped at 1.5). See game/quality.ts */
  quality: {
    setting: 'auto' as 'auto' | 'low' | 'medium' | 'high',
  },
  environment: {
    sunElevationDeg: 38,
    sunAzimuthDeg: 140,
    fogColor: '#bcd9ea',
    fogDensity: 0.0035,
    /** sky-derived reflection map strength for metals */
    envIntensity: 0.75,
  },
  sky: {
    /** the horizon colour is environment.fogColor (the dome blends into the ocean fog) */
    zenithColor: '#3f7fd0',
    sunColor: '#fff2d6',
    /** sun disc angular radius (rad) and glow strength */
    sunSize: 0.03,
    sunGlow: 1.0,
    /** clouds: 0 = clear .. 1 = overcast, size (cloud-plane frequency), edge softness, opacity */
    cloudCoverage: 0.5,
    cloudScale: 3,
    cloudSoftness: 0.35,
    cloudOpacity: 0.9,
    cloudColor: '#ffffff',
    cloudShadeColor: '#9fb0c6',
    /** drift speed multiplier and direction (deg, 0 = +X) */
    cloudSpeed: 1.0,
    cloudWindDeg: 20,
    /** horizon haze strength and the height (sin of elevation) it reaches up to */
    hazeAmount: 0.4,
    hazeHeight: 0.2,
  },
  camera: {
    debugStart: [25, 12, 25] as [number, number, number],
    /** seconds to blend between camera modes and on game state changes */
    blendTime: 0.8,
    /** the camera never gets closer than this to the wave surface; below clearance + softness the clamp eases in (m) */
    waterSoftness: 1.2,
    /** subtle shake (togglable): rotation (deg) / position (m) at full intensity, frequency (Hz), and the weights of
     *  speed (at fovSpeed), rope tension (fraction of the max) and the boat hitting chop (vertical accel / 10 m/s^2) */
    shakeEnabled: true,
    shakeRotDeg: 0.3,
    shakePosM: 0.035,
    shakeFreq: 11,
    /** speed shake grows with speed^shakeSpeedPow (so it is nearly absent when slow and clear at 100+ km/h) */
    shakeSpeed: 0.9,
    shakeSpeedPow: 2,
    shakeTension: 0.25,
    shakeChop: 0.6,
  },
  /** static-obstacle collision (src/sim/collide.ts) */
  collision: {
    /** boat: bounce (0 = dead stop) and tangential friction on a hit */
    restitution: 0.2,
    friction: 0.3,
    /** share (0..1) of the contact-point torque a boat hit applies (0 = a pure linear bump, 1 = full rigid-body response) */
    spin: 0.15,
    /** boat hull sample sphere radius (m) */
    boatRadius: 0.25,
    /** a hull point on ground above this height (m, a little under the waterline) is on land: the bank is a wall */
    landLevel: -0.3,
    /** rider body sphere (m) */
    riderRadius: 0.5,
    /** wingtip spheres (m), the half span at full fold (m); the tips pull in as the wings fold / dive */
    wingtipRadius: 0.3,
    wingHalfSpan: 1.3,
  },
  /** gate run (src/sim/gates.ts) */
  gates: {
    /** seconds added to the run time for every gate that was skipped (a later gate was passed first) */
    missPenalty: 5,
    /** a fly gate also counts when the glider passes within this margin (m) outside its rectangle */
    flyMargin: 1.5,
  },
  /** shooting (src/sim/shooting.ts) */
  shooting: {
    /** seconds between shots while the fire key is held */
    fireInterval: 0.18,
    /** muzzle speed in air / under water (m/s), plus the shooter's own speed along the shot */
    muzzleSpeed: 160,
    muzzleSpeedWater: 80,
    /** a bolt entering the water keeps this share of its speed */
    waterEntryKeep: 0.5,
    /** bolt life (s); it burns this many times faster under water */
    boltLife: 1.7,
    boltLifeWaterRate: 1.5,
    /**
     * aim assist: half angle (deg) of the lock cone; lock range (m) in air / shooter under water / from the air at an under-water target.
     * Tuned with shootingRun.test.ts: at 25 deg and 90 m a run with the fire key held and no aiming cleared all 12 targets.
     */
    lockConeDeg: 12,
    lockRange: 200,
    lockRangeWater: 90,
    lockRangeIntoWater: 45,
    /** how much distance counts against the angle when choosing the lock (0 = angle only) */
    lockDistWeight: 1.5,
    /** the lock is re-evaluated every this many sim steps */
    lockEvery: 6,
    /** hit tolerance added to a target's radius (m) */
    hitMargin: 0.4,
    /** points per target */
    scoreAir: 100,
    scoreWater: 150,
  },
  debug: {
    showLeva: false,
    /** draw the map colliders as wireframes */
    showColliders: false,
    paused: false,
    /** G/H fold + pose preview toggles and K test kite (off in normal play) */
    devKeys: false,
  },
}

export type Config = typeof config
