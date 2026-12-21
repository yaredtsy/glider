import { Group, Mesh } from 'three'
import { mats } from './materials'
import { COL, merge, slab, type Pt } from './plates'

const DEG = Math.PI / 180
const FIN_T = 0.016
const BEV = 0.003
/** leg frame: x outward, -y along the shin to the foot, +z behind the leg (glider up when prone) */
const IN_X = -0.09 // inner edge of the fin: the centre line between the legs
const BACK_Z = 0.085 // fin plane offset behind the calf
const TOP_Y = 0.4
const BOT_Y = -0.15
const HINGE_Y = -0.07
const WIDTH = 0.32
const V_DEG = 24

export interface Empennage {
  /** child of the shin (knee) group: origin at the ankle, axes = leg frame */
  root: Group
  /** elevon deflection in rad (+ = trailing edge down) */
  update(flap: number): void
}

/**
 * Jet-wingsuit tail on one leg (docs/refs/08-wingsuit-jet-ref.jpg): a swept navy delta fin behind the calf with an orange tip, canted out in
 * a V, plus half of the central keel. The two legs together give the V pair and the keel. The shape is the same in every pose (sky, under
 * water, packed); only the trailing-edge flap (elevon) moves. Built for the right leg; the left leg is a mirror (scale.x = -1).
 */
export function buildEmpennage(side: 1 | -1): Empennage {
  const root = new Group()
  root.scale.x = side
  root.name = 'empennage'

  // fin: triangle in the XY plane, x from the centre line outward (local), y along the leg
  const xAt = (y: number) => WIDTH * ((TOP_Y - y) / (TOP_Y - BOT_Y)) // outer edge x at height y
  const xh = xAt(HINGE_Y)
  const body: Pt[] = [[0, TOP_Y], [0, HINGE_Y], [xh, HINGE_Y]]
  const finMain = merge([
    slab(body, FIN_T, BEV, COL.navy),
    slab([[0, 0.36], [0, 0.1], [0.03, 0.1]], FIN_T + 0.0024, 0, COL.line), // seam
    slab([[xh - 0.18, HINGE_Y + 0.02], [xh - 0.015, HINGE_Y + 0.02], [xh - 0.17, HINGE_Y + 0.07]], FIN_T + 0.0024, 0, COL.orange), // decal
    slab([[0.004, TOP_Y - 0.01], [0.03, TOP_Y - 0.01], [xAt(TOP_Y - 0.1) + 0.012, TOP_Y - 0.1], [0.004, TOP_Y - 0.1]], FIN_T + 0.0024, 0, COL.white),
  ])
  const fin = new Group()
  fin.position.set(IN_X, 0, BACK_Z)
  fin.rotation.y = -V_DEG * DEG // outer edge swings back (+z): a V seen from behind
  fin.add(new Mesh(finMain, mats.panel))
  // elevon: grey flap with the orange tip, hinged on the line y = HINGE_Y
  const hinge = new Group()
  hinge.position.y = HINGE_Y
  const xb = xAt(BOT_Y)
  const flapGeo = merge([
    slab([[0, 0], [xh, 0], [xb, BOT_Y - HINGE_Y], [0, BOT_Y - HINGE_Y]], FIN_T, BEV, COL.flap),
    slab([[xh * 0.62, -0.003], [xh * 0.96, -0.003], [xb * 0.98, BOT_Y - HINGE_Y + 0.005], [xb * 0.66, BOT_Y - HINGE_Y + 0.005]], FIN_T + 0.0024, 0, COL.orange),
  ])
  hinge.add(new Mesh(flapGeo, mats.panel))
  fin.add(hinge)
  root.add(fin)

  // keel: a vertical fin on the centre line behind the calf, the lower half of the legs (YZ plane, thickness along x)
  const keel = merge([
    slab([[0, TOP_Y], [0, BOT_Y], [0.22, BOT_Y], [0.2, 0.05]].map(([z, y]) => [z, y] as Pt), FIN_T * 0.8, BEV, COL.navyDark),
    slab([[0.14, BOT_Y], [0.22, BOT_Y], [0.208, BOT_Y + 0.07], [0.15, BOT_Y + 0.07]], FIN_T * 0.8 + 0.0024, 0, COL.orange),
  ])
  keel.rotateY(-Math.PI / 2) // (z, y) outline -> x = 0, z = outline x
  const keelMesh = new Mesh(keel, mats.panel)
  keelMesh.position.set(IN_X + 0.004, 0, BACK_Z)
  root.add(keelMesh)

  function update(flap: number) {
    hinge.rotation.x = flap
  }
  return { root, update }
}
