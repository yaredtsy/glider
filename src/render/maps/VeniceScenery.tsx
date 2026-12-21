import { ColliderMeshes } from './colliderMeshes'
import { venice } from '../../sim/maps/venice'

/** STUB: the colliders drawn as solid boxes / cylinders / capsules. The real scenery replaces this in its own stage. */
export function VeniceScenery() {
  return <ColliderMeshes colliders={venice.colliders} color="#c9b79a" />
}
