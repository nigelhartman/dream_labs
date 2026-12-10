# Workflow cheat sheet

## One-time setup (laptop)
- Lens Studio ≥ 5.25, signed in with the **SPECS account** (not Snapchat): SPECS Dev Portal > Login.
- Preferences > Plugins: enable **Core ChatTools** and **Agents Docs**.
- CLAD plugin `ls-clad`, installed for:
  - Codex / ChatGPT app (shares `~/.codex`):
    `codex plugin marketplace add https://github.com/lens-studio-devs/ls-extensions.git`
    `codex plugin add ls-clad@ls-extensions`, then check with `/plugins` and `/mcp` inside codex.
  - Claude Code: `/plugin marketplace add https://github.com/lens-studio-devs/ls-extensions.git`
    then `/plugin install ls-clad@ls-extensions`.
- Optional, fewer Codex approval prompts (OK here because everything is in git), in `~/.codex/config.toml`:
  ```
  approval_policy = "on-request"
  approvals_reviewer = "auto_review"
  ```

## Start a new project
1. `scripts/new-project.sh p2-portal` copies `projects/_template` (a SPECS base template) to `projects/p2-portal`.
   If there's no template yet: Lens Studio Home > I'm Building For: **SPECS** > Base Template >
   File > Save As > `projects/pN-slug`.
2. Open it in Lens Studio. AI Assistant > MCP > Configure Server > make sure it's running.
3. File > Show Project in Terminal > `codex` (or open that folder in ChatGPT/Codex or `claude`).
4. First prompt, e.g.: "Using the SPECS Experience Builder, make … for SPECS. Read ../../AGENTS.md first."
5. To run several projects in parallel, use one Lens Studio window per project. Each window gets its own MCP port.

## Preview (no device)
- Preview device: **SPECS 27**. Interactive Preview room: Sunlit Room / Plane.
- Mouse = hand: click = pinch, Move In Depth for distance.
- Agents can drive this themselves: CLAD `verify-preview`, `specs-preview-interaction`, `preview-inspection`.

## Device (SPECS) — Wi-Fi only, no adb
There is **no adb/CLI path**. Everything goes through Lens Studio over Wi-Fi.
1. In the SPECS phone app: pair the glasses, turn on **Developer Mode**. Same SPECS account as Lens Studio.
2. Glasses on and unlocked. Laptop on a network the glasses can reach (same Wi-Fi).
3. Lens Studio toolbar: arrow next to **Preview** > Preview Lens on Device > **Connect SPECS**.
   Success: "Send to SPECS", "Connected via WiFi", and the glasses icon turns green.
   "Cloud" connection = fallback through Snap's servers, without device settings or Lens messages/logs.
4. **Send to SPECS**. The Logger shows "The sent Lens has successfully started on SPECS".
5. Fast loop: Preferences > Send to Device > **Send On Project Save > SPECS**.
6. Logs: Lens Studio **Logger**. Perf/heat: Window > Utilities > **SPECS Monitor**.
7. Debugger: Additional Settings > **Send to SPECS for Debugging**, wait for "started", then attach the
   VS Code/Cursor JS debugger. Debug `onAwake` in Preview instead.
8. Other people's devices: publish to **Organization only** or **Beta** release channel.
9. Several team laptops share one pair of SPECS: Additional Settings > **Switch to Another SPECS** / reconnect.

## Demo video (stage is video/slides only, no live demo!)
- Record on the device (capture). Thursday 16:30 quick-start covers "capturing and sharing your demo". Go.
- Record Thursday evening already, and again Friday morning. Never leave it for the last hour.

## Git
- One repo at the root, one folder per project. That way every agent also sees the root AGENTS.md.
- Commit: `scripts/checkpoint.sh p1-slug "message"`
- History of one project: `git log --oneline -- projects/p1-slug`
- Roll one project back: `git restore --source=<sha> -- projects/p1-slug` (then checkpoint).
- Lens Studio puts the MCP token files (`.mcp.json`, `.codex/config.toml`, …) in `.gitignore`. Never commit them.

## Device push via the team hotspot (Thu 10 Dec)
1. Verify in Preview first.
2. `scripts/wifi.sh hotspot`: the Mac joins "Waffle Vision". The glasses are always on it.
3. Push: Lens Studio Preview Lens, or adb: `adb connect <glasses-ip>:7777` (IP shown in the SPECS dev options).
4. `scripts/wifi.sh event`: back to "Specs Event". `scripts/wifi.sh status` shows the current IP.

## Team git (from 2026-12-10)
- **Remote:** `github.com/nigelhartman/dream_labs`, a private repo.
- **Branches:** `main` is Nigel's. Teammates push `feature/<name>` branches. Nigel tests on the glasses and merges locally.
- **Agents:** don't push to `main` unless Nigel asks. Use `scripts/checkpoint.sh` for local commits as before.
- **Secrets:** server/device addresses and keys live in `.secrets/` and `Secrets.ts`, both gitignored. Never commit them.
