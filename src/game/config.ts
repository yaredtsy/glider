/** Single mutable tunables object. Leva (DebugPanel) writes into it. */
export const config = {
  waves: {
    /** Global amplitude multiplier, 0..1.5 */
    seaState: 1.0,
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
    maxThrust: 4500,
    reverseFactor: 0.3,
    nozzleMaxAngleDeg: 25,
    /** nozzle position (local): stern, below the waterline */
    nozzleY: -0.22,
    nozzleZ: 1.6,
    /** input smoothing (units of full range per second) */
    throttleRise: 0.9,
    throttleFall: 3.0,
    steerRate: 3.5,
    /** quadratic drag coefficients (N s^2/m^2), linear (N s/m) */
    dragForward: 42,
    dragForwardLinear: 40,
    dragLateral: 520,
    dragLateralLinear: 400,
    dragVertical: 300,
    /** local z of the lateral (keel) center of pressure; + is aft (weathervane) */
    keelOffset: 0.35,
    /** planing: starts at planeStart, fully on plane at planeFull (m/s) */
    planeStart: 8,
    planeFull: 14,
    /** forward drag multiplier when fully on plane */
    planeDragFactor: 0.18,
    /** bow-up pitch torque when on plane (N m) */
    planePitchTorque: 350,
    /** fraction of weight carried by dynamic lift when on plane */
    planeLiftFrac: 0.2,
    /** angular water damping (N m s/rad), body frame */
    rollDamp: 1100,
    pitchDamp: 2200,
    yawDamp: 1500,
    /** angular damping while airborne */
    airAngDamp: 1000,
    /** air-time torque aligning the hull with its flight path (N m/rad) */
    airAlign: 3000,
    /** air-time torque leveling the hull (N m/rad) */
    airLevel: 800,
    /** yaw torque per (steer * forward speed) from rudder/keel */
    rudder: 60,
    /** roll torque per (yawRate * speed); banks into the turn */
    lean: 20,
  },
  rider: {
    /** prone preview: hip height above the plate (m) so the wings clear the boat */
    proneHipHeight: 1.5,
    /** leg swing at lean = +-1 (deg) */
    maxLegSwingDeg: 30,
    /** opposite torso counter-twist at lean = +-1 (deg) */
    torsoTwistDeg: 8,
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
    maxFlapDeg: 25,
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
      /** shoulder joint position (right side) in the glider frame, on the spine at the shoulder blades */
      root: [0.14, 0.2, -0.45] as [number, number, number],
      humerus: 0.45,
      forearm: 0.5,
      hand: 0.4,
      /**
       * Feather sets. Feather i of n sits at bone fraction t0..t1, length len0..len1, with fan angle
       * (deg about the bone normal, 0 = perpendicular to the bone, 90 = along the bone toward the tip)
       * closed0..closed1 and open0..open1. Open angle 27 = pointing straight aft for a 27 deg sweep.
       */
      sets: [
        { name: 'coverts', bone: 0, n: 4, t0: 0.12, t1: 0.85, len0: 0.3, len1: 0.3, width: 0.1, layer: 0.034, closed0: 76, closed1: 70, open0: 27, open1: 27 },
        { name: 'secondaries', bone: 1, n: 6, t0: 0.04, t1: 0.94, len0: 0.7, len1: 0.5, width: 0.14, layer: 0.0, closed0: 80, closed1: 88, open0: -12, open1: 24 },
        { name: 'primaries', bone: 2, n: 6, t0: 0.06, t1: 0.7, len0: 0.52, len1: 0.3, width: 0.14, layer: -0.026, closed0: 80, closed1: 88, open0: 12, open1: 17 },
      ],
      /** wing-root fillet plate (glider frame x, forward) under the feathers, fills the gap to the spine */
      fillet: [[0.1, 0.5], [0.34, 0.4], [0.46, 0.2], [0.4, -0.12], [0.26, -0.26], [0.1, -0.3]] as [number, number][],
    },
    /** empennage on each ankle */
    tail: {
      /** stabilizer plates: [length, width] */
      plates: [[0.44, 0.1], [0.37, 0.09], [0.3, 0.08]] as [number, number][],
      /** sweep (deg, + = along the calf toward the knee) closed / open, and the fan offset per plate when open */
      sweepClosedDeg: 90,
      sweepOpenDeg: -38,
      fanDeg: 13,
      anhedralDeg: 8,
      finLength: 0.2,
      finWidth: 0.08,
      finCantDeg: 22,
      flapLength: 0.3,
      flapWidth: 0.07,
    },
    preview: {
      /** -1 = off, else 0..1 */
      foldOverride: -1,
      /** -1 = off, else 0..1 */
      poseOverride: -1,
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
    /** axial stiffness EA (N): 4 kN -> 2.5 % stretch */
    EA: 160000,
    /** rope diameter (m) for air drag */
    diameter: 0.009,
    airCd: 1.2,
    airDensity: 1.2,
    /** extra linear air/structural damping (1/s) */
    airDamp: 0.15,
    /** axial damping time tau = c / k (s): Kelvin-Voigt damping of every segment (kills axial ringing) */
    dampTime: 0.03,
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
    maxPayRate: 8,
    maxReelRate: 8,
    /** winch power (W): reel rate = min(maxReelRate, power / tension) */
    winchPower: 4000,
    /** winch speed change limit (m/s^2) */
    winchAccel: 20,
    /** extra rope length beyond the winch -> mount distance while docked (m) */
    dockedSlack: 0.3,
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
  towCam: {
    /** camera distance behind the focus = back0 + backPerL * L (m) */
    back0: 8,
    backPerL: 0.35,
    height0: 3.5,
    heightPerL: 0.1,
    heightPerAlt: 0.5,
    /** focus weight toward the far end of the rope */
    farWeight: 0.6,
    follow: 2.5,
    yawFollow: 2.5,
    minClearance: 1.5,
  },
  followCam: {
    distance: 10.5,
    height: 3.9,
    lookAhead: 4.5,
    lookHeight: 1.6,
    /** yaw follow stiffness (1/s) */
    yawFollow: 3.5,
    /** vertical anchor smoothing (1/s) */
    heightFollow: 4,
    fovMin: 60,
    fovMax: 72,
    /** speed (m/s) at which fovMax is reached */
    fovSpeed: 24,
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
  },
  environment: {
    sunElevationDeg: 38,
    sunAzimuthDeg: 140,
    fogColor: '#bcd9ea',
    fogDensity: 0.0035,
    /** sky-derived reflection map strength for metals */
    envIntensity: 0.75,
  },
  camera: {
    debugStart: [25, 12, 25] as [number, number, number],
  },
  debug: {
    showLeva: false,
    paused: false,
  },
}

export type Config = typeof config
