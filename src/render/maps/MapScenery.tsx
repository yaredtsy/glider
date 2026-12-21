import { useGame } from '../../game/store'
import { world } from '../../sim/world'
import { AmazonScenery } from './AmazonScenery'
import { ColliderWireframes } from './colliderMeshes'
import { Gates } from './Gates'
import { FjordScenery } from './FjordScenery'
import { Terrain } from './Terrain'
import { VeniceScenery } from './VeniceScenery'

/**
 * Everything a map adds to the scene. `sea` adds nothing (Landmarks / Buoys / the GLSL sea floor are the open-sea
 * extras). Other maps get the shared `Terrain` (land + bed from `groundHeightAt`), the collider wireframe overlay, and
 * their own `<Id>Scenery` component (buildings, trees, bridges ... built from the same data as the colliders).
 * Re-mounted on map change by App (key = mapId).
 */
export function MapScenery() {
  const id = useGame((s) => s.mapId)
  if (world.map.openSea) return null
  return (
    <>
      <Terrain />
      {id === 'venice' && <VeniceScenery />}
      {id === 'amazon' && <AmazonScenery />}
      {id === 'fjord' && <FjordScenery />}
      <Gates />
      <ColliderWireframes />
    </>
  )
}
