# HOWTO: Multiplayer (SyncKit) + physics for fast action games

CLAD skills: `specs-sync-kit` (+ agent `ls-clad:specs-sync-kit-validator`), `physics`, `specs-world-query`,
`specs-interaction-recipes`. SyncKit API names below were checked against an installed SpectaclesSyncKit copy
(`~/Projects/Pokar`). 4.0 import paths are marked (unverified). Versions for LS 5.25: **IK 4.0.0 / SyncKit 4.0.0 / UIKit 4.0.0**.

## Part A: Multiplayer
### Colocated vs. remote: what exists
| Mode | Tech | Notes |
|---|---|---|
| **Colocated** (same room, shared coordinate frame) | **SyncKit** (Connected Lenses) | The only Connected Lens mode on SPECS. Specs-to-Specs only (no phone joiners). Colocation maps the room on device. |
| **Remote** (different places) | **Snap Cloud**: `SnapCloudConnected` package (2–4 players, room code, per-player origin) or Realtime Broadcast | SyncKit has no remote mode on SPECS. Alpha access needed, see HOWTO-SNAPCLOUD.md |
| Asymmetric (glasses + web/phone screen) | Snap Cloud Broadcast or your own `wss://` server | Easy to demo with one device |

### One device per team: how to test
1. **Two+ Preview panels = two users** (verified pattern in the skill, not yet by us). Window → General → Preview,
   same device (SPECS 27) + same **Interactive** room on each. Agents: `PreviewPanelTool openPreview` (hidden
   Headless previews **do not** join sessions), then pass `previewName: "Preview 2"` to every preview tool.
2. **Device + Preview in one session**: set the same `Session ID` (UUID; "Randomize Session ID" on the Connected
   Lens Module) in LS and in the Specs app → Developer Settings → **Skip Session Selection**. **Join from Specs first**
   (it does the mapping), then LS joins. Docs: this enables "testing Multiplayer Lenses using a single Specs device".
3. **Borrow a second team's device for 10 min** for the real colocation test (push the Lens to each device
   separately, keep the other asleep), or use multiple computers with the same Session ID.
4. Watch the truth in **Window → Utilities → Connected Lens Monitor** (agents: `ConnectedLensMonitorTool`
   start→wait→snapshot). Never trust the acting pane's own logs.
5. Preview quirks (don't fix them in code): wrong/both host after a refresh (sticky session → refresh all panes together or
   randomize the Session ID); server time is per-pane; "Host requires authentication" warning = expected mock.
   **Any script/scene edit reloads all Previews and drops them out of the session.** Rejoin each pane via the start menu.

### Setup rules (apply right after dropping the SyncKit prefab)
- Project Settings → Platform = Specs (`.esproj` targetPlatform Spectacles). Camera: Device Tracking = **World**.
- Wait for TS compile **before** dragging the prefab in (otherwise it corrupts the script links).
- Disable the prefab's `Examples` subtree. Keep `startMode = START_MENU` (MULTIPLAYER only as a temporary debug knob).
- **All synced content under `SyncKit / Colocated World / EnableOnReady`.** Location-synced spawns are parented there.
- After building: spawn the `ls-clad:specs-sync-kit-validator` agent (read-only structural check).

