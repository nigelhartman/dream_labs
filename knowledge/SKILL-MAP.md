# SKILL MAP: "I want to…" → CLAD skill / agent / MCP tool → key gotcha

CLAD 1.2.0 (`~/.codex/plugins/cache/ls-extensions/ls-clad/1.2.0/skills/<name>/SKILL.md`; Claude Code: `ls-clad:<name>`).
LS 5.25.2 rule for every snippet: import from **`InteractionKit.lspkg/…`** (`IK`, not `SIK`) and **`UIKit.lspkg/…`**,
not `SpectaclesInteractionKit.lspkg` / `SpectaclesUIKit.lspkg` (gives TS2307). See `specs-package-renames`.
Verified results in CAPTEST-REPORT.md override the CLAD text where they disagree (camera/depth/World Query in Preview).

## Setup & workflow
| I want to… | Skill / agent / MCP tool | Key gotcha |
|---|---|---|
| Start any Specs task | `lens-studio-router` → `specs-project-init` | Start the agent **in the project folder** after LS opened it. Otherwise there are no MCP tools |
| Plan a full experience | `specs-plan-experience` → `specs-build-experience` / agent `specs-experience-builder` | Heavy. For probes/prototypes, skip it and write the TS directly |
| Quick one-script prototype | `specs-prototype-builder` | No physics/multiplayer/AI. Use the full build for those |
| Find a package before coding | `specs-package-catalog`, `ensure-package-installed` | Take APIs + model strings from the *installed* package docs, not memory |
| Fix "SIK not found"/old names | `specs-package-renames` | IK/UIKit/SyncKit 4.0.0. `LSTween` and `Leaderboard` aren't published for 5.25 |
| Build the scene (objects, materials, scripts) | `scene-construction`, MCP `VirtualScene apply` | One `VirtualScene apply` can create mesh+material+objects. Assets with no path land in `Assets/` root |
| Run Editor API code | `editor-api`, MCP `ExecuteEditorCode`; agent `editor-api-specialist` for 2+ calls | Pass CLAD actions by absolute `path`, don't paste them inline |
| Write behavior scripts in parallel | agent `script-author` | It doesn't attach scripts. A `.ts` no ScriptComponent uses never runs |
| Recompile + read logs | MCP `RecompileTypeScriptTool`, `RunAndCollectLogsTool`; `lens-log-analysis` | Filter on your own prefix. `adb … Address already in use` spam is harmless |
| Set the Preview device | MCP `PreviewPanelTool setConfig` | Set **both** the hidden Headless Preview and `index:0`: SPECS 27 (stereo) + Interactive room |
| Screenshot / verify a running Lens | `verify-preview`, `preview-inspection`, MCP `CapturePanelScreenshotTool` | `outputPath` into a missing folder "succeeds" but writes nothing. Use inline |
| Drive pinch/drag in Preview | `specs-preview-interaction`, MCP `PreviewInteractTool` | First call installs AiPreviewAgent+Leaf and shows a **modal Trust dialog**. A human must click it, or everything times out |
| Automated tests | agent `live-lens-tester`, `specs-leaf-*` | Leaf plugin must be trusted in Plugin Manager |
| Debug a runtime bug | `lens-debug` + `specs-debug`, `lens-js-debugger` | When MCP calls time out, first look for a modal dialog in LS |
| Recover a dead LS | `ls-studio-recover` | One LS window = one project = one MCP port |

## Interaction & UI
| I want to… | Skill / agent / MCP tool | Key gotcha |
|---|---|---|
| Grab/move/tap a 3D object | `specs-interaction-recipes` (Interactable + InteractableManipulation) | Subscribe in `OnStartEvent`, not `onAwake`. One Interactable + collider per object |
| Swipe / throw / pinch-pull gesture | `specs-interaction-recipes` building blocks | Accumulate max displacement while pinching, classify on release. Raw GestureModule doesn't fire in Preview |
| Buttons, panels, sliders | `specs-build-ui` (UIKit) | Events `onTriggerUp/Down`. Space tappables ≥ 1.5× width apart |
| Text input | `specs-keyboard` | AR keyboard via TextInputSystem |
| Icons / fonts | `icon-selector` (MCP `IconSelector`), `font-selector` | — |
| Phone as controller | (MobileInteractor in IK; Mobile Kit) | Device + phone only. Status unverified |

## World & sensing
| I want to… | Skill / agent / MCP tool | Key gotcha |
|---|---|---|
| Place things on floor/table/wall | `specs-world-query` (SurfacePlacement pkg or WorldQueryModule) | `start()` the session. `null` hit = normal. Semantic class needs Experimental. **Preview DOES hit** (verified) |
| Persist content in the room | `specs-spatial-anchors` (AnchorModule, LS 5.25+) | Show content only while tracked |
| Location-locked AR at a venue | `specs-custom-locations` | Scans are public once published (unverified) |
| GPS / heading | `specs-location` | Preview = fixed London stub (51.51, −0.12) |
| Camera frames for CV/AI | `specs-camera` | Not in `onAwake`. `Default_Color` in the editor, `Right_Color`/`Left_Color` on device. Preview gives 1392×1590 @30 fps (verified) |
| Depth / 3D point from pixel | `specs-depth` (`DepthCache.ts`) | Device needs Experimental API **saved** in `.esproj` (`grep -A3 lensDescriptors`). Preview fires frames (verified) |
| 2D photo → 3D spatial image | `specs-spatial-image` | SpatialImage package |

