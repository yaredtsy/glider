import { useEffect } from 'react'
import { OrbitControls } from '@react-three/drei'
import { input } from '../game/input'

export type CameraMode = 'debug'

/** Camera modes live here; Phase 1 only has the debug orbit camera. */
export function CameraRig({ mode = 'debug' }: { mode?: CameraMode }) {
  useEffect(() => {
    // Orbit controls need the mouse; only chase/glide modes use pointer lock.
    input.pointerLockEnabled = mode !== 'debug'
  }, [mode])

  switch (mode) {
    case 'debug':
      return <OrbitControls makeDefault target={[0, 0.5, 0]} maxPolarAngle={Math.PI / 2 - 0.02} minDistance={2} maxDistance={400} />
  }
}
