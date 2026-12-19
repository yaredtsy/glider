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
    }),
  )
  useControls('Debug', () => bind(config.debug, { paused: {} }))

  return <Leva hidden={!visible} collapsed={false} />
}