### Minimal synced score + hit event (pattern; take exact imports from the installed SyncKit docs)
```ts
import { SyncEntity } from "SyncKit.lspkg/Core/SyncEntity";             // (unverified 4.0 path)
import { StorageProperty } from "SyncKit.lspkg/Core/StorageProperty";   // (unverified 4.0 path)
import { SessionController } from "SyncKit.lspkg/Core/SessionController";

@component
export class Score extends BaseScriptComponent {
  @input label: Text;
  private score = StorageProperty.manualInt("score", 0);
  private entity: SyncEntity;

  onAwake() {
    // claimOwnership=true: one owner writes; others route deltas to it
    this.entity = new SyncEntity(this, null, true);
    this.entity.addStorageProperty(this.score);
    this.score.onAnyChange.add((v: number) => (this.label.text = "" + v)); // repaint on EVERY device
    this.entity.onEventReceived.add("addPoints", (msg: any) => {
      if (this.entity.doIOwnStore()) this.score.setPendingValue(this.score.currentOrPendingValue + msg.data.n);
    });
    this.createEvent("OnStartEvent").bind(() => this.entity.notifyOnReady(() => print("score entity ready")));
  }

  addPoints(n: number) { this.entity.sendEvent("addPoints", { n }); } // also delivered to self, synchronously
}
```
Key rules: a **non-owner write is silently dropped**. Late joiners get properties, **never past events**.
Event payload limit is **1024 bytes** (larger ones are dropped silently). `isHost()` returns `null` before election.
Sessions end on device suspend and rejoin as a **new connectionId**. Per-player data is keyed by `userId`. No cross-session persistence (use Snap Cloud).

### Shared physics across devices
One authority (owner of a claim-on-create game-state entity) runs live physics. Everyone else sets bodies to
`dynamic=false` and follows a **~10 Hz compact snapshot string** (positions only). The authority writes the phase
("falling"/"settled"). On authority leave, a survivor re-claims and switches to dynamic from the last snapshot.
For fast games: simulate the ball **locally on the shooter's device**, sync only spawn + hit/score events.

## Part B: Physics essentials
Units are **cm**, gravity `(0,-980,0)` cm/s², default 60 Hz. Types without a namespace (`BodyComponent`, `ColliderComponent`,
`WorldComponent`); APIs with one (`Physics.ForceMode`, `Physics.createGlobalProbe`).
- **Root world settings**: the default asset is **read-only** (writes no-op). Assign a real `WorldSettingsAsset`:
  `ExecuteEditorCode { path: "<physics skill>/actions/set-root-world-settings.ts", args: { gravity:[0,-490,0], simulationRate:120 } }`
  Then at runtime `Physics.getRootWorldSettings()`. Editor-side `simulationRate` is stored as Hz/30 (1–8). The action converts it.
- **⚠️ Custom `WorldComponent` worlds are isolated**: bodies in them ignore **SIK/IK hands, the world mesh and root probes**,
  and they don't inherit Ground-Is-Zero. (This contradicts the Sling Puffs tip "put game physics in its own WorldComponent".
  That's fine *only* if nothing needs to hit hands or real surfaces.) For hand/room interaction, stay in the **root world**.
