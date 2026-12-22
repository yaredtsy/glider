/**
 * Map definition: pure data + pure functions (no React / DOM). A map author edits ONLY `src/sim/maps/<id>.ts` and
 * `src/render/maps/<Id>Scenery.tsx`. See docs/MAPS_PLAN.md.
 *
 * Conventions: metres, world +Y up, sea level y = 0, forward = -Z. A world yaw of `a` heads along (-sin a, 0, -cos a)
 * (three.js rotation about +Y): yaw 0 = heading -Z, positive yaw turns toward -X.
 */
export type MapId = 'sea' | 'venice' | 'amazon' | 'fjord'

/** A static solid the boat / rider / wingtips can hit. Render the same data (see `ColliderMeshes`) so what you see is what you hit. */
export type Collider =
  /** box centred at (cx, cy, cz), half extents (hx, hy, hz), rotated about +Y by `yaw` (three.js rotation.y convention) */
  | { kind: 'box'; cx: number; cy: number; cz: number; hx: number; hy: number; hz: number; yaw: number }
  /** vertical cylinder (poles, towers, standing trunks): axis at (x, z), radius r, from y0 up to y1 */
  | { kind: 'cyl'; x: number; z: number; r: number; y0: number; y1: number }
  /** capsule between a and b with radius r (fallen trunk, cable, branch) */
  | { kind: 'capsule'; ax: number; ay: number; az: number; bx: number; by: number; bz: number; r: number }

/** A rectangular hoop (stage M5; `[]` before then). */
export interface Gate {
  x: number
  y: number
  z: number
  yaw: number
  w: number
  h: number
  kind: 'fly' | 'boat' | 'dive'
}

/** Per-map look and feel. Anything left out keeps the config default (the defaults are restored when switching maps). */
export interface MapEnv {
  seaState?: number
  fogColor?: string
  fogDensity?: number
  zenithColor?: string
  deepColor?: string
  shallowColor?: string
  sunElevationDeg?: number
  sunAzimuthDeg?: number
  /** the under-water look (render/underwaterConfig.ts uwConfig) */
  underwaterFog?: { shallow?: string; deep?: string; densityShallow?: number; densityDeep?: number }
}

/** Terrain vertex colours (CSS hex). `Terrain.tsx` picks by height and slope. */
export interface MapPalette {
  /** under water */
  bed: string
  /** the strip around the waterline */
  shore: string
  /** land above the shore */
  land: string
  /** steep faces */
  rock: string
}

export interface MapBounds {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export interface MapDef {
  id: MapId
  name: string
  /** boat rest pose on the water; yaw 0 = heading -Z */
  spawn: { x: number; z: number; yaw: number }
  /** world y of the ground / bed under (x, z). Below 0 = water bed, above 0 = land. Called every step: keep it cheap, no allocation. */
  groundHeightAt(x: number, z: number): number
  /** area the terrain mesh covers (ignored on `openSea` maps) and the collider grid spans */
  bounds: MapBounds
  /** terrain mesh grid spacing (m); default 3 */
  terrainStep?: number
  colliders: Collider[]
  env?: MapEnv
  palette?: MapPalette
  /** open-sea extras: buoys, far landmarks, drifting marker buoys / foam patches, the GLSL sea floor */
  openSea: boolean
  gates: Gate[]
  /** the polyline the boat follows through the gates, starting at (or just behind) the spawn (tests / autopilot) */
  route?: { x: number; z: number }[]
}
