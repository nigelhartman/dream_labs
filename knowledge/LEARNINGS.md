# Learnings: problem → cause → fix

Shared memory for all agents. **Search here before debugging. Append after every fix.**
Newest entries at the bottom. Tag each one so it's easy to grep: `[setup] [mcp] [clad] [preview]
[device] [sik] [uikit] [camera] [depth] [asr] [ai] [perf] [git] [send] [video]`.

Template:

```
### YYYY-MM-DD HH:MM [tags] Short title
- **Symptom:** exact error text / what you saw
- **Cause:**
- **Fix:** exact steps / code
- **Source:** project pN / docs URL / mentor
```

---

### 2026-12-09 [setup][mcp] Agent doesn't see the lens-studio MCP server
- **Symptom:** `/mcp` doesn't list lens-studio, or `ECONNREFUSED http://localhost:5004x`.
- **Cause:** The agent started before Lens Studio, or outside the project folder, or Lens Studio restarted and the port changed.
- **Fix:** Open the project in Lens Studio first. Then AI Assistant > AI Model Context Protocol (MCP) > Configure Server: check "Server running". After that, start the agent from the *project* folder (File > Show Project in Terminal). In Codex, trust the folder: it reads `.codex/config.toml` only in trusted folders. If it still fails, use Copy MCP Config and reconnect. Enable Core ChatTools + Agents Docs in Preferences > Plugins if you see only a few tools.
- **Source:** docs.lensstudio.com/build-with-ai/clad/troubleshooting/troubleshoot-lens-studio-mcp

### 2026-12-09 [preview][sik] Interaction Kit stops the Lens / fetch returns 404 in Preview
- **Cause:** The Preview device isn't set to SPECS.
- **Fix:** Preview device menu (glasses icon) > **SPECS 27**, or Device Override > SPECS. Pick an Interactive Preview room (Sunlit Room / Plane).
- **Source:** docs.lensstudio.com/get-started/connect-and-test/preview-lenses-for-specs

### 2026-12-09 [preview] Dark/black content invisible in Preview
- **Cause:** The display simulation makes black transparent, the way the additive waveguide display shows it. This is real on the device too.
- **Fix:** Design with bright, saturated colors; black = invisible on SPECS. To check the content as authored, turn off "Simulate Device Display" for a moment.

### 2026-12-09 [sik] SIK event listeners never fire
- **Cause:** The listener subscribes in `onAwake` before SIK is initialized.
- **Fix:** Bind SIK / HandInputData / GestureModule subscriptions inside `OnStartEvent`. (CLAD skill `specs-interaction-recipes`.)

### 2026-12-09 [send][device] Logs/messages missing on venue Wi-Fi
- **Cause:** If the network blocks device-to-device traffic, Lens Studio falls back to a **Cloud** connection, which carries no device settings or Lens messages.
- **Fix:** Check the connection type in the Preview menu ("Connected via WiFi" = direct). If it's Cloud, ask the organizers/mentors which network allows direct connections. Don't use a phone hotspot: the organizers asked not to.

### 2026-12-09 23:05 [setup][mcp][clad] Lens Studio auto-writes agent files; MCP tools need an agent *started in the project folder*
- **Symptom:** A Claude/Codex session started earlier (or in the repo root) has no `lens-studio` tools.
- **Cause:** MCP is configured per project: LS writes `.mcp.json`, `.codex/config.toml`, `.cursor/mcp.json`, `.vscode/mcp.json` and `.claude/settings.local.json` (all gitignored, they hold the token), plus AGENTS.md/CLAUDE.md, when the project opens and the server runs.
- **Fix:** Start the agent inside `projects/<p>/` after Lens Studio has opened that project. Headless option that works: `cd projects/<p> && claude -p "..." --mcp-config .mcp.json --allowedTools "mcp__lens-studio__*" ToolSearch Skill Read Write Edit`. That gives 40 LS tools: scene-graphql, VirtualScene, ExecuteEditorCode, PreviewInteractTool, InjectPreviewGesture, CapturePanelScreenshotTool, RunAndCollectLogsTool, GenerateFast3DAssets, GenerateTexture, LEAF tools, …
- **Note:** The project's auto-generated AGENTS.md forbids raw curl/HTTP calls to the MCP server. Always use the MCP tools.
- **Source:** p0-captest

### 2026-12-09 23:05 [setup] Opening another project replaced the current one in the same Lens Studio window
- **Symptom:** `open -a "Lens Studio" other.esproj` switched the existing window to the other project. The MCP server stayed on the same port (50040).
- **Fix/Implication:** One Lens Studio window = one active project = one MCP endpoint. To run several projects in parallel, find out how to open a second LS instance (untested). Until then: one agent per active project, or several agents on *different files* of the same project.
- **Source:** p0-captest

### 2026-12-09 23:05 [setup] Save As dialog navigation
- Lens Studio "Save As" saves the project as a folder named after the project (`projects/_template/_template.esproj`). Use `scripts/new-project.sh pN-slug` instead of Save As for new projects. It copies the template without caches/tokens and commits.