- **Bullet time**: `slowDownTime` (smooth) / `slowDownStep` on the WorldSettingsAsset (default 1.0; 5 = 5× slower).
  ```ts
  const ws = Physics.getRootWorldSettings();   // null if nothing was assigned → run the action first
  if (ws) ws.slowDownTime = ducking ? 5 : 1;   // runtime write: (unverified) whether it applies live
  ```
  Fallback that surely works: a separate `WorldComponent` for "slow-mo projectiles" with `slowDownTime=5` (it then won't collide with hands/room).
- **No CCD**: colliders < 10 cm + high speed → tunneling. Fixes: `simulationRate` 120/240, `absoluteSpeedLimit`,
  slightly oversized *sphere* on the fast object. Static floors/walls need ≥ 20 cm thickness.
- Launch: `body.addForce(dir.uniformScale(800), Physics.ForceMode.VelocityChange)` (mass-independent). `damping` = per-frame
  decay: use **0** for projectiles. `Matter` combines multiplicatively, so set bounciness on **both** surfaces.
- Collision events fire only if one side is **dynamic**. Triggers: `intangible=true` + `onOverlapEnter`.
- `debugDrawEnabled = true` while authoring. One body/collider per SceneObject (compound = children colliders).

### Real-room colliders
**A) World Query → spawn collider planes (most robust, verified to hit in Preview):**
```ts
// verified pattern: projects/p0-captest/Assets/Scripts/CapTests/CapTestWorldQuery.ts
const wq = require("LensStudio:WorldQueryModule") as WorldQueryModule;
const opts = HitTestSessionOptions.create(); opts.filter = true;   // set options BEFORE creating the session
const session = wq.createHitTestSessionWithOptions(opts);
session.start();                                                    // no start() → no hits
const cam = WorldCameraFinderProvider.getInstance().getTransform(); // InteractionKit.lspkg/Providers/CameraProvider/…
const rayStart = cam.getWorldPosition(), rayEnd = rayStart.add(cam.back.uniformScale(1000)); // camera looks along `back`
session.hitTest(rayStart, rayEnd, (hit: WorldQueryHitTestResult) => {
  if (!hit) return;                                   // null is normal (outside the depth FOV)
  const so = global.scene.createSceneObject("Surface");
  so.getTransform().setWorldPosition(hit.position);
  so.getTransform().setWorldRotation(quat.lookAt(hit.normal, vec3.up())); // fallback for floors: fixed forward
  const c = so.createComponent("Physics.ColliderComponent") as ColliderComponent;
  const box = Shape.createBoxShape(); box.size = new vec3(200, 200, 20); c.shape = box; // thick slab
});
```
Results come at ~1 Hz (low rate). Semantic class (floor/table) needs **Experimental API** (Preview returned class=0).
CLAD says "Preview returns no World Query hits". **That's outdated**: we got hits against Sunlit Room on LS 5.25. Create the colliders once per surface, not per frame.
`slowDownTime`/`slowDownStep` exist on `Physics.WorldSettingsAsset` in StudioLib.d.ts (verified as declared).
**B) World mesh collider** (`ColliderComponent` with a mesh shape + `skin` on the World Mesh). Empty until the camera has moved
(Preview: `MovePreviewCamera`, wait for `WorldRenderObjectProvider.faceCount > 0`). Hollow → fast balls tunnel. Availability/setup on SPECS 27: (unverified).
**C) Ground-Is-Zero** is on by default at y=0. On SPECS, y=0 is probably *not* the real floor (unverified). Disable it and use A.

### Hand colliders (IK 4.0 has no built-in physics hand colliders that we found)
```ts
import { HandInputData } from "InteractionKit.lspkg/Providers/HandInputData/HandInputData";
// in OnStartEvent (NOT onAwake):
const hand = HandInputData.getInstance().getHand("right");
const paddle = this.paddleObj; // has a ColliderComponent (sphere r≈4 cm) or a Body with dynamic=false
let prev = vec3.zero();
this.createEvent("UpdateEvent").bind(() => {
  if (!hand.isTracked()) return;
  const p = hand.indexTip.position;          // use hand.wrist for motion, fingertips only for containment
  paddle.getTransform().setWorldPosition(p);
  this.handVel = p.sub(prev).uniformScale(1 / getDeltaTime()); prev = p;
});
// on ball.onCollisionEnter / an overlap with the paddle: ball.velocity = this.handVel.uniformScale(1.2)  (set velocity yourself; a teleported static collider transfers no momentum)
```
Preview has no real hands: add a mouse/tap fallback plus a **self-playing demo mode** (also for the video).
IK interactor events (Interactable/Manipulation) work in Preview. Raw `GestureModule`/hand tracking doesn't.

### Fast-action checklist
120 Hz sim · projectiles damping 0 · ≥ 10 cm colliders or speed limits · root world for hand/room hits ·
bright saturated colors (black = invisible) · ≤ ~100 dynamic bodies · keep sessions < 5 min (heat/battery, unverified).

## Time / risk (2-day hack)
| Task | Time | Risk |
|---|---|---|
| Physics core loop (launch, hit, score) in Preview | 1–3 h | low |
| World Query surface colliders | 1–2 h | low-medium (device tuning) |
| Hand-paddle collisions | 1–2 h | medium (device only) |
| Bullet time (slowDownTime) | 0.5–1 h | medium (runtime write unverified) |
| SyncKit 2-pane score + events | 2–4 h | medium |
| Real colocated test on 2 devices | +1–2 h | **high** (needs a borrowed device + mapping) |
| Remote multiplayer via Snap Cloud | 3–5 h | high (alpha access) |
