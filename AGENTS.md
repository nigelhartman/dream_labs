# SPECS Hack Brussels '26 — shared agent workspace

Read this first, whatever agent you are (Codex/ChatGPT, Claude Code, Cursor).
Several agents work in this folder in parallel, each on its own project. They share
what they learn through `knowledge/`. **That shared memory is the point of this
folder. Keep it accurate.**

## Layout

```
AGENTS.md            ← this file (CLAUDE.md just imports it)
knowledge/
  LEARNINGS.md       ← problem → cause → fix log. READ before work, APPEND after every fix.
  CAPABILITIES.md    ← what works in Lens Studio Preview vs. needs the real SPECS
  WORKFLOW.md        ← connect / send to device / debug / record demo / git
  EVENT.md           ← schedule, judging, prizes, deadlines, logistics
  IDEAS.md           ← idea pool and status of each project
  PROMPTS.md         ← ready-made prompts: kick-off, new idea, device round, perf, demo video, Devpost
  BRIEFING-NOTES.md  ← unverified prep research (Nigel's taste, Sling Puffs lessons)
  CAPTEST-REPORT.md  ← simulator capability test results + device checklist
projects/
  p1-<slug>/         ← one Lens Studio project per folder (has its own .esproj)
  p2-<slug>/ ...
scripts/
  checkpoint.sh      ← commit one project safely: scripts/checkpoint.sh p1-foo "msg"
  new-project.sh     ← copy the base template to projects/pN-<slug>
```

## Rules for every agent

1. **Before starting**, read `knowledge/LEARNINGS.md` and `knowledge/CAPABILITIES.md`.
   Search LEARNINGS for your error message before debugging it yourself.
2. **Stay in your project folder.** Only edit `projects/<your-project>/` and append to
   `knowledge/*`. Never touch another agent's project.
3. **Use CLAD.** This is a Lens Studio project for **SPECS**. Use the `ls-clad` plugin's
   skills and agents (start with `lens-studio-router`; for one-shot builds the
   `specs-experience-builder` agent). Talk to Lens Studio through the `lens-studio` MCP
   server. If it isn't connected: Lens Studio must be open on *this* project with
   AI Assistant > MCP > Configure Server running, and the agent started inside the
   project folder (that folder holds `.codex/config.toml` / `.mcp.json`). Each Lens Studio window has its own
   port, and the port can change after a restart.
4. **Commit early, commit often.** After every working step:
   `scripts/checkpoint.sh <project> "<what works now>"`. It commits **only** that project's
   path plus `knowledge/`, so parallel agents don't commit each other's half-done work.
   Never `git add -A` at the root. Never rewrite history (`reset --hard`, `push -f`, rebase)
   unless the human asks. To undo, use `git restore --source=<sha> -- projects/<p>`.
5. **Write to shared memory.** When you hit a problem and fix it, or learn something
   non-obvious (an API quirk, a Preview-vs-device difference, a CLAD skill that worked well
   or badly), append an entry to `knowledge/LEARNINGS.md` using the template there, and
   commit it. When you confirm a capability works or doesn't in Preview or on the device,
   update the table in `knowledge/CAPABILITIES.md`. Keep entries short. Fix wrong entries
   instead of adding contradicting ones.
6. **Verify, don't assume.** After changes: recompile TypeScript, check the Logger for errors,
   screenshot the Preview (CLAD `verify-preview`). Say clearly what you verified in
   Preview, and what still has to be checked on the device.
7. **The device is shared and scarce** (one pair of SPECS per team). Batch device tests. Write down
   exactly what to check on the device, so the human can do it in one go.
   **How to push to the SPECS (team rule):**
   - The glasses sit on the team phone hotspot **"Waffle Vision"**. Pushing only works there.
   - Test thoroughly in the Lens Studio Preview first.
   - Then run `scripts/wifi.sh hotspot` to switch the Mac to the hotspot (password in `.secrets/hotspot.env`; ask Nigel).
   - Push with Preview Lens / Send to SPECS for Debugging, or adb, and check.
   - Then run **`scripts/wifi.sh event`** right away, so the hotspot is only used for pushing.
   - Never switch Wi-Fi while something is downloading or calling the GPU server: wait until it's finished.
8. **Performance matters on glasses**: 90 Hz, mobile chips, thermal limits. Prefer few draw
   calls, low-poly meshes, small textures. Avoid per-frame allocations.
9. **Lens size**: ≤ 25 MB to publish, ≤ 200 MB when sending for testing.

## Hard deadline

Submissions close **Fri 11 Dec 13:00** on Devpost. No extensions. Stage = slides/video only,
so the demo video must be recorded on the device **before** that. See `knowledge/EVENT.md`.
