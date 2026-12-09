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
