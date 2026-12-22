import { Fragment } from 'react'
import { Canvas } from '@react-three/fiber'
import { config } from './game/config'
import { DebugPanel } from './game/DebugPanel'
import { input } from './game/input'
import { QUALITY_PRESETS, useQuality } from './game/quality'
import { useGame } from './game/store'
import { SimRunner } from './game/SimRunner'
import { CameraRig } from './render/CameraRig'
import { CamOverride } from './render/camOverride'
import { MapScenery } from './render/maps/MapScenery'
import { Environment } from './render/Environment'
import { Ocean } from './render/Ocean'
import { QualityManager } from './render/QualityManager'
import { Buoys } from './render/Buoys'
import { Drifters } from './render/Drifters'
import { Landmarks } from './render/Landmarks'
import { RopeMesh } from './render/RopeMesh'
import { RiderGliderRig } from './render/RiderGliderRig'
import { TowBoatMesh } from './render/TowBoatMesh'
import { TestKiteMesh } from './render/TestKiteMesh'
import { Shooting } from './render/Shooting'
import { WaterFx } from './render/WaterFx'
import { Underwater } from './render/Underwater'
import { UnderwaterFx } from './render/UnderwaterFx'
import { UnderwaterSpeedLines } from './ui/UnderwaterSpeedLines'
import { UnderwaterDebug } from './render/underwaterDebug'
import { Hud } from './ui/Hud'
import { SpeedLines } from './ui/SpeedLines'
import { HudUpdater } from './ui/HudUpdater'

export default function App() {
  const cameraMode = useGame((s) => s.cameraMode)
  const mapId = useGame((s) => s.mapId)
  const level = useQuality((s) => s.level)
  // pixel ratio cap per quality level (never above 1.5)
  const dprMax = Math.min(1.5, QUALITY_PRESETS[level].dpr)
  return (
    <>
      <Canvas
        dpr={[1, dprMax]}
        camera={{ position: config.camera.debugStart, fov: 60, near: 0.2, far: 6000 }}
        gl={{ antialias: true }}
        onCreated={({ gl }) => {
          gl.domElement.tabIndex = 0
          input.attach(gl.domElement)
          // diagnostics for the headless preview: renderer.info (draw calls / triangles) via window.__gl
          ;(window as unknown as { __gl?: unknown; __cfg?: unknown }).__gl = gl
          ;(window as unknown as { __cfg?: unknown }).__cfg = config
        }}
        style={{ position: 'fixed', inset: 0, background: '#000' }}
      >
        {/* the whole scene is remounted when the map changes (fresh scenery, env map, fog) */}
        <SimRunner />
        <Fragment key={mapId}>
          <UnderwaterDebug />
          <QualityManager />
          <Environment />
          <Ocean />
          <Landmarks />
          <MapScenery />
          <Buoys />
          <Drifters />
          <TowBoatMesh />
          <RiderGliderRig />
          <RopeMesh />
          <TestKiteMesh />
          <WaterFx />
          <Shooting />
          <CameraRig mode={cameraMode} />
          <CamOverride />
          <Underwater />
          <UnderwaterFx />
          <HudUpdater />
        </Fragment>
      </Canvas>
      <SpeedLines />
      <UnderwaterSpeedLines />
      <Hud />
      <DebugPanel />
    </>
  )
}