## Physics & game feel
| I want to… | Skill / agent / MCP tool | Key gotcha |
|---|---|---|
| Gravity / 120 Hz / speed limits | `physics` → `actions/set-root-world-settings.ts` | The default root WorldSettingsAsset is read-only. Editor simRate = Hz/30 |
| Bullet time | `physics` (`slowDownTime`) | A separate `WorldComponent` world ignores hands + world mesh |
| Projectiles that don't tunnel | `physics` gotchas | No CCD. Colliders ≥ 10 cm, damping 0, VelocityChange force mode |
| Balls bounce off real surfaces | `physics` Pattern 9 + `specs-world-query` | World mesh is empty until the camera moves. Spawning thick box colliders at hit points is more robust |
| Hands hit objects | `specs-interaction-recipes` + `physics` | IK 4.0 has no built-in hand colliders (found none). Follow `HandInputData` joints with a collider, set velocity yourself |
| Runtime meshes | `mesh-builder-scripting` | — |
| Generate a 3D prop | `build-mesh` (SPECS text-to-3D / MeshBuilder / Blender voxel), MCP `GenerateFast3DAssets` | Fast3D timed out at 61 s in our test (LS was wedged). Re-test |
| Generate a 3D prop / photo→edit→splat on our own GPU | HOWTO-GPU-3DGEN.md (`ssh -N -L 8188:127.0.0.1:8188 gpu`, `POST /text-to-3d`, `/patch`) | ~17 s per textured 10k-face GLB or per edited 150k-splat patch. GLB comes in at 2 cm → scale ×10–25. One job at a time |
| Generate a texture/image | `build-image`, MCP `GenerateTexture` | Import failed in our test ("Immutable to Mutable"). Re-test on a healthy LS |
| SFX / music | `build-sfx`, `build-music` | Local + instant (0.07 s), WAV → `Assets/GeneratedSFX/` |
| Play spatial audio / mic | `specs-audio` | LowLatency mode for game SFX (unverified choice) |
| Shaders / VFX | `shader-graph`, `vfx-graph`, `materials` | Use `SimplePBRMaterialPreset` for colors. Black = invisible on SPECS |

## Network, AI, multiplayer
| I want to… | Skill / agent / MCP tool | Key gotcha |
|---|---|---|
| Call OpenAI/Gemini/Snap3D | `specs-ai-remote-service` (RSG) → HOWTO-AI.md | Tokens from the LS login. Exactly one credentials component. Never call in `onAwake` |
| Voice → text | `specs-asr` | Device-only in practice. Bad at keyword commands |
| Realtime voice assistant | `specs-ai-remote-service` `actions/wire-realtime-assistants.ts` | Device-only. Answer every function call |
| Plain HTTP / download media | `specs-internet` | Preview device must be SPECS (otherwise a 404 / Lens stops) |
| WebSocket to my server | `specs-websocket` | `wss://` only for publishing (`ws://` = Experimental). `binaryType='blob'`. Device mostly |
| Backend, leaderboard, persistence | `specs-snap-cloud` → HOWTO-SNAPCLOUD.md | **Alpha: apply for access.** Sign in first, RLS policies, heartbeat 2500 |
| Colocated multiplayer | `specs-sync-kit` + agent `specs-sync-kit-validator`; MCP `ConnectedLensMonitorTool` | Content under `Colocated World/EnableOnReady`. Non-owner writes dropped. Visible Preview panes only |
| Test multiplayer with 1 device | `specs-sync-kit` §11 + same Session ID in LS & Specs app | Join from Specs first (mapping), then LS |
| Remote multiplayer | `specs-snap-cloud` (`SnapCloudConnected`) | SyncKit is colocated-only on SPECS |
| Native C++ module | `specs-ndk` → HOWTO-NDK.md | SDK not installed (337 MB). `getFrameRGBA` = test gradient, not camera. Preview needs a separate `.dylib` |
| Stream/record the Lens | `NDKCapture` package (via `ensure-package-installed`) | Don't scaffold your own NDK module for this |

## Perf, ship, demo
| I want to… | Skill / agent / MCP tool | Key gotcha |
|---|---|---|
| Perf trace from Preview | `specs-capture-perf-trace` → `perfetto-trace-analysis` | Visible panels only. Output dir must exist. A 0-byte trace = failed |
| Find what's slow / fix it | `specs-lens-perf-attribution` → `specs-lens-perf-optimize` (agents `perf-attribution-runner`, `perf-fix-applicator`) | Real heat/battery only on device (SPECS Monitor) |
| Fewer draw calls | `specs-optimize-lens-mesh` | Needs MCP |
| Migrate an old Spectacles project | `specs-27-migration`, agent `specs-project-migrator` | VoiceML→ASR, RemoteReferenceAsset→Supabase |
| Update packages | `update-lens-packages` | — |
| Publish / submit | `specs-publish` (exclusive route) | Experimental API → can't publish to a wider audience |
| Record a demo video | Preview `recordVideo(ms)` (Editor API), `specs-publish` preview-video refs | The audio is the Mac mic. Add sound in post |
| Evaluate/score the Lens | `lens-evaluation` | — |
