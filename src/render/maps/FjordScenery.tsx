import { ColliderMeshes } from './colliderMeshes'
import { fjord } from '../../sim/maps/fjord'

/** STUB: the colliders drawn as solid boxes / cylinders / capsules. The real scenery replaces this in its own stage. */
export function FjordScenery() {
  return <ColliderMeshes colliders={fjord.colliders} color="#8d9096" />
}
