import { Canvas } from '@react-three/fiber'
import { config } from './game/config'
import { DebugPanel } from './game/DebugPanel'
import { input } from './game/input'
import { useGame } from './game/store'
import { SimRunner } from './game/SimRunner'
import { CameraRig } from './render/CameraRig'
import { Environment } from './render/Environment'
import { Ocean } from './render/Ocean'
import { Buoys } from './render/Buoys'
import { Landmarks } from './render/Landmarks'
import { RiderGliderRig } from './render/RiderGliderRig'
import { TowBoatMesh } from './render/TowBoatMesh'
import { WaterFx } from './render/WaterFx'
import { Hud } from './ui/Hud'
import { HudUpdater } from './ui/HudUpdater'

export default function App() {
  const cameraMode = useGame((s) => s.cameraMode)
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
        <Landmarks />
        <Buoys />
        <TowBoatMesh />
        <RiderGliderRig />
        <WaterFx />
        <CameraRig mode={cameraMode} />
        <HudUpdater />
      </Canvas>
      <Hud />
      <DebugPanel />
    </>
  )
}
