import { Canvas } from '@react-three/fiber'
import { config } from './game/config'
import { DebugPanel } from './game/DebugPanel'
import { input } from './game/input'
import { SimRunner } from './game/SimRunner'
import { CameraRig } from './render/CameraRig'
import { Environment } from './render/Environment'
import { Ocean } from './render/Ocean'
import { TestBoxes } from './render/TestBoxes'
import { Hud } from './ui/Hud'
import { HudUpdater } from './ui/HudUpdater'

export default function App() {
  return (
    <>
      <Canvas
        dpr={[1, 2]}
        camera={{ position: config.camera.debugStart, fov: 60, near: 0.2, far: 6000 }}
        gl={{ antialias: true }}
        onCreated={({ gl }) => {
          gl.domElement.tabIndex = 0
          input.attach(gl.domElement)
        }}
        style={{ position: 'fixed', inset: 0, background: '#000' }}
      >
        <SimRunner />
        <Environment />
        <Ocean />
        <TestBoxes />
        <CameraRig mode="debug" />
        <HudUpdater />
      </Canvas>
      <Hud />
      <DebugPanel />
    </>
  )
}
