# MAPS — test maps (plan)

User request (2026-12-21): "add some test maps, 2, 3 — something in Italy or Europe, a city with a bridge and
other challenges, the Amazon river, and some other cool one. Do not worry about the design detail."

Opus plans and reviews; Sonnet codes. Branch: `maps` (off `dive-mode`). One commit per stage.
`npm test` and `npx tsc -b` pass at the end of every stage. Visual stages end with screenshots.

## 1. The maps

| id | Name | Idea | Challenges |
|---|---|---|---|
| `sea` | Open Sea | today's world, unchanged (buoys, far islands, rolling seabed) | none (free play) |
| `venice` | Canal City (Italy) | Venetian lagoon at the spawn, a winding grand canal (≈40 m wide, 6–8 m deep) through blocks of 3–6 storey buildings (ochre/terracotta/pink boxes, red roofs), side canals | a low stone arch bridge (deck ≈4 m above the water: boat goes under, the glider must fly over or dive), a covered high bridge (≈12 m: fly UNDER it), a bell tower (≈90 m) to slalom, rows of mooring poles in the water, an open piazza at the canal mouth |
| `amazon` | Amazon River | very wide brown river (≈120 m) winding through dense jungle, sandbar islands, a narrow tributary side branch (≈25 m) | giant trees on the banks with branches over the water, a fallen trunk across the tributary (low: dive or jump), canopy-height flying between tall emergent trees, murky water (low under-water visibility), calm flat water |
| `fjord` | Fjord (Norway) | deep (≈80 m) narrow water between 300 m vertical cliffs, cold palette | a high suspension bridge (deck ≈50 m, two towers, cables: fly under or between), a natural rock arch to fly through, a waterfall off the cliff, deep water for long dives |

Visual style: the same low-poly, flat-shaded placeholder look as `Landmarks.tsx`. Use instancing for repeated things
(buildings, trees, poles). No external assets.

## 2. Architecture

### 2.1 Map definition (pure data + pure functions, `src/sim/maps/`)

```ts
// src/sim/maps/types.ts
export type MapId = 'sea' | 'venice' | 'amazon' | 'fjord'
export interface MapDef {
  id: MapId
  name: string
  spawn: { x: number; z: number; yaw: number }   // boat rest pose; yaw 0 = heading -Z
  /** world y of the ground / bed under (x, z). Below 0 = water bed, above 0 = land. Must be cheap (called per step). */
  groundHeightAt(x: number, z: number): number
  /** static solids the boat / glider can hit (bridges, towers, buildings, trunks, arches) */
  colliders: Collider[]
  /** per-map look and feel; anything left out keeps the config default */
  env?: { seaState?: number; fogColor?: string; fogDensity?: number; zenithColor?: string;
          deepColor?: string; shallowColor?: string; underwaterFog?: ...; sunElevationDeg?: number; sunAzimuthDeg?: number }
  /** open-sea extras: buoys, far landmarks, drifting marker buoys / foam patches */
  openSea: boolean
  gates: Gate[]          // stage M5; [] before then
}
export type Collider =
  | { kind: 'box'; cx; cy; cz; hx; hy; hz; yaw }          // oriented around Y only
  | { kind: 'cyl'; x; z; r; y0; y1 }                      // vertical cylinder (poles, towers, trunks standing)
  | { kind: 'capsule'; ax; ay; az; bx; by; bz; r }        // any direction (fallen trunk, cables, branches)
```

- Channel maps build their terrain from a centreline polyline + width: `ground = mix(bed, bank, smoothstep(w/2, w/2 + slope, distToPath))`,
  plus a little noise. A small shared helper `channelTerrain(path, widths, bedY, bankY, slope)` returns a `groundHeightAt`.
  Precompute segment data at load; use a coarse uniform grid of segments so the lookup is not O(segments) per call.
- `src/sim/maps/index.ts`: `MAPS: Record<MapId, MapDef>`, `getMap(id)`.
- The `sea` map's `groundHeightAt` is today's `seabedHeightAt`.

### 2.2 Active map

- `world.map` holds the active `MapDef`. `world.setMap(id)` swaps it, rebuilds buoys / landmarks (only for `openSea`),
  applies `env` into `config` (store the defaults once so switching back restores them) and calls `reset()`.
- `reset()` puts the boat at `map.spawn` (towboat.reset already takes pos / quat; rider / tow follow the boat).
- `seabedHeightAt(x, z)` in `seabed.ts` becomes a thin call to the active map's `groundHeightAt` (keep the
  name so the towboat soft floor, CameraRig and Underwater keep working). Avoid an import cycle: `seabed.ts` keeps a
  module-level `activeGround` function pointer that `world.setMap` sets.
- The towboat's soft floor (keep clearance above the bed) already uses `seabedHeightAt`, so it now also keeps the
  boat off river banks under water. Good.

