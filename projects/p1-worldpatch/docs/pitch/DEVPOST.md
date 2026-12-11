# Devpost submission draft: Dream Labs

Required by the organisers (EVENT.md, opening talk): **description, Google Slides (any embedded video must be public), repo link (private OK) or zip,
optional category.** Deadline **Fri 11 Dec 13:00**, with no extensions.
Placeholders are in `[brackets]`. Check every one before you submit.

---

**Project name:** Dream Labs: Remixing Reality

**Tagline (≤ 60 chars):** Say "I dream of…" and step into it, life-size.
*Alternatives:* "Share dreams in the place they belong." / "Remix reality with your voice."

**Short description (elevator pitch, ~200 chars):**
Look at a place on SPECS and say "I dream of…". AI turns what you see into a life-size 3D dream anchored right there.
Step into its portal, swipe between versions, and walk into your friends' dreams.

**Category (pick one, optional):** recommended **Most Grounded**: every dream is built from the exact spot you look at and anchored back onto it, life-size.
Alternative: **Brussels Bend** (the intro is a Brussels skyline with the Atomium and the town hall, and the story prompt is a flower park in front of the town hall)
if the trailer is filmed in Brussels streets. Everyone also counts for People's Choice (the Devpost vote), so share the link.

**Links:**
- Video: [YouTube link, Unlisted/Public]
- Slides: [Google Slides link, set to "Anyone with the link"]
- Repo: [GitHub repo link or zip]

---

## Inspiration
We share photos of places with our friends every day. But the most personal thing we have about a place isn't a photo. It's what we
wish that place could be: a park instead of a car park, a beach in the office, snow on our street.
Those dreams stay in our heads, or at best end up as a flat image on a screen, far from the place they're about.
The hackathon theme, *"Ceci n'est pas une Lens: bend reality"*, gave us the question: what if you could bend reality just by saying
what you dream of, and leave that dream exactly where it belongs, for your friends to walk into?

## What it does
Dream Labs is a voice-first lens for SPECS. There are no menus and no controller.
1. **Say it.** Look at a place and say *"I dream of a flower park in front of this building."* A listening panel shows your words live.
2. **Capture.** A short countdown with a round camera cut-out and a purple progress ring, then the glasses photograph the spot together with your head pose.
3. **Touch the wait.** While the dream is generated (~20 s), the photo floats in front of you as a waving, water-like surface. Touch it with your fingers and it ripples.
4. **Reality, remixed.** The photo breaks into tiles that fly into place, and the dream appears **life-size, anchored exactly where you looked**, as a 3D Gaussian splat.
5. **Step in, step out.** A glowing portal circle (~2 m) on the floor marks each dream. Step inside and the dream is there. Step out and it fades and reality returns.
6. **Swipe.** Inside a circle, pinch and swipe to flip between different dreams for the same spot.
7. **Visit.** Several people can leave dream circles around a space. Walk from circle to circle to visit each other's dreams.

A 40-second 3D intro teaches all of this without a single menu: "Dream Labs" pops out of clouds that blow away, a floating
low-poly Brussels island appears (Atomium, Grand-Place town hall tower), a little character says "I dream of a flower park in front of this building",
a portal opens and a park grows, then it shows the swipe and the visit to another person's (MaryAnn's) beach dream, and ends with "Now it's your turn."
Voice commands: "restart", "full restart", "music off / on / louder / quieter". Pinch and hold for 2 s to skip the intro.

## How we built it
- **Lens:** Lens Studio 5.25, TypeScript, on SPECS. SIK hand tracking for the pinch-swipe, fingertip ripples and the hold-to-skip.
  Splats render natively with `GaussianSplattingVisual`. Compressed `.spz` files are downloaded at runtime and loaded via `RemoteMediaModule`.
  We wrote a custom splat shader with per-dream opacity for the portal fades and swipe transitions.
- **Pipeline:** voice → photo → Gemini edit → single-image 3D → anchored portal.
  - **Speech:** the mic streams to our server. **Parakeet** spots the "I dream of…" wake phrase live, and **Whisper** (faster-whisper large-v3-turbo) re-decodes the full sentence for accuracy.
  - **Image edit:** **Gemini 2.5 Flash Image** via OpenRouter, prompted to "change only what was asked and keep everything else", so the dream still lines up with reality.
  - **3D:** **Apple SHARP** turns the single edited image into a 3D Gaussian splat (~300k splats) on a GPU server.
  - **Splat budget:** server-side pruning tuned with an **on-device benchmark** of frame time vs. splat count and overdraw, so each dream ships as dense as the glasses can draw.
  - **Anchoring:** the splat is placed in the capture camera's frame at the capture pose, so it reprojects onto the real spot. A server-side depth grid gives every photo tile its 3D target for the fly-in.
