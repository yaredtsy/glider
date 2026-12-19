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
  followCam: {
    distance: 9,
    height: 3.5,
    lookAhead: 6,
    lookHeight: 1.2,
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