### 2.3 Collision (`src/sim/collide.ts`, pure, no allocation)

- `solidPenetration(p: Vector3, radius, out: {n: Vector3, depth})`: deepest penetration of a sphere against the
  terrain (treat as a height field: `depth = ground(x,z) + radius - p.y` when > 0, normal from the height-field gradient)
  and every collider. Broadphase: colliders are put in a uniform XZ grid at map load.
- **Boat**: sample the hull points (bow, stern, both chines, deck top) each step. On penetration push the body out
  and remove the inward normal velocity (restitution ≈0.2, tangential friction ≈0.3). The boat is unmanned: a hit is a
  bump, never a crash. Above water this makes the banks act as walls (the boat cannot drive onto land: if
  `ground(x,z) > -hullDraft` at a hull point it counts as a hit with a horizontal normal).
- **Glider / rider**: test the rider body (sphere ≈0.5 m) and both wingtips (spheres ≈0.3 m, from the glider's
  current span) when the glider is active. Any hit → `glider.crash('obstacle')` (add the reason; HUD shows "Hit an
  obstacle"). Landing on ground at low speed is still a crash (no land landing in this pass).
- **Rope**: no collision in this pass (it passes through). Note it in the HUD backlog, not now.
- Under water: the same tests apply (bridge piers and tree roots go down to the bed).

### 2.4 Rendering (`src/render/maps/`)

- `MapScenery.tsx` switches on `world.map.id` and renders that map's component (`VeniceScenery`, `AmazonScenery`,
  `FjordScenery`); `sea` renders nothing extra.
- `Terrain.tsx` (shared): a CPU-built grid mesh from `groundHeightAt` over the map bounds (≈1.5 m spacing near the
  water, vertex colours: sand / mud under water, grass / rock / pavement above by height and slope). It is the
  sea floor too, so on non-sea maps the GLSL sea-floor mesh in `Underwater.tsx` is hidden (its GLSL port of the
  seabed only knows the open sea).
- Colliders get matching visible meshes (build the scenery from the same data that builds the colliders, so what you
  see is what you hit). A debug toggle in leva draws the colliders as wireframes.
- `Buoys`, `Landmarks` and `Drifters` marker buoys / foam patches only on `openSea` maps (birds stay everywhere).
- The ocean plane stays as is: land is drawn over it. Make sure the far edge of each map's terrain goes beyond the
  fog distance or ends in tall cliffs / jungle so the endless ocean never shows behind the land.
- Remount the scene subtree on map change (`key={mapId}`).

### 2.5 Choosing a map

- URL `?map=venice` picks the start map (default `sea`).
- HUD: a small map picker (top-left, a select or 4 buttons) plus the `M` key cycling maps. Changing the map resets
  the run. Zustand `mapId` drives the React side; `world.setMap` drives the sim.
- `scripts/shots.mjs` gets `app=1&map=<id>` support so each map can be screenshot from the chase camera, and a
  `cam=x,y,z,lx,ly,lz` override for overview shots.

### 2.6 Challenges (stage M5)

- `Gate = { x, y, z, yaw, w, h, kind: 'fly' | 'boat' | 'dive' }`: a rectangular hoop (bright frame, no collision).
  Passing through the plane inside the rect with the right body (glider for `fly`, boat for `boat`, any body under
  water for `dive`) lights it. Gates are ordered: the next one pulses; HUD shows `Gates 3/9` and a run timer that
  stops at the last gate; best time per map in `localStorage`.
- Each map places its gates on its challenges: under the high bridge, over the low bridge, around the bell tower,
  under the fallen trunk (dive), through the rock arch, under the suspension bridge, etc.

## 3. Stages

| # | Stage | Done when |
|---|---|---|
| M0 | Map framework: types, registry, `world.setMap`, map-aware `seabedHeightAt`, spawn, env apply/restore, URL + HUD picker + `M` key, `MapScenery` / `Terrain` shells, stub `venice` / `amazon` / `fjord` (a straight test channel each), shots `app=1&map=` | `sea` plays exactly as before (all existing tests pass unchanged); switching maps works; a test map loads and the boat spawns in water |
| M1 | Collision: `collide.ts`, boat hits (banks are walls, bumps), glider `obstacle` crash, collider grid, leva wireframe toggle | new `collide.test.ts`: boat driven at a wall stops and does not pass; boat cannot leave the channel onto land; glider flown into a box crashes with `obstacle`; glider flown under a high box does not; a boat under water stays above the bed |
| M2 | Venice map (data + scenery + env) | screenshots: lagoon spawn, canal with buildings, low bridge, high bridge, bell tower; a scripted run down the canal does not crash on spawn |
| M3 | Amazon map | screenshots: wide river, jungle banks, tributary with fallen trunk, murky under water |
| M4 | Fjord map | screenshots: cliffs, suspension bridge, rock arch, waterfall, deep dive |
| M5 | Gates + timer + HUD + best times, gates placed on all three maps | tests: gate pass detection (right body, wrong side, outside rect); screenshots of gates |