- **Intro:** procedural **MeshBuilder** geometry (low-poly Brussels skyline island, mannequin character, growing park) with one shared palette texture to keep draw calls low.
  The narration voice comes from **ElevenLabs**, timed to the animation beats.
- **Sound:** dreamy ambient music (Pixabay), ducked while you speak. Generated UI sound effects.
- **Workflow:** several AI coding agents (Claude Code, Codex) with Snap's CLAD Lens Studio tooling, working in parallel and sharing a written knowledge log.

## Challenges we ran into
- **Latency.** A dream takes ~20 s (image edit, then 3D, then download). We made the wait part of the experience: live transcript, countdown, a touchable water-surface photo, and a tile fly-in reveal.
- **Splats on glasses.** SHARP's raw output is far too dense for a mobile GPU at 90 Hz. We benchmarked frame time on the device and prune each splat to a budget on the server. Naive "keep the biggest splats" decimation removed the foreground, so we switched to image-space selection.
- **Lining up the dream with reality.** We had to get coordinate frames right (OpenCV camera frame vs. Lens Studio, flips, centimetre scale) so the splat lands exactly on the real spot.
- **Voice on glasses.** On-device speech returned empty text in our tests, so we stream audio to our own server. The SPECS mic is nearly silent while the lens plays loud audio (echo cancellation), so we duck the music while you speak and use a pinch, not your voice, to skip the narrated intro.
- **Per-frame mesh updates** (the ripple surface) cost much more on SPECS than on a laptop, so we had to keep them lean.
- **One device for the whole team**, shared over a hotspot, so every device test was batched.

## Accomplishments that we're proud of
- It works end to end **on the real SPECS**: you speak, and a life-size dream appears where you looked.
- **Zero UI.** Voice, fingers and walking are the whole interface.
- Turning a 20-second wait into a moment people enjoy (touching the ripple photo).
- A full 3D intro built procedurally in code, set in a Brussels skyline.
- Splat rendering tuned to a budget measured on the device itself.

## What we learned
- On glasses, **your body is the best navigation**: stepping into a circle beats any button.
- Waiting is a design problem, not only a performance problem.
- Single-image 3D is magical from the capture spot. Anchoring the dream to a floor portal keeps people where the illusion holds.
- Voice on wearables needs care: echo cancellation, ambient noise and wake-phrase mishearings ("dream off").
- Measure performance on the device early: the laptop preview lies about speed.

## What's next for Dream Labs
- **Shared and persistent dreams:** sync dream circles across several SPECS and keep them in the place, so friends find your dream later (not built yet).
- **City dreaming:** citizens leave dreams for their street, a park or a square, for public participation in urban planning.
- Faster generation (streaming partial splats), multi-view capture for dreams you can walk around, and dream "remixing" by friends.

## Built with
`lens-studio` · `specs` · `snap-spectacles` · `typescript` · `spectacles-interaction-kit` · `gaussian-splatting` · `apple-sharp` · `gemini` ·
`gemini-2.5-flash-image` · `openrouter` · `parakeet` · `whisper` · `faster-whisper` · `python` · `gpu` · `elevenlabs` · `meshbuilder` · `pixabay` · `clad` · `claude-code` · `codex`

## Team
Waffle Vision: Nigel Hartman (lead, development) · MaryAnn (design, illustration) · Nolween ([role]) · [team member] · [team member]

---

### Submission checklist (morning)
- [ ] Trailer uploaded and **public/unlisted**, link pasted.
- [ ] Google Slides made from the deck, **sharing: anyone with the link**, trailer embedded or linked.
- [ ] Repo link. If the repo is private, add the judges or upload a zip. **Make sure no keys are in it** (`.secrets/`, `Assets/Scripts/Secrets.ts`).
- [ ] Category selected.
- [ ] All `[placeholders]` filled in, team members added on Devpost.
- [ ] Cover image / thumbnail: MaryAnn's hero illustration, or a lens screenshot of the reveal.
- [ ] Submit by **12:30** (the hard close is 13:00).
