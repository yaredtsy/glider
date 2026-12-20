# DIVE MODE: plan

Goal: the rider can dive from flight into the water and keep moving under it like a small submarine.
The wings fold forward into a water-cutting shape. Later the rider breaches back out into flight.

This file is the source of truth for the feature. Each stage below is small, ships on its own, and
leaves the game playable. A stage is done only when its "done when" line is met and the tests pass.

---

## 1. Why the wing must change shape (the numbers)

Water is about 850 times denser than air (1025 vs 1.2 kg/m^3).

| | air, 25 m/s | water, 8 m/s |
|---|---|---|
| dynamic pressure q = 1/2 rho v^2 | 375 Pa | 32.8 kPa (87x) |
| force on the full open wing (S = 3.6 m^2, CL 0.5) | 675 N (0.7 g) | 59 kN (63 g) |

So the open wing cannot stay open under water. It would make 60 g of lift and tear the rider apart.
Under water the rider needs about 1/90 of the flying wing area for the same control force.

The two hand sets (primaries) are about 0.04 m^2 each. Both together at 8 m/s and CL 0.3:
1/2 * 1025 * 64 * 0.08 * 0.3 = 790 N, about 0.85 g. That is the right size for steering.
**So under water only the wing tips work, as dive planes. Everything else folds into a hull.**

Drag decides how far a dive carries. A prone, streamlined body has a frontal area of about 0.12 m^2
and Cd of about 0.3. At 8 m/s that is 1.2 kN, a deceleration of about 12 m/s^2. Without thrust or the
rope pulling, a dive coasts for 1 to 2 seconds. That is a gameplay decision (see section 4).

Water entry: the slam load scales with rho v^2 times the area that hits first. A sharp wedge ahead
of the head spreads the entry over time and cuts the peak load. This is why the wings make a prow.

## 2. The dive shape (DIVE keyframe)

**Revision 4 (user sketch `docs/refs/07-dive-front-sketch.png`, front view from the head; this is
the current target).** Seen head-on, each wing is a three-segment bracket around the body, made of
straight lines:

- Humerus: from near the spine, just above the back, up and outward to the upper corner.
- Forearm: from the upper corner down and outward to the widest corner, at about back level.
- Hand: from the widest corner down and inward to a tip below the belly.
- Gaps stay open at the top centre (between the two humerus roots) and under the belly (between
  the two hand tips).
- Measured from the sketch (torso width = 1 unit, about 0.45 m): root 0.07 out and 0.18 above the
  back; upper corner 0.68 out and 0.54 above the back; widest corner 1.09 out at back level; tip
  0.58 out and 0.2 to 0.35 below the belly. The total span is about 2.2 torso widths.
- The bone frame sits at the face, angled a little forward so the corners lead. The corners and
  armored bone edges cut the water. The plates trail aft from each bone along the body, making an
  open six-facet hull, like a cage.

**Revision 3 (superseded by revision 4).** The wings wrap the WHOLE
body, not only the head. Like an eagle stoop, the bent wing joints are the front-most points and cut
the water, and the rest of each wing folds back along the body:

- Shoulder -> humerus runs forward and up. The **elbow knuckles sit just ahead of and beside the
  helmet**: they are the cutwater, with the armored fairing as the edge.
- Elbow -> forearm runs back and down along the flank. Wrist near the hips. Hand runs back along the
  thighs.
