import { useEffect, useMemo } from 'react'
import { BufferAttribute, BufferGeometry, Color, MeshStandardMaterial } from 'three'
import { useGame } from '../../game/store'
import type { MapDef, MapPalette } from '../../sim/maps/types'
import { world } from '../../sim/world'
import { patchTerrain } from './shaders'

const DEFAULT_PALETTE: MapPalette = { bed: '#8f7a52', shore: '#c9b27c', land: '#5f7a45', rock: '#74706a' }
/** the shore colour covers this height band around the waterline (m) */
const SHORE_LO = -0.8
const SHORE_HI = 1.2
/** slopes steeper than this (rise over run) turn to rock */
const ROCK_SLOPE = 1.0

const _c = new Color()
const _a = new Color()
const _b = new Color()
const hash = (x: number, z: number) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453
  return s - Math.floor(s)
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

const vn = (x: number, z: number) => {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = smooth(0, 1, x - ix)
  const fz = smooth(0, 1, z - iz)
  const a = hash(ix, iz)
  const b = hash(ix + 1, iz)
  const c = hash(ix, iz + 1)
  const d = hash(ix + 1, iz + 1)
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz
}
const EARTH = new Color('#4a3a24')
const MOSS = new Color('#3f6b30')
const DARK = new Color('#1f3d1c')
/** Amazon: a darker forest floor with earth, moss and leaf-litter patches (the shore band keeps its mud colour) */
function amazonFloor(c: Color, x: number, z: number, h: number): void {
  const w = smooth(1.2, 3.2, h)
  if (w <= 0) return
  const n = vn(x * 0.03, z * 0.03) * 0.6 + vn(x * 0.11, z * 0.11) * 0.4
  const f = new Color().copy(c).lerp(DARK, 0.6)
  f.lerp(EARTH, smooth(0.5, 0.75, n) * 0.8)
  f.lerp(MOSS, smooth(0.3, 0.1, n) * 0.6)
  c.lerp(f, w)
}

/** CPU grid mesh of `map.groundHeightAt` over `map.bounds`, with vertex colours (bed / shore / land / rock by height and slope). */
export function buildTerrainGeometry(map: MapDef): BufferGeometry {
  const step = map.terrainStep ?? 3
  const b = map.bounds
  const nx = Math.max(2, Math.ceil((b.maxX - b.minX) / step) + 1)
  const nz = Math.max(2, Math.ceil((b.maxZ - b.minZ) / step) + 1)
  const sx = (b.maxX - b.minX) / (nx - 1)
  const sz = (b.maxZ - b.minZ) / (nz - 1)
  const pal = map.palette ?? DEFAULT_PALETTE
  const pos = new Float32Array(nx * nz * 3)
  const col = new Float32Array(nx * nz * 3)
  const hgt = new Float32Array(nx * nz)
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) hgt[iz * nx + ix] = map.groundHeightAt(b.minX + ix * sx, b.minZ + iz * sz)
  const bed = new Color(pal.bed)
  const shore = new Color(pal.shore)
  const land = new Color(pal.land)
  const rock = new Color(pal.rock)
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const i = iz * nx + ix
      const x = b.minX + ix * sx
      const z = b.minZ + iz * sz
      const h = hgt[i]
      // slope from the neighbouring samples
      const hx = (hgt[iz * nx + Math.min(nx - 1, ix + 1)] - hgt[iz * nx + Math.max(0, ix - 1)]) / (sx * (ix > 0 && ix < nx - 1 ? 2 : 1))
      const hz = (hgt[Math.min(nz - 1, iz + 1) * nx + ix] - hgt[Math.max(0, iz - 1) * nx + ix]) / (sz * (iz > 0 && iz < nz - 1 ? 2 : 1))
      const slope = Math.hypot(hx, hz)
      _a.copy(bed).lerp(shore, smooth(SHORE_LO - 0.8, SHORE_LO, h))
      _b.copy(shore).lerp(land, smooth(SHORE_HI, SHORE_HI + 1.5, h))
      _c.copy(h < SHORE_LO ? _a : _b)
      _c.lerp(rock, smooth(ROCK_SLOPE * 0.6, ROCK_SLOPE * 1.3, slope))
      if (map.id === 'amazon') amazonFloor(_c, x, z, h)
      _c.multiplyScalar(0.88 + 0.24 * hash(x, z))
      pos[i * 3] = x
      pos[i * 3 + 1] = h
      pos[i * 3 + 2] = z
      col[i * 3] = _c.r
      col[i * 3 + 1] = _c.g
      col[i * 3 + 2] = _c.b
    }
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6)
  let k = 0
  for (let iz = 0; iz < nz - 1; iz++) {
    for (let ix = 0; ix < nx - 1; ix++) {
      const a = iz * nx + ix
      const bI = a + 1
      const c = a + nx
      const d = c + 1
      // counter-clockwise seen from above (+Y)
      idx[k++] = a
      idx[k++] = c
      idx[k++] = bI
      idx[k++] = bI
      idx[k++] = c
      idx[k++] = d
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setAttribute('color', new BufferAttribute(col, 3))
  g.setIndex(new BufferAttribute(idx, 1))
  g.computeVertexNormals()
  g.computeBoundingSphere()
  return g
}

/**
 * The ground of a non-sea map (land AND the bed under the water), built once per map from `groundHeightAt`.
 * It replaces the GLSL sea floor of the open sea. Rendered by MapScenery; map scenery does not need to add it.
 */
export function Terrain() {
  const mapId = useGame((s) => s.mapId)
  const { geometry, material } = useMemo(() => {
    void mapId
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 })
    patchTerrain(material, world.map.id)
    return { geometry: buildTerrainGeometry(world.map), material }
  }, [mapId])
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )
  return <mesh geometry={geometry} material={material} frustumCulled={false} />
}
