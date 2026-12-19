import { useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Sky } from '@react-three/drei'
import { Color, FogExp2, Vector3, type DirectionalLight } from 'three'
import { config } from '../game/config'
import { getSunDirection } from './sun'

const _sun = new Vector3()

export function Environment() {
  const scene = useThree((s) => s.scene)
  const light = useRef<DirectionalLight>(null)
  const skyRef = useRef<{ material: { uniforms: { sunPosition: { value: Vector3 } } } }>(null)
  const fogColor = useRef('')

  if (!scene.fog) scene.fog = new FogExp2(config.environment.fogColor, config.environment.fogDensity)

  useFrame(({ camera }) => {
    getSunDirection(_sun)
    const l = light.current
    if (l) {
      l.position.copy(camera.position).addScaledVector(_sun, 200)
      l.target.position.copy(camera.position)
      l.target.updateMatrixWorld()
    }
    const sky = skyRef.current
    if (sky) sky.material.uniforms.sunPosition.value.copy(_sun)
    const fog = scene.fog as FogExp2
    fog.density = config.environment.fogDensity
    if (fogColor.current !== config.environment.fogColor) {
      fogColor.current = config.environment.fogColor
      fog.color = new Color(fogColor.current)
    }
  })

  return (
    <>
      <Sky
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ref={skyRef as any}
        distance={3000}
        sunPosition={[0, 1, 0]}
        turbidity={3}
        rayleigh={1.2}
        mieCoefficient={0.004}
        mieDirectionalG={0.85}
      />
      <hemisphereLight args={['#bfdcff', '#1a5a7a', 0.7]} />
      <directionalLight ref={light} intensity={2.6} color="#fff4e0" />
    </>
  )
}
