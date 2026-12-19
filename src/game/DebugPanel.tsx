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
  useControls('Glider preview', () => {
    const f = config.glider.fold
    const del = { min: 0, max: 0.8, step: 0.01 }
    return Object.assign(
      {},
      bind(config.glider.preview, {
        foldOverride: { min: -1, max: 1, step: 0.01 },
        poseOverride: { min: -1, max: 1, step: 0.01 },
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
  useControls('Wing keyframe: PACKED', () => bind(config.glider.keyPacked, keySpec))
  useControls('Wing keyframe: DISPLAY', () => bind(config.glider.keyDisplay, keySpec))
  useControls('Wing keyframe: OPEN', () => bind(config.glider.keyOpen, keySpec))
  useControls('Empennage', () =>
    bind(config.glider.tail, {
      sweepClosedDeg: deg,
      sweepOpenDeg: deg,
      fanDeg: { min: 0, max: 40, step: 0.5 },
      anhedralDeg: { min: -20, max: 30, step: 0.5 },
      finCantDeg: { min: -10, max: 50, step: 0.5 },
    }),
  )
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
  useControls('Chase camera', () =>
    bind(config.followCam, {
      distance: { min: 3, max: 30, step: 0.1 },
      height: { min: 0.5, max: 15, step: 0.1 },
      lookAhead: { min: 0, max: 20, step: 0.1 },
      lookHeight: { min: -1, max: 5, step: 0.1 },
      yawFollow: { min: 0.5, max: 15, step: 0.1 },
      heightFollow: { min: 0.5, max: 15, step: 0.1 },
      fovMin: { min: 30, max: 100, step: 1 },
      fovMax: { min: 30, max: 120, step: 1 },
      fovSpeed: { min: 5, max: 50, step: 0.5 },
      minClearance: { min: 0.2, max: 4, step: 0.1 },
      orbitReturn: { min: 0.5, max: 10, step: 0.1 },
    }),
  )
  useControls('Rope', () =>
    bind(config.rope, {
      substeps: { min: 2, max: 20, step: 1 },
      iterations: { min: 1, max: 4, step: 1 },
      density: { min: 0.02, max: 0.3, step: 0.005 },
      EA: { min: 20000, max: 600000, step: 1000 },
      dampTime: { min: 0, max: 0.1, step: 0.001 },
      airDamp: { min: 0, max: 2, step: 0.01 },
      buoyancy: { min: 0.5, max: 3, step: 0.05 },
      waterLin: { min: 0, max: 20, step: 0.1 },
      waterQuad: { min: 0, max: 5, step: 0.05 },
      maxTension: { min: 1000, max: 20000, step: 100 },
      maxPayRate: { min: 1, max: 20, step: 0.5 },
      maxReelRate: { min: 1, max: 20, step: 0.5 },
      winchPower: { min: 500, max: 20000, step: 100 },
      kiteLength: { min: 3, max: 140, step: 1 },
    }),
  )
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
      follow: { min: 0.5, max: 10, step: 0.1 },
      yawFollow: { min: 0.5, max: 10, step: 0.1 },
    }),
  )
  useControls('Ocean', () =>
    bind(config.ocean, {
      deepColor: {},
      shallowColor: {},
      foamAmount: { min: 0, max: 1, step: 0.01 },
      sunSpecular: { min: 0, max: 3, step: 0.01 },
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
  useControls('Debug', () => bind(config.debug, { paused: {} }))

  return <Leva hidden={!visible} collapsed={false} />
}
