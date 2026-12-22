import { useEffect, useState } from 'react'
import { Leva, useControls } from 'leva'
import { config } from './config'

/** Build a leva schema whose onChange writes back into a config group. */
function bind<T extends Record<string, unknown>>(group: T, spec: { [K in keyof T]?: Record<string, unknown> }) {
  const schema: Record<string, unknown> = {}
  for (const key of Object.keys(spec) as (keyof T & string)[]) {
    schema[key] = {
      value: group[key],
      ...spec[key],
      onChange: (v: T[typeof key]) => {
        group[key] = v
      },
    }
  }
  return schema as never
}

export function DebugPanel() {
  const [visible, setVisible] = useState(config.debug.showLeva)

  useEffect(() => {
    const id = setInterval(() => setVisible(config.debug.showLeva), 100)
    return () => clearInterval(id)
  }, [])

  useControls('Quality', () => ({
    setting: { value: config.quality.setting, options: ['auto', 'low', 'medium', 'high'], onChange: (v: 'auto' | 'low' | 'medium' | 'high') => (config.quality.setting = v) },
  }))
  useControls('Waves', () => bind(config.waves, { seaState: { min: 0, max: 1.5, step: 0.01 }, iterations: { min: 2, max: 8, step: 1 } }))
  useControls('Sim', () => bind(config.sim, { gravity: { min: 1, max: 20, step: 0.01 }, timeScale: { min: 0, max: 2, step: 0.01 } }))
  useControls('Buoyancy', () =>
    bind(config.buoyancy, {
      draft: { min: 0.05, max: 0.6, step: 0.01 },
      maxDepth: { min: 0.1, max: 2, step: 0.05 },
      dampingRatio: { min: 0, max: 2, step: 0.01 },
      horizontalDampingFactor: { min: 0, max: 1, step: 0.01 },
    }),
  )
  useControls('Tow boat', () =>
    bind(config.towboat, {
      mass: { min: 100, max: 1000, step: 1 },
      inertiaScale: { min: 0.5, max: 5, step: 0.05 },
      maxThrust: { min: 500, max: 12000, step: 50 },
      speedHoldTarget: { min: 5, max: 40, step: 0.5 },
      speedHoldGain: { min: 0, max: 20000, step: 10 },
      thrustLineY: { min: -0.5, max: 0.5, step: 0.01 },
      speedHoldMax: { min: 0, max: 20000, step: 50 },
      reverseFactor: { min: 0, max: 1, step: 0.01 },
      nozzleMaxAngleDeg: { min: 0, max: 45, step: 0.5 },
      nozzleY: { min: -0.6, max: 0.2, step: 0.01 },
      nozzleZ: { min: 1, max: 2.2, step: 0.01 },
      throttleRise: { min: 0.2, max: 8, step: 0.05 },
      throttleFall: { min: 0.2, max: 8, step: 0.05 },
      steerRate: { min: 0.5, max: 12, step: 0.05 },
      dragForward: { min: 0, max: 120, step: 0.5 },
      dragForwardLinear: { min: 0, max: 600, step: 1 },
      dragLateral: { min: 0, max: 2000, step: 5 },
      dragLateralLinear: { min: 0, max: 2000, step: 5 },
      dragVertical: { min: 0, max: 2000, step: 5 },
      keelOffset: { min: -1, max: 1.5, step: 0.01 },
      planeStart: { min: 2, max: 20, step: 0.1 },
      planeFull: { min: 3, max: 30, step: 0.1 },
      planeDragFactor: { min: 0.05, max: 1.5, step: 0.01 },
      planePitchTorque: { min: 0, max: 3000, step: 10 },
      planeLiftFrac: { min: 0, max: 1, step: 0.01 },
      rollDamp: { min: 0, max: 6000, step: 10 },
      pitchDamp: { min: 0, max: 6000, step: 10 },
      yawDamp: { min: 0, max: 6000, step: 10 },
      airAngDamp: { min: 0, max: 4000, step: 10 },
      airAlign: { min: 0, max: 10000, step: 50 },
      airLevel: { min: 0, max: 5000, step: 10 },
      rudder: { min: 0, max: 400, step: 1 },
      lean: { min: 0, max: 200, step: 0.5 },
    }),
  )
  useControls('Tow boat: ballast', () =>
    bind(config.towboat.ballast, {
      mass: { min: 0, max: 2000, step: 10 },
      floodRate: { min: 0.02, max: 1, step: 0.01 },
      blowRate: { min: 0.02, max: 2, step: 0.01 },
      surfaceBlowRate: { min: 0, max: 1, step: 0.01 },
      intentFill: { min: 0, max: 0.2, step: 0.005 },
      blowDepth: { min: 0.5, max: 8, step: 0.1 },
    }),
  )
  useControls('Tow boat: dive', () =>
    bind(config.towboat.dive, {
      maxDepth: { min: 2, max: 30, step: 0.5 },
      limitTau: { min: 0.5, max: 5, step: 0.1 },
      lookAhead: { min: 0, max: 6, step: 0.1 },
      deepStart: { min: 0, max: 0.6, step: 0.01 },
      deepRamp: { min: 0.05, max: 1.5, step: 0.01 },
      deepMinFill: { min: 0.02, max: 1, step: 0.01 },
      surfaceDepth: { min: 0, max: 0.6, step: 0.01 },
      dragForwardSub: { min: 10, max: 500, step: 1 },
      dragVerticalSub: { min: 50, max: 3000, step: 10 },
      centreOfBuoyancyY: { min: -0.3, max: 0.6, step: 0.01 },
      pitchRateDeg: { min: 5, max: 120, step: 1 },
      pitchMaxDeg: { min: 10, max: 80, step: 1 },
      alignOffset: { min: 0, max: 1.2, step: 0.01 },
      dragLateralSub: { min: 50, max: 3000, step: 10 },
      pitchKp: { min: 0, max: 6, step: 0.05 },
      pitchKd: { min: 0, max: 6, step: 0.05 },
      refSpeed: { min: 1, max: 20, step: 0.5 },
      schedPow: { min: 0, max: 2, step: 0.1 },
      dwellMax: { min: 0, max: 5, step: 0.1 },
      exitDampFactor: { min: 0, max: 1, step: 0.01 },
    }),
  )
  useControls('Tow boat: dive planes', () =>
    bind(config.towboat.planes, {
      bowZ: { min: -1.6, max: 0, step: 0.01 },
      sternZ: { min: 0, max: 1.8, step: 0.01 },
      y: { min: -0.6, max: 0.4, step: 0.01 },
      area: { min: 0, max: 1, step: 0.005 },
      clAlpha: { min: 0.5, max: 6.3, step: 0.05 },
      clMax: { min: 0.2, max: 1.6, step: 0.05 },
      maxDeg: { min: 5, max: 45, step: 0.5 },
      rate: { min: 0.2, max: 6, step: 0.05 },
      wetRamp: { min: 0.02, max: 1, step: 0.01 },
    }),
  )
  useControls('Glider preview', () => {
    const f = config.glider.fold
    const del = { min: 0, max: 0.8, step: 0.01 }
    return Object.assign(
      {},
      bind(config.glider.preview, {
        foldOverride: { min: -1, max: 1, step: 0.01 },
        poseOverride: { min: -1, max: 1, step: 0.01 },
        diveOverride: { min: -1, max: 1, step: 0.01 },
        useLeanOverride: {},
        leanOverride: { min: -1, max: 1, step: 0.01 },
        usePitchOverride: {},
        pitchOverride: { min: -1, max: 1, step: 0.01 },
        useRollOverride: {},
        rollOverride: { min: -1, max: 1, step: 0.01 },
      }),
      bind(config.glider, { foldTime: { min: 0.1, max: 4, step: 0.05 } }),
      bind(f, {
        displayFold: { min: 0.1, max: 0.9, step: 0.01 },
        displaySpread: { min: 0, max: 1, step: 0.01 },
        shoulderDelay: del,
        elbowDelay: del,
        wristDelay: del,
        ripple: { min: 0, max: 0.8, step: 0.01 },
        overshoot: { min: 0, max: 0.3, step: 0.005 },
        tailLag: { min: 0, max: 0.6, step: 0.01 },
      }),
    ) as never
  })
  const deg = { min: -180, max: 180, step: 0.5 }
  const keySpec = {
    shoulderX: deg, shoulderY: deg, shoulderZ: deg,
    elbowX: deg, elbowY: deg, elbowZ: deg,
    wristX: deg, wristY: deg, wristZ: deg,
  }
  useControls('Wing keyframe: PACKED (render)', () => bind(config.glider.render.keyPacked, keySpec))
  useControls('Wing keyframe: OPEN (render)', () => bind(config.glider.render.keyOpen, keySpec))
  useControls('Wing keyframe: DIVE (render)', () => bind(config.glider.keyDive, keySpec))
  useControls('Rider', () =>
    bind(config.rider, {
      proneHipHeight: { min: 0.8, max: 3, step: 0.05 },
      maxLegSwingDeg: { min: 0, max: 60, step: 0.5 },
      torsoTwistDeg: { min: 0, max: 30, step: 0.5 },
      poseTime: { min: 0.1, max: 4, step: 0.05 },
      leanRate: { min: 1, max: 30, step: 0.5 },
      leanAccelDegPerMs2: { min: 0, max: 3, step: 0.05 },
      leanTurnDegPerMs2: { min: 0, max: 3, step: 0.05 },
      leanMaxDeg: { min: 0, max: 25, step: 0.5 },
      reactRate: { min: 0.5, max: 20, step: 0.1 },
      kneeDegPerMs2: { min: 0, max: 5, step: 0.1 },
      kneeMaxDeg: { min: 0, max: 45, step: 0.5 },
      maxFlapDeg: { min: 0, max: 45, step: 0.5 },
      cmdRate: { min: 1, max: 30, step: 0.5 },
    }),
  )
  const cineSpec = {
    distance: { min: 3, max: 30, step: 0.1 },
    height: { min: 0, max: 15, step: 0.1 },
    lookAhead: { min: 0, max: 25, step: 0.1 },
    lookRise: { min: -1, max: 5, step: 0.1 },
    headingStiff: { min: 0.3, max: 20, step: 0.1 },
    heightStiff: { min: 0.3, max: 20, step: 0.1 },
    posStiff: { min: 0.5, max: 30, step: 0.1 },
    lookStiff: { min: 0.5, max: 30, step: 0.1 },
    lookAheadTime: { min: 0, max: 1, step: 0.01 },
    lookAheadMax: { min: 0, max: 20, step: 0.1 },
    bankFollow: { min: 0, max: 1, step: 0.01 },
    rollStiff: { min: 0.5, max: 20, step: 0.1 },
    turnSwing: { min: 0, max: 25, step: 0.1 },
    swingMax: { min: 0, max: 10, step: 0.1 },
    fovMin: { min: 30, max: 100, step: 1 },
    fovMax: { min: 30, max: 120, step: 1 },
    fovSpeed: { min: 5, max: 50, step: 0.5 },
    fovKickLaunch: { min: 0, max: 30, step: 0.5 },
    fovKickAccel: { min: 0, max: 3, step: 0.05 },
    accelThreshold: { min: 0, max: 20, step: 0.1 },
    fovKickMax: { min: 0, max: 30, step: 0.5 },
    kickDecay: { min: 0.2, max: 10, step: 0.1 },
    minClearance: { min: 0.2, max: 5, step: 0.1 },
    orbitReturn: { min: 0.5, max: 10, step: 0.1 },
  }
  useControls('Chase camera', () => bind(config.followCam, cineSpec))
  useControls('Glider camera', () =>
    Object.assign(
      bind(config.flightCam, cineSpec),
      bind(config.flightCam, {
        boatBlend: { min: 0, max: 1, step: 0.01 },
        boatAngle: { min: 0, max: 1.5, step: 0.01 },
        boatRamp: { min: 0.05, max: 2, step: 0.01 },
        frameFill: { min: 0.3, max: 1.2, step: 0.01 },
        framePull0: { min: 0, max: 30, step: 0.1 },
        framePullPerL: { min: 0, max: 1, step: 0.01 },
        frameRaise: { min: 0, max: 1.5, step: 0.01 },
        frameStiff: { min: 0.2, max: 10, step: 0.1 },
      }),
    ) as never,
  )
  useControls('Camera (common)', () =>
    bind(config.camera, {
      blendTime: { min: 0, max: 3, step: 0.05 },
      waterSoftness: { min: 0.05, max: 4, step: 0.05 },
      shakeEnabled: {},
      shakeRotDeg: { min: 0, max: 1, step: 0.01 },
      shakePosM: { min: 0, max: 0.2, step: 0.001 },
      shakeFreq: { min: 1, max: 30, step: 0.5 },
      shakeSpeed: { min: 0, max: 2, step: 0.01 },
      shakeSpeedPow: { min: 0.5, max: 4, step: 0.1 },
      shakeTension: { min: 0, max: 2, step: 0.01 },
      shakeChop: { min: 0, max: 2, step: 0.01 },
    }),
  )
  useControls('Rope', () =>
    bind(config.rope, {
      substeps: { min: 2, max: 20, step: 1 },
      iterations: { min: 1, max: 4, step: 1 },
      density: { min: 0.02, max: 0.3, step: 0.005 },
      EA: { min: 20000, max: 600000, step: 1000 },
      dampTime: { min: 0, max: 0.1, step: 0.001 },
      dampRatio: { min: 0, max: 3, step: 0.05 },
      dampMass: { min: 20, max: 300, step: 5 },
      dampMax: { min: 0.05, max: 1, step: 0.01 },
      airDamp: { min: 0, max: 2, step: 0.01 },
      buoyancy: { min: 0.5, max: 3, step: 0.05 },
      waterLin: { min: 0, max: 20, step: 0.1 },
      waterQuad: { min: 0, max: 5, step: 0.05 },
      maxTension: { min: 1000, max: 20000, step: 100 },
      maxPayRate: { min: 1, max: 20, step: 0.5 },
      maxReelRate: { min: 1, max: 20, step: 0.5 },
      winchPower: { min: 500, max: 20000, step: 100 },
      kiteLength: { min: 3, max: 140, step: 1 },
      paySlackLimit: { min: 0.2, max: 6, step: 0.1 },
      gliderPayRate: { min: 1, max: 20, step: 0.5 },
      payTensionMin: { min: 0, max: 600, step: 5 },
      payTensionFull: { min: 50, max: 1000, step: 5 },
      takeUpStart: { min: 0, max: 6, step: 0.1 },
      takeUpRate: { min: 0, max: 20, step: 0.5 },
      takeUpMaxSink: { min: 0, max: 20, step: 0.5 },
      takeUpHold: { min: 0, max: 5, step: 0.1 },
    }),
  )
  useControls('Glider flight', () =>
    bind(config.glider.flight, {
      mass: { min: 40, max: 200, step: 1 },
      airDensity: { min: 0.5, max: 2, step: 0.01 },
      wingArea: { min: 1, max: 8, step: 0.05 },
      liftBoost: { min: 0.3, max: 3, step: 0.05 },
      liftRefSpeed: { min: 8, max: 60, step: 0.5 },
      liftOverRate: { min: 0, max: 1, step: 0.01 },
      diveMaxSink: { min: 2, max: 20, step: 0.5 },
      CLalpha: { min: 1, max: 6, step: 0.05 },
      alpha0Deg: { min: -4, max: 8, step: 0.1 },
      stallDeg: { min: 8, max: 30, step: 0.5 },
      stallWidthDeg: { min: 1, max: 30, step: 0.5 },
      CLpost: { min: 0, max: 2, step: 0.01 },
      CDpost: { min: 0, max: 2.5, step: 0.01 },
      CD0: { min: 0.005, max: 0.2, step: 0.001 },
      k: { min: 0.02, max: 0.4, step: 0.001 },
      bodyCdA: { min: 0, max: 0.6, step: 0.005 },
      maxG: { min: 1, max: 8, step: 0.05 },
      CYbeta: { min: 0, max: 3, step: 0.01 },
      trimDeg: { min: -5, max: 20, step: 0.1 },
      pathDamp: { min: 0, max: 2, step: 0.01 },
      holdMaxClimb: { min: 0.5, max: 8, step: 0.1 },
      holdWindowDeg: { min: 10, max: 55, step: 0.5 },
      holdMinAlt: { min: 0, max: 8, step: 0.1 },
      pitchStiff: { min: 0, max: 12, step: 0.05 },
      maxAlphaDeg: { min: 8, max: 30, step: 0.1 },
      minAlphaDeg: { min: -10, max: 8, step: 0.1 },
      pitchLevel: { min: 0, max: 300, step: 1 },
      rollControl: { min: 0, max: 3, step: 0.01 },
      rollLevel: { min: 0, max: 3, step: 0.01 },
      dihedral: { min: 0, max: 3, step: 0.01 },
      yawStiff: { min: 0, max: 5, step: 0.01 },
      yawCoord: { min: 0, max: 2, step: 0.01 },
      pitchDamp: { min: 0, max: 40, step: 0.1 },
      yawDamp: { min: 0, max: 40, step: 0.1 },
      rollDamp: { min: 0, max: 40, step: 0.1 },
      launchAssist: { min: 0, max: 1.5, step: 0.01 },
      minAuthority: { min: 0, max: 1, step: 0.01 },
      draft: { min: 0.03, max: 0.5, step: 0.01 },
      contactDamping: { min: 0.3, max: 4, step: 0.05 },
      waterLin: { min: 0, max: 200, step: 1 },
      waterQuad: { min: 0, max: 10, step: 0.1 },
      planeStart: { min: 1, max: 20, step: 0.1 },
      planeFull: { min: 2, max: 30, step: 0.1 },
      planeDragCut: { min: 0, max: 1, step: 0.01 },
      planeLift: { min: 0, max: 1.5, step: 0.01 },
      crashVy: { min: 1, max: 20, step: 0.1 },
      crashNoseDeg: { min: 5, max: 90, step: 0.5 },
      crashSubmerge: { min: 0.1, max: 2, step: 0.05 },
      crashBankDeg: { min: 5, max: 90, step: 0.5 },
      crashWingSpeed: { min: 0, max: 20, step: 0.1 },
      skimTrimK: { min: 0, max: 5000, step: 50 },
      skimTrimDeg: { min: 0, max: 20, step: 0.5 },
      slowLevelK: { min: 0, max: 2000, step: 10 },
      stallWarnFrac: { min: 0.5, max: 1, step: 0.01 },
    }),
  )
  useControls('Game flow', () =>
    bind(config.game, {
      launchSpeed: { min: 3, max: 25, step: 0.1 },
      jumpUp: { min: 0, max: 10, step: 0.1 },
      jumpBack: { min: -3, max: 5, step: 0.1 },
      launchSlack: { min: 0, max: 5, step: 0.1 },
      launchRope: { min: 3, max: 30, step: 0.5 },
      launchBlend: { min: 0.01, max: 1, step: 0.01 },
      dockMaxLength: { min: 3, max: 10, step: 0.1 },
      dockDistance: { min: 0.5, max: 6, step: 0.1 },
      dockRelSpeed: { min: 1, max: 15, step: 0.1 },
      dockTime: { min: 0.3, max: 3, step: 0.05 },
      respawnDelay: { min: 0.5, max: 6, step: 0.1 },
    }),
  )
  useControls('Controls', () => bind(config.controls, { axisRate: { min: 0.5, max: 20, step: 0.1 }, throttleRiseTime: { min: 0.2, max: 4, step: 0.05 }, throttleFallTime: { min: 0.2, max: 4, step: 0.05 } }))
  useControls('Test kite', () =>
    bind(config.kite, {
      mass: { min: 20, max: 300, step: 1 },
      area: { min: 0.5, max: 8, step: 0.05 },
      CL: { min: 0, max: 1.6, step: 0.01 },
      liftSlope: { min: 0, max: 6, step: 0.05 },
      CD: { min: 0.02, max: 0.6, step: 0.005 },
      waterLin: { min: 0, max: 200, step: 1 },
      waterQuad: { min: 0, max: 20, step: 0.1 },
    }),
  )
  useControls('Tow camera', () =>
    bind(config.towCam, {
      back0: { min: 3, max: 40, step: 0.5 },
      backPerL: { min: 0, max: 1, step: 0.01 },
      height0: { min: 1, max: 20, step: 0.1 },
      heightPerL: { min: 0, max: 0.5, step: 0.005 },
      heightPerAlt: { min: 0, max: 1.5, step: 0.01 },
      farWeight: { min: 0, max: 1, step: 0.01 },
      follow: { min: 0.5, max: 20, step: 0.1 },
      yawFollow: { min: 0.5, max: 20, step: 0.1 },
    }),
  )
  useControls('Ocean', () =>
    bind(config.ocean, {
      deepColor: {},
      shallowColor: {},
      foamAmount: { min: 0, max: 1, step: 0.01 },
      sunSpecular: { min: 0, max: 3, step: 0.01 },
      detail: { min: 0, max: 3, step: 0.01 },
      detailScale: { min: 0.3, max: 3, step: 0.01 },
      flecks: { min: 0, max: 2, step: 0.01 },
      sparkle: { min: 0, max: 3, step: 0.01 },
    }),
  )
  useControls('Water FX', () =>
    bind(config.waterFx, {
      amount: { min: 0, max: 2, step: 0.01 },
      roosterRate: { min: 0, max: 1200, step: 5 },
      roosterPower: { min: 0.3, max: 2.5, step: 0.01 },
      roosterSpread: { min: 0, max: 1, step: 0.01 },
      sheetRate: { min: 0, max: 1000, step: 5 },
      sheetOut: { min: 0, max: 15, step: 0.1 },
      slamBurst: { min: 0, max: 150, step: 1 },
      turnRate: { min: 0, max: 1000, step: 5 },
      gliderRate: { min: 0, max: 3, step: 0.01 },
      wakeLife: { min: 1, max: 8, step: 0.1 },
      wakeWidth: { min: 0.3, max: 3, step: 0.01 },
      wakeBrightness: { min: 0, max: 2, step: 0.01 },
    }),
  )
  useControls('Speed FX', () =>
    bind(config.speedFx, {
      linesStartKmh: { min: 0, max: 140, step: 1 },
      linesFullKmh: { min: 40, max: 200, step: 1 },
      linesAmount: { min: 0, max: 2, step: 0.01 },
      drifters: {},
    }),
  )
  useControls('Environment', () =>
    bind(config.environment, {
      sunElevationDeg: { min: 3, max: 90, step: 0.5 },
      sunAzimuthDeg: { min: 0, max: 360, step: 1 },
      fogColor: {},
      fogDensity: { min: 0, max: 0.01, step: 0.0001 },
      envIntensity: { min: 0, max: 2, step: 0.01 },
    }),
  )
  useControls('Sky', () =>
    bind(config.sky, {
      zenithColor: {},
      sunColor: {},
      sunSize: { min: 0.005, max: 0.12, step: 0.001 },
      sunGlow: { min: 0, max: 3, step: 0.01 },
      cloudCoverage: { min: 0, max: 1, step: 0.01 },
      cloudScale: { min: 0.5, max: 12, step: 0.1 },
      cloudSoftness: { min: 0.05, max: 1, step: 0.01 },
      cloudOpacity: { min: 0, max: 1, step: 0.01 },
      cloudColor: {},
      cloudShadeColor: {},
      cloudSpeed: { min: 0, max: 20, step: 0.1 },
      cloudWindDeg: { min: 0, max: 360, step: 1 },
      hazeAmount: { min: 0, max: 1, step: 0.01 },
      hazeHeight: { min: 0.02, max: 0.6, step: 0.01 },
    }),
  )
  useControls('Collision', () =>
    bind(config.collision, {
      restitution: { min: 0, max: 1, step: 0.01 },
      friction: { min: 0, max: 1, step: 0.01 },
      spin: { min: 0, max: 1, step: 0.01 },
      boatRadius: { min: 0.05, max: 1, step: 0.01 },
      landLevel: { min: -1.5, max: 0.5, step: 0.01 },
      riderRadius: { min: 0.1, max: 1.5, step: 0.01 },
      wingtipRadius: { min: 0.05, max: 1, step: 0.01 },
      wingHalfSpan: { min: 0.3, max: 3, step: 0.05 },
    }),
  )
  useControls('Gates', () =>
    bind(config.gates, {
      missPenalty: { min: 0, max: 30, step: 0.5 },
      flyMargin: { min: 0, max: 6, step: 0.1 },
    }),
  )
  useControls('Debug', () => bind(config.debug, { paused: {}, devKeys: {}, showColliders: {} }))

  return <Leva hidden={!visible} collapsed={false} />
}
