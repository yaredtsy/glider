import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Sky } from '@react-three/drei'
import {
  BackSide,
  Color,
  FogExp2,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type DirectionalLight,
} from 'three'
import { config } from '../game/config'
import { getSunDirection } from './sun'

const _sun = new Vector3()

/** Small gradient-sky scene (horizon = fog colour, zenith blue, sea below) baked once into a PMREM map. */
function buildEnvScene(horizon: string, sun: Vector3): Scene {
  const scene = new Scene()
  const sky = new Mesh(
    new SphereGeometry(50, 32, 16),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: {
        uHorizon: { value: new Color(horizon) },
        uZenith: { value: new Color('#4f8fd6') },
        uSea: { value: new Color('#1d6f93') },
      },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader:
        'uniform vec3 uHorizon; uniform vec3 uZenith; uniform vec3 uSea; varying vec3 vP;' +
        'void main(){ float h = normalize(vP).y;' +
        'vec3 up = mix(uHorizon, uZenith, pow(clamp(h,0.0,1.0), 0.55));' +
        'vec3 dn = mix(uHorizon, uSea, pow(clamp(-h*2.0,0.0,1.0), 0.7));' +
        'gl_FragColor = vec4(h >= 0.0 ? up : dn, 1.0); }',
    }),
  )
  scene.add(sky)
  // bright sun disc so metals pick up a highlight
  const disc = new Mesh(new SphereGeometry(4, 12, 8), new MeshBasicMaterial({ color: new Color(6, 5.4, 4.4) }))
  disc.position.copy(sun).multiplyScalar(40)
  scene.add(disc)
  return scene
}

export function Environment() {
  const scene = useThree((s) => s.scene)
  const light = useRef<DirectionalLight>(null)
  const skyRef = useRef<{ material: { uniforms: { sunPosition: { value: Vector3 } } } }>(null)
  const fogColor = useRef('')
  const gl = useThree((s) => s.gl)

  // one-time sky-derived environment map for the metals (no network HDR)
  useEffect(() => {
    const pmrem = new PMREMGenerator(gl)
    getSunDirection(_sun)
    const envScene = buildEnvScene(config.environment.fogColor, _sun)
    const rt = pmrem.fromScene(envScene, 0.02)
    scene.environment = rt.texture
    envScene.traverse((o) => {
      const m = o as Mesh
      if (m.isMesh) {
        m.geometry.dispose()
        ;(m.material as ShaderMaterial).dispose()
      }
    })
    pmrem.dispose()
    return () => {
      if (scene.environment === rt.texture) scene.environment = null
      rt.dispose()
    }
  }, [gl, scene])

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
    scene.environmentIntensity = config.environment.envIntensity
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
      <hemisphereLight args={['#bfdcff', '#2a86b0', 0.55]} />
      <directionalLight ref={light} intensity={2.6} color="#fff4e0" />
    </>
  )
}
