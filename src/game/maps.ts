import { isMapId, MAP_IDS, type MapId } from '../sim/maps'
import { world } from '../sim/world'
import { useGame } from './store'

/** Switch the active map: the sim (ground, colliders, env, reset), the React side (mapId remounts the scene) and the URL. */
export function switchMap(id: MapId) {
  world.setMap(id)
  useGame.setState({ mapId: id })
  if (typeof history !== 'undefined' && typeof location !== 'undefined') {
    const u = new URL(location.href)
    u.searchParams.set('map', id)
    history.replaceState(null, '', u)
  }
}

export function cycleMap() {
  switchMap(MAP_IDS[(MAP_IDS.indexOf(world.map.id) + 1) % MAP_IDS.length])
}

/** Start map from `?map=` (default `sea`). Call once before the first render. */
export function initMapFromUrl() {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('map') : null
  const id: MapId = isMapId(q) ? q : 'sea'
  world.setMap(id)
  useGame.setState({ mapId: id })
}
