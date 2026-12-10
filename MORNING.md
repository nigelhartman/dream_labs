# Morning brief: Thu 10 Dec

## Getting there
- **Venue:** The EGG, **Rue Bara 175, 1070 Brussels** (a few minutes from Brussels-Midi/Zuid).
- **From Hotel Van Belle** (Chaussée de Mons 39, 1070 Anderlecht): **~18–20 min on foot** (hotel → Midi ≈ 13 min, then Rue Bara).
- **Wake up 07:30 · leave 08:25 · arrive ~08:45.** Doors 09:00 (check-in kiosk + breakfast), opening 09:30.
  Protests: roads closed from 08:00 and public transport may be disrupted, but walking is fine. A march ends near Midi around 13:30, so stay inside (lunch is provided).
  Check the route in Maps before you leave.
- **Bring:** laptop + charger (keep it plugged in; lid stays open), phone with the SPECS app, QR code from the email,
  **ID / driving licence** (if you check out the device), headphones.

## Status of the overnight work
_(filled in at the end of the night, see below)_

## First things to do at the venue
1. 10:00 team formation: pitch the idea (see the recommendation below).
2. ~10:30: open ChatGPT/Codex in `projects/_template` → `/plugins` (ls-clad) and `/mcp` (lens-studio). Takes 2 min.
3. ~11:00 device: SPECS app → Developer Mode → Lens Studio "Connect SPECS". Check: **"Connected via WiFi" (not Cloud)**.
   Then do the device checklist in `knowledge/CAPTEST-REPORT.md` (~15 min, open `projects/p0-captest`).
4. Ask the organizers: (0) **Can I work alone (team of 1)?** If yes, do I get my own SPECS? ("one pair per team") (0b) **Can a team submit more than one project?**
   (0c) Is pre-built tooling (GPU service, scripts) OK, given "built from scratch at the event"?
   Ask a mentor: (a) adb access? (b) Snap Cloud on the new SPECS account? (c) Is the venue network OK for direct Wi-Fi?
5. In Lens Studio: **Preferences → Plugins**. Allow `RemoteServiceGatewayToken` (Snap's AI gateway) if you want AI.
   I blocked it tonight: I wasn't allowed to grant it permissions myself.
6. **GPU server works** (after you unlocked the key): `ssh gpu` = RTX PRO 4000 Blackwell, 24 GB. Overnight: open text/image→3D service, see `knowledge/HOWTO-GPU-3DGEN.md`.