M2–M4 only touch their own files (`src/sim/maps/<id>.ts`, `src/render/maps/<Id>Scenery.tsx`) and can be built in
parallel after M1.

## 4. Status

- **M0 done** (map framework). `src/sim/maps/{types,channel,index,sea,venice,amazon,fjord}.ts`; `MAPS`, `MAP_IDS`, `getMap`, `isMapId`.
  `world.map`, `world.setMap(id)` / `world.setMapDef(def)` (swaps ground via `seabed.setActiveGround`, buoys / landmarks only on `openSea`,
  env via `src/game/mapEnv.ts applyMapEnv`, then `reset()` at `map.spawn`). `seabedHeightAt` = active map ground (`seaFloorHeight` is the sea's).
  `src/game/maps.ts`: `switchMap(id)`, `cycleMap()`, `initMapFromUrl()` (`?map=`; called in main.tsx); store `useGame.mapId`; HUD picker top-left; `M` key.
  Render: `src/render/maps/{MapScenery,Terrain,colliderMeshes,<Id>Scenery}.tsx`; App remounts the scene with `key={mapId}` (SimRunner stays).
  Non-sea maps hide the GLSL sea floor + its scatter (Underwater.tsx) and the marker buoys / foam (Drifters.tsx; birds stay).
  Shots: `app=1&map=<id>&cam=x,y,z,lx,ly,lz` (new `CamOverride`), `hud=1` shows the HUD.
  Deviations: `MapDef` also has `bounds` (terrain mesh + collider grid area), `terrainStep`, `palette` (terrain colours); `env.underwaterFog` maps onto `uwConfig`.
  The terrain stops at `bounds`: beyond it the ocean plane shows (stubs; real maps should extend past the fog distance). The pilot soft floor
  (`seabed.clearance` 6 m) still applies, so the boat cannot dive in a shallow canal.
- **M1 done** (collision). `src/sim/collide.ts`: `Collision.sphere(p, r, out)` (terrain height field + colliders, uniform XZ grid `ColliderGrid`),
  `collideBoat(col, boat)` (10 hull points, push-out + impulse, called from `world.step` after `tow.step`), `collideGlider(col, glider)` (rider sphere
  + 2 wingtips -> `glider.hitObstacle()`, crash reason `'obstacle'`; HUD shows "Hit an obstacle"). Banks above `collision.landLevel` are walls
  (horizontal normal). Tunables in `config.collision` (restitution, friction, spin, radii, wingHalfSpan) + leva "Collision"; `debug.showColliders`
  draws wireframes (`shots` param `colliders=1`). Tests: `src/sim/__tests__/collide.test.ts` (13).
  Deviations: the boat takes only `spin` (0.15) of the contact torque (full rigid-body response spun the boat 180 deg in a head-on corner hit);
  the glider tests move the glider kinematically through `collideGlider` (plus one world-step test), not a real tow flight; the rope is not collided.
- **M5 done** (gates). `src/sim/gates.ts` `GateRun` (`world.gates`, stepped in `world.step` after collisions, reset with `world.reset`/`setMap`): ordered gates,
  only `next` counts; pass = body segment prev -> pos crosses the plane forward (yaw forward = -Z rotated by yaw) inside the w x h rect; 'fly' = glider
  (active, not crashed), 'boat' = towboat, 'dive' = either, crossing below y = 0. Own previous-position tracking (a re-activated body is re-seeded, segments > 40 m
  are ignored as teleports). Timer starts at gate 0, stops at the last; `next / running / finished / elapsed`.
  Render: `src/render/maps/Gates.tsx` (mounted in MapScenery): next = pulsing orange, passed = dim green, later = dim white (dive: dim blue).
  HUD: `GateHud` ("Gates 3/8", mm:ss.s, "FINISHED t (best b)"); `useHud` gate* fields pushed by HudUpdater; best per map in localStorage (`src/game/bestTimes.ts`, key `towline.best.<id>`).
  Gates: venice 8, amazon 8 (main river, tributary with a dive gate under the fallen trunk, main again), fjord 7. Tests: `gates.test.ts` (11: pass logic + every gate clear of colliders / ground / sane y),
  `obstacleFlight.test.ts` (2: towed glider vs a box in its path crashes with `obstacle`, 20 m higher does not).
  Review fixes: fjord bridge is galvanized grey; the map picker is a small vertical stack under the fps line (no overlap with the banner at 640 px); Amazon under-water fog density -35 %.
  Venice step cost: 600 steps at full throttle in the canal 0.05 ms/step, same as sea (the collider grid makes the 1,650 colliders free), so no colliders were removed.
