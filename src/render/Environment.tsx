import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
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
import { createSkyUniforms, SKY_GRADIENT_GLSL, skyFragmentShader, skyVertexShader } from './skyShader'
import { currentPreset } from '../game/quality'
import { getSunDirection } from './sun'
import { uwState } from './underwaterConfig'

const _sun = new Vector3()
/** the dome is centred on the camera; it must stay inside the camera far plane (6000) */
const DOME_RADIUS = 3500
/** base drift of the cloud plane (cloud-plane units per second at cloudSpeed = 1) */
const WIND_BASE = 0.02

/**
 * Small scene baked once into a PMREM map: the same gradient as the skydome (horizon = fog colour, zenith from
 * config.sky) plus a bright sun disc, and a sea-coloured lower half. Clouds are left out (they are soft and slow).
 */
function buildEnvScene(sun: Vector3): Scene {
  const scene = new Scene()
  const sky = new Mesh(
    new SphereGeometry(50, 32, 16),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: {
        uHorizon: { value: new Color(config.environment.fogColor) },
        uZenith: { value: new Color(config.sky.zenithColor) },
        uSea: { value: new Color(config.ocean.deepColor).lerp(new Color(config.environment.fogColor), 0.35) },
      },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader:
        `${SKY_GRADIENT_GLSL} uniform vec3 uHorizon; uniform vec3 uZenith; uniform vec3 uSea; varying vec3 vP;` +
        'void main(){ vec3 d = normalize(vP);' +
        'vec3 up = skyGradient(d, uHorizon, uZenith);' +
        'vec3 dn = mix(uHorizon, uSea, pow(clamp(-d.y*2.0,0.0,1.0), 0.7));' +
        'gl_FragColor = vec4(d.y >= 0.0 ? up : dn, 1.0); }',
    }),
  )
  scene.add(sky)
  // bright sun disc so metals pick up a highlight
  const disc = new Mesh(new SphereGeometry(4, 12, 8), new MeshBasicMaterial({ color: new Color(6, 5.4, 4.4) }))
  disc.position.copy(sun).multiplyScalar(40)
  scene.add(disc)
  return scene
}

/** The skydome: an inverted sphere that follows the camera, drawn first with no depth. */
function SkyDome() {
  const mesh = useRef<Mesh>(null)
  const camera = useThree((s) => s.camera)
  const { geometry, material } = useMemo(() => {
    const geometry = new SphereGeometry(1, 48, 24)
    const material = new ShaderMaterial({
      uniforms: createSkyUniforms(),
      vertexShader: skyVertexShader,
      fragmentShader: skyFragmentShader,
      side: BackSide,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false, // the horizon must equal the (un-tonemapped) fog colour
    })
    return { geometry, material }
  }, [])
  const cache = useRef({ horizon: '', zenith: '', sun: '', cloud: '', shade: '' })

  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )

  useFrame((state) => {
    const m = mesh.current
    if (!m) return
    m.position.copy(camera.position)
    const u = material.uniforms
    const sk = config.sky
    const c = cache.current
    if (c.horizon !== config.environment.fogColor) (u.uHorizon.value as Color).set((c.horizon = config.environment.fogColor))
    if (c.zenith !== sk.zenithColor) (u.uZenith.value as Color).set((c.zenith = sk.zenithColor))
    if (c.sun !== sk.sunColor) (u.uSunColor.value as Color).set((c.sun = sk.sunColor))
    if (c.cloud !== sk.cloudColor) (u.uCloudColor.value as Color).set((c.cloud = sk.cloudColor))
    if (c.shade !== sk.cloudShadeColor) (u.uCloudShade.value as Color).set((c.shade = sk.cloudShadeColor))
    getSunDirection(u.uSunDir.value as Vector3)
    // clouds drift on the render clock (they are not part of the simulation)
    u.uTime.value = state.clock.elapsedTime
    const wd = (sk.cloudWindDeg * Math.PI) / 180
    u.uWind.value.set(Math.cos(wd) * WIND_BASE * sk.cloudSpeed, Math.sin(wd) * WIND_BASE * sk.cloudSpeed)
    u.uCoverage.value = sk.cloudCoverage
    u.uCloudScale.value = sk.cloudScale
    u.uCloudSoft.value = sk.cloudSoftness
    u.uCloudOpacity.value = sk.cloudOpacity
    u.uSunSize.value = sk.sunSize
    u.uSunGlow.value = sk.sunGlow
    u.uHaze.value = sk.hazeAmount
    u.uHazeHeight.value = sk.hazeHeight
    ;(u.uUnder.value as Color).copy(uwState.color)
    u.uUnderAmt.value = uwState.amount
    const qp = currentPreset()
    u.uOctaves.value = qp.skyOctaves
    u.uShadow.value = qp.skyShadow ? 1 : 0
  })

  return <mesh ref={mesh} geometry={geometry} material={material} scale={DOME_RADIUS} renderOrder={-1000} frustumCulled={false} />
}

export function Environment() {
  const scene = useThree((s) => s.scene)
  const light = useRef<DirectionalLight>(null)
  const fogColor = useRef('')
  const gl = useThree((s) => s.gl)

  // one-time sky-derived environment map for the metals (no network HDR)
  useEffect(() => {
    const pmrem = new PMREMGenerator(gl)
    getSunDirection(_sun)
    const envScene = buildEnvScene(_sun)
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
      <SkyDome />
      <hemisphereLight args={['#bfdcff', '#2a86b0', 0.55]} />
      <directionalLight ref={light} intensity={2.6} color="#fff4e0" />
    </>
  )
}
