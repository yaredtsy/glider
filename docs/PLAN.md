# TOWLINE — tow-glider game (design + build plan)

Working title: **Towline**. Third-person browser game, React + three.js.

You stand on the rear plate of an unmanned tow boat. Once it is going fast enough you jump, the
wings unfold, and you are towed into the air on a rope clipped to a mount above your head.
While flying you still drive the tow boat with the hand controls, and you steer the glider by
shifting your weight and legs (like the Avatar airbender's glider). Let rope out to climb
higher. Reel it in to come down. The rope behaves like a real rope: it sags, it goes slack,
it drags in the water, and on a long rope the glider swings wide when the tow boat turns.

---

## 1. Tech decisions

| Area | Choice | Why |
|---|---|---|
| Build | Vite + React 19 + TypeScript (strict) | fast dev loop |
| Rendering | three.js via `@react-three/fiber` + `@react-three/drei` | React wrapper the user asked for |
| Tuning | `leva` (React-native lil-gui equivalent) | change physics numbers live |
| UI state | `zustand` (HUD and game phase only, **never** per-frame physics) | avoids React re-renders every frame |
| Physics | **Custom TypeScript sim (no Rapier)** | see below |
| Tests | `vitest` on the pure `src/sim/**` code | physics is checked without a browser |

**Why no Rapier (this changes the brainstorm):** the game has two bodies (tow boat, glider) and
one rope, and they never collide with any geometry except the wave surface. Rapier's rope joint
is a massless maximum-distance limit: it cannot sag, it cannot drag in water, and it cannot whip.
A small custom rigid-body integrator plus a particle rope (XPBD) is less code than wiring Rapier
for this, gives a rope that actually looks and acts like rope, and keeps every number tunable.
If we add islands, ramps, or collisions later, Rapier can be added for those.

**Kept from the brainstorm:**
- One wave function shared by the CPU and the GPU, so floating follows the waves you see.
- A fixed 60 Hz physics step separate from rendering, with render interpolation.
- Physics state separate from meshes, so placeholder meshes can be swapped for glTF later.
- Lift ≈ k·v²·AoA instead of real CFD.
- A state machine for ride → jump → towed glide.

## 2. Conventions (all code must follow)

- Units: meters, seconds, kilograms, radians. World **+Y is up**. Sea level is y = 0.
- Body local axes: **forward = −Z, up = +Y, right = +X** (same as a three.js camera).
- Simulation time `world.time` is the only clock. The ocean shader's `uTime` uniform is set from
  it, never from `clock.elapsedTime`, so the CPU and GPU waves match exactly.
- No allocation in hot loops (step functions, useFrame). Use preallocated scratch vectors.
- `src/sim/**` must not import React, R3F, or any DOM API. Importing three.js math (`Vector3`,
  `Quaternion`, `Matrix3`) is fine.
- Every tunable number lives in `src/game/config.ts` and is exposed in leva. No magic numbers in
  the sim code.

## 3. Architecture

```
src/
  main.tsx, App.tsx          Canvas + HUD overlay
  game/
    config.ts                all tunables (plain mutable object; leva writes into it)
    loop.ts                  fixed-step accumulator: 60 Hz, at most 5 steps per frame, alpha for interpolation
    input.ts                 keyboard/mouse/wheel state singleton (gamepad later)
    store.ts                 zustand: phase, HUD values (pushed at ~10 Hz)
    stateMachine.ts          RIDING → LAUNCHING → TOWED → (DOCKING) | CRASHED → RIDING
  sim/                       PURE TS, unit-tested
    waves.ts                 Gerstner params + CPU displacement / height / normal / water velocity
    rigidBody.ts             6-DOF body: pos, vel, quat, angVel, mass, diagonal inertia; forces at points; prev pose
    buoyancy.ts              point-sample buoyancy + water damping
    towboat.ts               hull hydrodynamics, jet thrust vectoring
    glider.ts                aero model, control torques, fold factor
    rope.ts                  XPBD particle rope + winch, end tensions
    world.ts                 owns everything; step(dt)
  render/
    Ocean.tsx (+ oceanShader.ts, GLSL built from the same wave params)
    Environment.tsx          sky, sun, fog, lights
    TowBoatMesh.tsx, GliderMesh.tsx, RiderMesh.tsx, RopeMesh.tsx
    CameraRig.tsx            chase / tow-frame / debug orbit
  ui/
    Hud.tsx, ControlsHelp.tsx
```

Frame flow: `useFrame` (priority −1) → `loop.advance(delta)` → `world.step(1/60)` n times →
the mesh components read `body.prev*` and `body.*` and interpolate with `alpha` → render.

## 4. Subsystem specs (starting values, all tunable)

### 4.1 Waves (Gerstner)
- 4 waves, e.g. wavelengths 60 / 31 / 18 / 9 m, different directions, steepness Q summing to
  0.85 or less (no looping crests). Global `seaState` multiplier from 0 to 1.5 scales amplitude.
- `displace(x0, z0, t)` gives the displaced point. `heightAt(x, z, t)` must invert the horizontal
  displacement with 3–4 fixed-point iterations (`p ← (x,z) − horizDisp(p)`), then return the y.
- `normalAt`, plus `waterVelocityAt` (for drag relative to moving water).
- The shader gets the same params as uniform arrays and computes the analytic normal.

### 4.2 Rigid body
Semi-implicit Euler. World-space inertia = R·I_body·Rᵀ. Quaternion integration from angular
velocity, normalized every step. `addForceAtPoint(F, worldPoint)` accumulates force and torque.
Keep `prevPos` and `prevQuat` for render interpolation.

### 4.3 Tow boat (unmanned, remote-controlled — NOT a jet ski: no seat, no handlebars; the rider stands on the rear plate or flies)
- Mass 350 kg (with the winch). Hull about 3.2 × 1.2 × 0.9 m. Red, per the sketches.
- 8 buoyancy points on the hull bottom (4 × 2). Spring force per point `k·depth` (clamped),
  with k chosen for about 0.25 m draft at rest, plus vertical damping relative to water velocity.
- Hydrodynamic drag in the body frame: low forward, very high lateral (keel), medium vertical.
  Quadratic in speed.
- Planing lift: above about 8 m/s the bow lifts and wetted drag drops.
- Thrust: a stern nozzle point. Force = throttle · maxThrust (about 4500 N) along
  forward rotated by `steer · nozzleMaxAngle` (about 25°). **Only applied while the nozzle is
  under water.** Steering comes from thrust vectoring, plus a small rudder term so the boat can
  still turn slowly at idle.
- Scripted lean: a roll torque into the turn proportional to yawRate × speed (looks right).
- Target top speed is about 24 m/s (86 km/h). Acceleration should feel punchy.

### 4.4 Glider + rider (one body)
- Mass 95 kg. Span ~2.7 m open (angel-jet wing, see §4.8). Effective wing area S = 3.2 m² × fold factor × `liftBoost`
  (arcade cheat, default 1.0).
- Air-relative velocity → angle of attack α and sideslip β in the body frame.
- CL = CLα·α up to the stall (about 16°), then a soft falloff. CD = CD0 + k·CL² + stall drag.
- Lift is perpendicular to the velocity, in the plane of the body's up axis. Drag is opposite
  the velocity.
- Stability torques (q = ½ρv²): pitch stiffness toward trim α, yaw weathervane −β, damping on
  all three axes, gentle auto-level roll when there is no input (tunable, arcade).
- Controls: pitch input gives a pitch torque. Lean input (the legs) gives a roll torque plus a
  small yaw. The turn comes from bank, because tilted lift curves the path.
- Fold factor 0 (folded pack) to 1 (open). Lift, drag area, and roll authority all scale with it.
- Water contact: if the mount point goes under the wave height while sinking at more than
  6 m/s or at speed → CRASHED (splash, respawn on the boat after 2 s).

### 4.5 Rope + winch (XPBD)
- N = 32 particles. Rest length per segment = L/N. Linear density 0.06 kg/m. L ranges from
  6 to 140 m.
- The end particles are kinematic, pinned to the winch point on the boat and the top mount on
  the glider.
- Per 60 Hz step: 10 substeps. Each substep: predict (gravity, quadratic air drag, and buoyancy
  plus heavy drag when below `heightAt`), solve **one-sided** distance constraints (they resist
  stretch only, so the rope can go slack) with compliance α = 1/(EA), then update velocities.
- End tension = λ_end / h², applied to each body at its attachment point along the end segment,
  with stretch-rate damping. Cap at `maxTension`. Later this becomes a weak link: exceed it and
  the rope snaps, so you are in free flight.
- Winch: mouse wheel or Q/E changes the target length at 8 m/s paying out. Reeling in is
  limited by winch power: rate = min(8, P_max / T).
- The behaviour we want (it should come out of the physics, not be scripted): a longer rope
  gives a higher equilibrium altitude, a slower and wider swing when the boat turns, and a
  crack-the-whip speed gain on the outside of a turn. A slack rope sags into the water.

### 4.6 Game states
The **rider is the kite**: the person, wearing the wings, is the body flying on the rope.

| State | Player controls | Physics |
|---|---|---|
| RIDING | boat (arrows) | the rider is pinned to the boat plate; the rope is docked (winch → mount); the wings are packed |
| LAUNCHING (~1.1 s) | boat + glider | Space at boat speed > 11 m/s: jump impulse (+4.5 m/s up), wings unfold 0→1, pose → prone, rope live at L ≈ 8 m |
| TOWED | boat + glider + winch | full sim; the rope ends at the glider's top cable mount |
| DOCKING | — | rope reeled to its minimum with the glider near the plate, then Space lands on the plate → RIDING |
| CRASHED | none | splash, then respawn on the boat after ~2 s |

### 4.7 Controls (user-specified, fixed)
- **Glider: W/S** pitch up/down, **A/D** lean/turn left/right (the leg swing + empennage elevons). **Hands-off holds the current altitude** (W climbs, S dives, release = hold the new altitude), as far as the tow speed allows.
- **Tow boat (always): arrow keys.** **Hold ↑ to accelerate**; release and the throttle drops off so the boat slows down (drag). ↓ brakes / reverses. ←/→ steer (hold). Top speed ≈ 100 km/h.
- **Rope: Q** pay out (let rope out) / **E** reel in; the mouse wheel does the same.
- **Space** jump + deploy (on the boat), or dock (when reeled in next to the plate) · **C** camera · **R** reset · **P** pause · **`** debug panel.
- The mouse is only for looking around (right-drag orbits the camera).
- Gamepad (Phase 6): left stick = glider, right stick = boat, triggers = rope.

### 4.8 Visual direction (placeholders) — revised after the Phase 3 review
References are in `docs/refs/`: 01–04 are the user's sketches, 05–06 are the wing and armor mood images.

**Wings: sci-fi mechanical angel wings that open into a jet wing.**
- Per side there is a mechanical "bone" arm with three segments: humerus, forearm and hand. The elbow and wrist are gap joints with glowing joint rings.
- Overlapping blade-shaped "feather" plates hang off the arm: short coverts on the humerus, secondaries on the forearm, and long primaries on the hand. Each plate is thin, beveled, faceted and sharp-tipped.
- The plates are white or silver armor over gunmetal bones. A cyan energy glow sits on the plate undersides and in the gaps between plates (ref 05).
- **Packed (fold 0), the angel tuck:**
  - The humerus rises from the shoulder blades up and out, so the wing tops sit above the head.
  - The forearm and hand fold down behind the back.
  - The feathers close like a fan and hang toward the knees (refs 05 and 06).
- **Open (fold 1), the jet wing:**
  - The arm sweeps out sideways and the feathers fan out and overlap.
  - Together they make one continuous, sharp, swept jet-wing planform: a straight leading edge and a serrated, stealth-style trailing edge.
  - The span is about 2.7 m.
- **Transition:** the wings first spread upward in an "angel display", then rotate down and back into the flight plane. The feathers ripple open from the root to the tip.

**Tail: an empennage on both legs (Toothless tail-fin / airbender style).**
- Each ankle carries a small swept stabilizer of two or three plates, about 0.45 m span, angled outward with a little anhedral. It has a hinged trailing flap and a small canted vertical fin plate.
- When packed, the plates fold flat along the calves. They fan open with the wings.
- Leg lean swings the legs and their fins. The flaps deflect with pitch and roll input (elevon mixing).

**Rider:** a white armored suit over a dark undersuit (ref 06), a white helmet with a dark visor, and cyan accent lights.

**Kept from the sketches:** red grips, a red top cable mount above the head on the spine, control sticks, and the harness.

**Tow boat:** an unmanned rounded red pod hull with no seat and no handlebars, a dark rear standing plate, a winch dome with the cable exit, and a small water-jet nozzle at the stern.

## 5. Phases (each one is built, verified, and shown to the user before the next starts)

| # | Phase | Done when |
|---|---|---|
| 1 | **Foundation**: scaffold, fixed-step loop with interpolation, input, config + leva, Gerstner ocean (shared CPU/GPU), sky, fog, lighting, floating test boxes, debug orbit camera, vitest | boxes visibly ride the visible waves with no drift or jitter; tests pass; 60 fps |
| 2 | **Tow boat**: rigid body, buoyancy, hydro drag, thrust vectoring, hull mesh, chase camera, HUD speed | it drives, planes, leans into turns, and bobs naturally in waves |
| 3 | **Rider + glider model**: rider on the plate, procedural glider, fold/unfold animation (debug key), leg lean pose | unfold and fold look good from every angle |
| 4 | **Rope + winch**: XPBD rope from the winch to a test drogue/kite mass, tube render, water interaction, wheel length, tension HUD | the rope sags, goes slack, goes taut, drags in the water, and changes length smoothly |
| 5 | **Flight + launch**: glider aero, the state machine, jump/deploy, controlling the boat from the air, crash/respawn, camera modes | the full loop works: ride → jump → climb on a long rope → wide swinging turns → crash → respawn |
| 6 | **Gameplay + polish**: rope release, free flight, weak link, wake and spray particles, audio, rings/score, gamepad | it is fun |
| 7 | **Real models**: glTF swap (Meshy/Tripo from the sketches) | colliders and physics untouched |
