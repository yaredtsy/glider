import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BackSide, Mesh, PlaneGeometry, ShaderMaterial, type Color, type Vector4 } from 'three'
import { config } from '../game/config'
import { FIXED_DT, loop } from '../game/loop'
import { currentPreset, QUALITY_PRESETS, useQuality } from '../game/quality'
import { world } from '../sim/world'
import { writeWaveUniforms } from '../sim/waves'
import { createOceanUniforms, oceanFragmentShader, oceanVertexShader } from './oceanShader'
import { getSunDirection } from './sun'
import { uwConfig, uwState } from './underwaterConfig'
import { addCeilingUniforms, ceilingFragmentShader } from './underwaterShader'

export function Ocean() {
  const meshRef = useRef<Mesh>(null)
  const camera = useThree((s) => s.camera)
  const { size } = config.ocean
  const level = useQuality((s) => s.level)
  const segments = QUALITY_PRESETS[level].oceanSegments

  const geometry = useMemo(() => {
    const g = new PlaneGeometry(size, size, segments, segments)
    g.rotateX(-Math.PI / 2)
    return g
  }, [size, segments])
  useEffect(() => () => geometry.dispose(), [geometry])

  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: createOceanUniforms(),
        vertexShader: oceanVertexShader,
        fragmentShader: oceanFragmentShader,
        fog: true,
      }),
    [],
  )

  // dive mode: the same displaced grid seen from below. Its uniforms are the surface's (shared object), so it costs no extra
  // geometry or uniform upload; the mesh just swaps material while the camera is under the water.
  const ceiling = useMemo(() => {
    addCeilingUniforms(material.uniforms)
    return new ShaderMaterial({
      uniforms: material.uniforms,
      vertexShader: oceanVertexShader,
      fragmentShader: ceilingFragmentShader,
      fog: true,
      side: BackSide,
    })
  }, [material])
  useEffect(() => () => ceiling.dispose(), [ceiling])

  const cache = useRef({ deep: '', shallow: '', sky: '', zenith: '', sun: '' })
  const spacing = size / segments

  useFrame(() => {
    const mesh = meshRef.current
    if (!mesh) return
    // Snap to the vertex grid so the sampling lattice never moves relative to the waves.
    mesh.position.x = Math.round(camera.position.x / spacing) * spacing
    mesh.position.z = Math.round(camera.position.z / spacing) * spacing

    const want = uwState.under ? ceiling : material
    if (mesh.material !== want) mesh.material = want
    const u = material.uniforms
    u.uRipple.value = uwConfig.ceilingRipple
    // Water state matching the interpolated body poses: sim time minus the un-simulated remainder.
    u.uTime.value = world.time - (1 - loop.alpha) * FIXED_DT
    writeWaveUniforms(u.uWaveA.value as Vector4[], u.uWaveB.value as Vector4[])
    getSunDirection(u.uSunDir.value)
    u.uFoam.value = config.ocean.foamAmount
    u.uSunSpec.value = config.ocean.sunSpecular
    u.uDetail.value = config.ocean.detail
    u.uDetailScale.value = config.ocean.detailScale
    u.uFlecks.value = config.ocean.flecks
    u.uSparkle.value = config.ocean.sparkle
    u.uDetailOct.value = currentPreset().detailOctaves
    const c = cache.current
    if (c.deep !== config.ocean.deepColor) {
      c.deep = config.ocean.deepColor
      ;(u.uDeepColor.value as Color).set(c.deep)
    }
    if (c.shallow !== config.ocean.shallowColor) {
      c.shallow = config.ocean.shallowColor
      ;(u.uShallowColor.value as Color).set(c.shallow)
    }
    if (c.sky !== config.environment.fogColor) {
      c.sky = config.environment.fogColor
      ;(u.uSkyHorizon.value as Color).set(c.sky)
    }
    // reflect the same sky colours as the dome
    if (c.zenith !== config.sky.zenithColor) {
      c.zenith = config.sky.zenithColor
      ;(u.uSkyZenith.value as Color).set(c.zenith)
    }
    if (c.sun !== config.sky.sunColor) {
      c.sun = config.sky.sunColor
      ;(u.uSunColor.value as Color).set(c.sun)
    }
  })

  return <mesh ref={meshRef} geometry={geometry} material={material} frustumCulled={false} />
}
