import { ColliderMeshes } from './colliderMeshes'
import { amazon } from '../../sim/maps/amazon'

/** STUB: the colliders drawn as solid boxes / cylinders / capsules. The real scenery replaces this in its own stage. */
export function AmazonScenery() {
  return <ColliderMeshes colliders={amazon.colliders} color="#6b4f33" />
}
