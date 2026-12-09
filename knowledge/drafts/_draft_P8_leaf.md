# P8 — Smallest end-to-end LEAF test (LS 5.25.2, SPECS 27, preview) — PASSED

**Result:** scenario `p8_button_press` PASSED in Preview, about 1.3 s per run. The whole probe took about 6 minutes of wall time.

**Files**
- `projects/p0-captest/Assets/Scripts/Probes/ProbeButton.ts`: in onAwake it adds a box collider (size 1) and an IK `Interactable`. In OnStartEvent it binds `onTriggerEnd`, which increments `static pressCount` and prints `[PROBE leaf] PRESSED count=N`.
- `.../Probes/P8ButtonPressScenario.ts`: the scenario. It extends `Scenario`, waits `sleep(500)`, finds the button with `findInteractableByName("P8_Button", undefined, true)`, triggers it with `new DefaultLeafInteractor().trigger(btn)`, waits `sleep(300)`, then checks `expect(ProbeButton.pressCount).toBe(before+1)`.
- `.../Probes/LeafIndex.ts`: `@scenariosIndex static scenariosIndex: ScenarioMetadata[] = [{id:"p8_button_press", typename: P8ButtonPressScenario.getTypeName() as ScenarioMetadata["typename"]}]`.
- Imports: Leaf uses `Leaf.lspkg/...` paths and calls IK as `InteractionKit.lspkg/...`. The paths in the skill reference were correct. The source can be read under `Cache/TypeScript/Src/Packages/Leaf.lspkg`.

**Scene** (one VirtualScene apply):
- `P8_Button` is under `Probes` at local (0,0,-60), scale 6, with RenderMeshVisual (`CapTestBox.mesh` + `ProbeCyan.mat`) and a ScriptComponent running ProbeButton.ts.
- A new root object `LeafIndex` has a ScriptComponent running LeafIndex.ts.

**Steps that worked**
1. Write the 3 files.
2. RecompileTypeScriptTool: succeeded on the first try, with no compile errors.
3. VirtualScene apply.
4. Recompile, then RunAndCollectLogsTool (untilText "button ready"). The log showed `Register scenario: p8_button_press`.
5. PreviewPanelTool resume index 0, then refresh index 0 with waitForReady.
6. list_leaf_scenarios(onDevice:false) returned `p8_button_press`.
7. run_leaf_scenario(onDevice:false, `__leaf__timeout_secs:"60"`) returned `{"status":"succeeded","target":"preview"}`.
8. ExecuteEditorCode `project.save()` returned "saved".

**Log lines (verbatim, all tagged [Preview 1])**
- `[DefaultLeafScenarioManager] [  0.000s]RUNS: p8_button_press with args: []`
- `[PROBE leaf] scenario start count=0`
- `[PROBE leaf] PRESSED count=1`
- `[DefaultLeafScenarioManager] [  1.344s]PASSED: p8_button_press`
- `[LeafPlugin][PluginViewModel] ✅ Scenario p8_button_press completed successfully.`

**Why list_leaf_scenarios timed out**
The LEAF bridge talks to the visible primary panel "Preview 1", not the MCP Headless Preview. `listPreviews` showed Preview 1 with `inputType:"Preview is Paused"`. The MCP call reached `leaf_plugin_bridge` (visible in the analytics log) but got no reply. It still timed out after the LeafIndex existed. Resuming and refreshing Preview 1 fixed it straight away.

**Gotchas**
- RunAndCollectLogsTool uses the Headless Preview, so its success says nothing about the LEAF target panel.
- Each scenario run resets the lens, so a static counter starts at 0 each run. Assert on the change anyway.
- DefaultLeafInteractor triggers the Interactable directly, so this test does not check whether a user can reach the button. Use `createIKInteractor()` for that.
- No new GuiPermission prompts appeared. The only earlier ones were LEAF Plugin at 23:15 and RemoteServiceGatewayToken at 00:00.
- The RemoteServiceGateway object was not touched and is still disabled.
