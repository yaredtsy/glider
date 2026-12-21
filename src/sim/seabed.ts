/**
 * Placeholder sea floor (dive mode). A smooth, deterministic height field: world y of the sea bed at (x, z).
 * Shared by the sim (the boat's soft floor keeps clear of it) and the renderer (the sand mesh and the scenery on it).
 * Pure sines, no allocation, cheap enough to call per step.
 */
export const seabed = {
  /** mean sea-bed depth below the still-water surface (m) */
  depth: 32,
  /** height of the rolling dunes and ridges (m, peak to mean) */
  relief: 7,
  /** the boat's pilot keeps at least this much water under the hull (m) */
  clearance: 6,
}

/** World y of the open-sea bed under (x, z). Range about -(depth + relief) .. -(depth - relief). This is the `sea` map's ground. */
export function seaFloorHeight(x: number, z: number): number {
  const r = seabed.relief
  // long ridges + crossing dunes + small ripples (incommensurate wavelengths so it never visibly repeats)
  const h =
    0.5 * Math.sin(x * 0.011 + 1.3) * Math.cos(z * 0.009 - 0.4) +
    0.3 * Math.sin((x * 0.6 + z * 0.8) * 0.027 + 2.1) +
    0.15 * Math.sin((x * -0.7 + z * 0.7) * 0.061 + 0.7) +
    0.05 * Math.sin(x * 0.19 + Math.sin(z * 0.13) * 2)
  return -seabed.depth + r * h
}

/** Ground of the ACTIVE map (set by `world.setMap`; defaults to the open sea). Kept as a pointer so this module imports nothing. */
let activeGround: (x: number, z: number) => number = seaFloorHeight
export function setActiveGround(fn: (x: number, z: number) => number) {
  activeGround = fn
}

/** World y of the ground / bed of the active map under (x, z): the boat's soft floor, the camera and the under-water scenery use it. */
export function seabedHeightAt(x: number, z: number): number {
  return activeGround(x, z)
}