- Feathers point aft and roll down (second plate hinge, along each plate's length) so they make the
  hull's top and flanks from shoulders to thighs, overlapping front-over-back like hull plating.
- The hands no longer meet ahead of the head. The primaries at the rear can act as stern planes.

**Revision 2 (user direction, after the first shots).** The shape is an eagle stoop that covers the
rider, not a roof above him:

- The wings **bend down and wrap around the body**, like an eagle diving. From the front, the cover
  is an inverted V (or a trapezoid) over and around the torso, reaching down past the flanks.
- The **wing leading edges are the water armor**. They run as long straight armored lines from a
  sharp point ahead of the helmet back along both sides. The water hits the edges first.
- **Straight jet lines, no curves.** Flat facets with hard edges, like a stealth jet's chines. The
  feather plates line up so their edges make long straight lines.
- **Gaps between the parts are fine, even wanted.** It reads as a skeleton: bones and plates with
  cyan glow showing through the gaps, not a sealed shell.
- Body (Claude's defaults, the user can change them): the arms tuck back along the sides under the
  cover, the legs come together, the head stays level, and the cable mount and spine plate drop down
  under the cover.

- **A mechanical transformation, Transformers style.** The dive change happens in distinct phases
  (hands lock into the prow, forearms rotate into the wrap, plates rotate flat and slide into place,
  tail closes and the mount retracts). Each part turns on a visible joint, never passes through
  another part, and snap-locks at the end of its travel.
- **A machine that belongs in water, with reasons.** Plates overlap like hull plating or fish
  scales, so each forward plate lies over the one behind it and no edge faces the flow. The front has
  sharp edges, the sides are straight chines, and the hull narrows toward a thin stern fin. The cyan
  gaps read as water channels. Short aft-pointing glow strips can hint at hydrojets without deciding
  propulsion.

The original revision-1 description below still holds for the parts that work (prow from the top,
aft-pointing plates, primaries as small dive planes, stern fin), except that the shell no longer
floats above the head as a flat roof.


The wing goes through a pose like the angel DISPLAY (rising up and forward), then wraps forward:

- **Humerus**: rotates up and forward from the shoulder blades, over the shoulders.
- **Forearm**: runs forward along the outside of the head and upper arms, angled inward.
- **Hand**: the two hands meet ahead of the helmet and form a pointed V prow (the cutwater).
- **Feathers**: coverts and secondaries close flat and overlap like scales into a smooth shell
  over the head, shoulders and upper back. They point aft so the shell has no edges facing the flow.
- **Primaries**: stay a little open at the prow, as two small swept canard fins. These are the dive
  planes (section 1). Later they deflect with W/S and A/D.
- **Tail (empennage)**: legs together, the ankle plates close into a single fish-like stern fin
  (a vertical fin plus small stern planes).

The silhouette from the side should read as a torpedo: pointed prow, smooth shell, thin stern.

Implementation rule: `dive` is a new 0..1 value, separate from `fold`. The joint rotations are
`slerp(foldPose(fold), divePose, ease(dive))`, with the same shoulder/elbow/wrist stagger as the fold.
Feather and tail angles blend the same way. `dive = 0` must give exactly today's poses, so nothing
that exists now changes.

## Status

- Stage 0 done. Stage 1 APPROVED by the user at commit 330e923 (stage 1e, the front-sketch bracket
  pose). Known visual debts, to fix later in stage 2 or 6, not blockers: the plates trail as a
  fringe rather than flat facets, there is no under facet, the plates hang as a curtain at dive 0.5,
  and the tucked arms show from below.

- Stage 2 done (boat dives, ballast, planes, soft floor; see `towboat.test`/`boatDive.test`).
- Stage 3 done (physics only, `riderDive.test.ts`, 127 tests). Delivered: the medium blends from air to water over a 0.3 m band
  (`config.glider.underwater`), sampled at the dive planes (0.35 m below the centre) for the wing forces and at three hull points for
  hull drag (Cd 0.3 x 0.12 m2 forward, cross-flow 1.0 x 0.6 m2) and buoyancy (1.03 x weight); the wing area and the torque authority
  follow the dive pose (3.6 x 1.4 m2 -> 0.08 m2); angular damping in water is capped (`dampMax`) because rho scaling would be unstable at
  60 Hz. A folded rider (dive > 0.85) skips the planing skim, the splashdown latch and the crash tests; an open wing is unchanged
  except a new wipeout (sink > 6 m/s with the dive on). Auto-fold: while the boat is under water (`boat.deep > 0.05`) the rider
  folds when the time to contact < dive.time + 0.7 s or the centre is lower than 4 m. Reopen: folded, centre > 1 m above the water,
  climbing, boat within 1 m of the surface. Breach: with the boat near the surface the pilot layer runs the altitude hold toward a high
  target at up to 5 m/s climb (the dive planes jump the rider out). The altitude hold and the S-flare stand down while dived. The
  soft wet rope is off for a folded rider once the boat is below 9 m/s.
  Known issues: the folded rider hydroplanes at the surface (about 0.4 m) until the breach pilot kicks it out, a stable but odd
  look; a breach at full boat throttle would load the rope more (the test eases the throttle to 0.4 while surfacing); the underwater
  rider settles about at the boat depth (it can go a little deeper than the boat's soft floor); the water current is not subtracted
  from the hull relative velocity (sea state 0.2 only so far).

## Decisions (user, 2026-12-20)

**The tow boat dives too.** When the rider goes under water, the boat goes under with him and keeps
towing on the rope. Controls:

- Boat speed moves off the arrows to a held modifier key (the user said Ctrl; see the note below).
- ArrowDown dives the boat. ArrowUp climbs it toward the surface. On the surface, ArrowUp does
  nothing and only ArrowDown works (it starts a dive). Left/Right still steer.

Note on Ctrl: in a browser, Ctrl+W closes the tab and pages cannot block it, and W is the glider's
pitch key. So the throttle key is a single binding in `controls.ts`, default **Shift**, and the user
can switch it to Ctrl.

Claude's assumptions for the questions the user left open:

- **Dive start:** the rider follows the boat. When the boat is under water and the rope pulls the
  glider toward the surface, the wings fold to the dive pose automatically, timed so the fold is done
  before contact. A manual key (stage 4) can also fold them early.
- **Crash rule:** hitting the water at speed with the wings still open is a crash (the 60 g number).
  A level, slow splashdown still floats, as today.
- **Depth:** a soft floor. Past `maxDepth` the boat's pilot layer pitches up and the hull's buoyancy
  pushes back. There is no hard wall.

**How the boat can dive (physics).** The hull displaces about 1.7 m^3, roughly 17 kN of buoyancy
against 3.4 kN of weight. No plausible dive plane beats 14 kN of extra buoyancy at towing speeds. So
the boat gets **ballast tanks**, like a submarine: ArrowDown floods them toward neutral buoyancy, and
small bow/stern dive planes pitch it down. ArrowUp blows the tanks and pitches up. Under water the
hull drag is about 10 times higher, so with 3 kN of thrust the boat tops out near 6 m/s. That is
realistic, and at 6 m/s the open wing would still take about 33 kN, so the fold is mandatory.

## 3. Stages (revised after the decisions; supersedes the table below for stages 2 onward)

| # | Stage | Done when |
|---|---|---|
| 2 | **Boat dives**: control remap (throttle key, arrows = dive/climb), ballast tanks (flood/blow, tunable rates), dive planes, under-water hull drag and buoyancy, thrust under water, soft depth floor, surfacing. Glider untouched; rider stays on the plate (riding) for this stage | tests: the boat submerges on Down, holds depth, surfaces on Up, Up does nothing on the surface, top speed under water about 6 m/s |
| 3 | **Rider under water**: medium-aware glider forces (rho by depth per point), dive-pose wing area, the auto-fold rule, the crash rule, rope under water | the full loop in a test: towed flight, boat dives, rider folds and follows, boat surfaces, rider breaches and reopens |
| 4 | Game states, camera under water, manual fold key, HUD (depth, ballast) | playable |
| 5 | Polish: the stage 1 visual debts, transition curtain | looks right |
| 6 | Water FX: bubbles, under-water fog and light, entry splash | looks right |

## 3a. Original stage table (kept for history)

| # | Stage | Touches | Done when |
|---|---|---|---|
| 0 | **Preview tool**: `preview.html` renders the rider rig alone at given fold / pose / dive / lean from fixed cameras. `npm run shots` saves PNGs headless | new files only | shots render the current open and packed poses correctly |
| 1 | **Dive pose (visual only)**: `keyDive` joint keyframe, per-set feather dive angles, tail dive pose, `dive` in `RiderState` + `diveOverride` in the debug panel | gliderKinematics, gliderModel, empennageModel, rider, config, DebugPanel | the user approves the shots; dive = 0 is pixel-identical to before; all old tests pass |
| 2 | **Transition**: open -> dive -> open animation with stagger and a brief "display" beat; a debug key toggles it while flying | rider, gliderKinematics | the transition looks good from every camera |
| 3 | **Medium-aware forces**: per contact point, rho comes from depth below `heightAt`; a `diveWingFactor` (like `effectiveWingFactor`) gives the wing area in the dive pose; hull drag and buoyancy for the submerged body | glider (physics layer only) | unit tests: the force numbers in section 1 come out of the sim within 20 % |
| 4 | **Game logic**: a `SUBMERGED` state, entry and exit rules, controls under water, camera under water | stateMachine, glider, CameraRig | the full loop works: fly -> dive in -> steer under water -> come up |
| 5 | **Breach**: exit at speed back into flight, wings reopen | stateMachine, rider | breach -> flight without a pop or a crash |
| 6 | **Water FX**: entry splash, bubble trail, underwater fog and light | render only | looks right |

Stage 3 follows the rule from the mechanics review: new effects are real forces from a visible part
(the dive planes, the shell, the water). No invisible helper forces on the centre of mass. Helpers go
in the pilot layer and move control surfaces.

## 4. Open decisions (the user decides before stage 4)

1. **What moves the rider under water?**
   a. Nothing: momentum only, a short 1-2 s dive (skill: entry speed and angle).
   b. The rope: the boat keeps towing, the rider flies under water like a paravane. Physical, but
      at 20 m/s boat speed the drag is about 7 kN, near `maxTension` (8 kN). Boat must slow down.
   c. Energy thrust from the cyan glow (sci-fi), limited by a meter.
2. **How does a dive start?** A key (e.g. hold S + Space), or automatically when the glider enters
   the water steep and fast enough with the wings already in the dive pose.
3. **Crash rules**: entering with wings open at speed should be a crash (the 60 g number). Entering
   in the dive pose at a shallow angle is a skip, not a dive?
4. **Max depth and time**: a soft floor (buoyancy pushes you up) or a hard limit.

## 5. Process

- Branch `dive-mode`. One commit per stage.
- Every visual stage ends with `npm run shots`, and the PNGs go to the user before moving on.
- `npm test` and `npx tsc -b` must pass at the end of every stage (known failure at the start of this
  work: the responsiveness snatch test, peak 4873 N vs limit 4800 N; it is not part of this feature).
