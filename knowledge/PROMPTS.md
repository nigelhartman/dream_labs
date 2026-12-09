# Prompt pack for agents (Codex/ChatGPT or Claude Code)

Before any prompt: Lens Studio has the project open; MCP server running; agent started **inside** `projects/<p>/`.
If tools time out → check the Lens Studio window for a modal dialog first (see LEARNINGS).

## 0. Kick-off (paste first in every new agent)
```
Read ../../AGENTS.md, ../../knowledge/LEARNINGS.md, ../../knowledge/CAPABILITIES.md and
../../knowledge/BRIEFING-NOTES.md. This is a Lens Studio 5.25 project for SPECS. Use the ls-clad skills
and the lens-studio MCP tools. Imports use InteractionKit.lspkg / UIKit.lspkg (not Spectacles*).
Work in small verified steps: write TS → RecompileTypeScriptTool → VirtualScene apply →
RunAndCollectLogsTool (8 s) → screenshot. After each working step run
../../scripts/checkpoint.sh <this-folder> "<what works>". Append every fixed problem to LEARNINGS.md.
Tell me what you verified in Preview and what I must check on the device.
```

## 1. New project from an idea
```
Using the SPECS Experience Builder, build a first playable slice of: <IDEA in 3 sentences>.
Target award: <Hands-On / Grounded / Convincing / Impossible / Brussels Bend>.
The one 30-second wow moment is: <...>. Build only that moment first, with:
- bright saturated colors (additive display: black = invisible)
- sound + visual feedback on every interaction
- big targets, placed at chest-to-eye height, ~0.6–1.5 m away
- a mouse fallback AND an auto-playing DEMO MODE (toggle), so it can be tested and filmed in Preview
Don't add menus, scores or settings yet.
```

## 2. Idea-specific starters (Nigel's direction: physical, fast, real room)
- **Deflector / Bend Keeper:** "Balls fly from points on the real walls (World Query hit points) toward the user and curve
  in impossible arcs. The user's hand carries a glowing blade/paddle collider that deflects them onto targets stuck to
  real walls. Physics under its own WorldComponent; projectile damping 0."
- **Bullet Time:** "When the user ducks (camera height drops > 20 cm from the calibrated standing height) or makes a fist,
  physics slows to 0.2× via WorldSettingsAsset slowDownTime and the audio pitches down; it snaps back after 3 s."
- **Fake weight (pseudo-haptics):** "Grabbable objects have a mass value. While grabbed, the object follows the hand with
  lag proportional to mass (critically damped spring), with a sag under gravity and a wobble on release. A feather vs.
  a cannonball must FEEL different with bare hands."
- **Manneken Pis Fountain Fight (Brussels Bend):** "Pinch-and-aim water arcs (particle stream with gravity) that splash
  and leave puddles on real surfaces (World Query); hit targets on real walls; Brussels comic-strip style."
- **X-Ray Wall (fake-convincing):** "Swipe a palm over a real wall (World Query vertical surface) to open a bright glowing
  'x-ray' window revealing animated pipes/ghosts/the 'room behind', aligned to the wall plane and depth-occluded."

## 3. Device round (when the SPECS is free)
```
The SPECS is connected (Connected via WiFi). Push this project to the device
(try RunAndCollectLogsTool with previewName "Specs"; otherwise tell me to press Send to SPECS),
collect logs for 30 s while I test, then list: errors, perf warnings, and what behaved differently from Preview.
Update CAPABILITIES.md and LEARNINGS.md.
```

## 4. Performance pass
```
Run the specs-lens-perf-optimize workflow on this project: find the biggest frame-time costs (draw calls, triangles,
per-frame allocations, physics bodies) and fix the top 3 without changing gameplay. Report before/after numbers.
```

## 5. Demo video
```
Add/verify DEMO MODE that plays the full wow flow in 45–60 s without input. Then record the Preview panel
(Editor API recordVideo) for 60 s into ../../recordings/<project>-demo-<time>.mp4. Real-device capture is the
better final version; this one is the backup.
```

## 6. Devpost submission skeleton (fill Friday ≤ 12:30)
- **Name:** … — one line: "the world does something it shouldn't: …"
- **Inspiration:** Ceci n'est pas une Lens → which bend, why only possible on glasses
- **What it does:** the 30-second moment, then the loop
- **How we built it:** Lens Studio 5.25, SIK/UIKit, World Query/Depth/…, CLAD agents + shared learnings repo
- **Challenges / What we learned / What's next**
- **Category:** podium + <one category>
- **Video:** 60–90 s, first 5 s = the wow moment
