# Dream Labs: Remixing Reality · pitch script

The deck is a private artifact: https://claude.ai/artifact/F4LZ1q7iWARvuqYmTFS5ZN
(the source is in `deck/project/`, and the speaker notes are in each slide's `<aside>`).
Devpost asks for **Google Slides**. To get there, use Share › Export › PowerPoint in the artifact, then
File › Import in Google Slides. You can also rebuild the 5 slides by hand. **If you embed the trailer, make the video public.**

Stage format (from EVENT.md): Fri 13:45, **3 minutes, slides/video only**, no live demo on stage.
Judges try it at the table afterwards (15:15). Judging criteria: **built for SPECS · execution · creativity · overall experience**.

Read the script out loud once with a timer. Target: **2:30**. That leaves 30 s of buffer, or room for a 20–30 s trailer clip on slide 3.

---

## Full script (~2:30)

### Slide 1 · Cover (0:00–0:15)
> Look at the street outside this building. Now imagine it as a flower park.
> On SPECS you don't have to imagine it. You look at the street and say *"I dream of a flower park in front of this building"*,
> and twenty seconds later you can walk into it.
> We're Dream Labs, and this is **Remixing Reality**.

### Slide 2 · Insight (0:15–0:40)
> Every day we share photos of places with our friends.
> But the most personal thing we have about a place, *what we wish it could be*, stays in our head.
> A phone can render that dream, but only inside a rectangle. You can't stand in it, and you can't walk a friend into it.
> Dreams have a place. On glasses, a dream can stay in the place where it was spoken.

### Slide 3 · How it feels (0:40–1:25)
*(If you have device footage, play 10–15 s of it here and talk over it.)*
> You look at a spot and just speak: *"I dream of…"*. Your words show up live. There are no menus, no controller and no buttons.
> The glasses take a photo. The dream takes about twenty seconds to make, and while you wait the photo floats in front of you like water.
> **Touch it with your fingers and it ripples.** The wait becomes part of the experience.
> Then the photo breaks into tiles, the tiles fly into place, and your dream stands there **life-size, exactly where you looked**.
> A glowing circle on the floor marks it. Step in and you're inside your dream. Step out and reality comes back.
> Pinch and swipe to flip between different dreams for the same spot.

### Slide 4 · Why only on SPECS (1:25–2:00)
> Under the hood it's one line: **voice → photo → Gemini edit → single-image 3D → anchored portal.**
> Our server listens for the wake phrase live and re-decodes your sentence for accuracy.
> The SPECS camera captures the spot together with your head pose. Gemini 2.5 Flash Image changes only what you asked for and keeps the rest.
> Apple's SHARP model turns that one edited image into a 3D Gaussian splat of around 300,000 splats.
> We prune it to a splat budget we benchmarked on the device, then stream it back and anchor it at the exact pose.
> On a phone this is a picture. On SPECS your eyes are the camera, your voice is the brush, and your body is the navigation.

### Slide 5 · Vision + ask (2:00–2:30)
> In our room today, several people leave dream circles, and you walk from circle to circle to visit each other's dreams.
> That's the core idea: just like sharing a photo with friends, except **you share a dream in the place it belongs.**
> Now imagine a whole city doing that: people dreaming their street out loud, a flower park in front of Brussels town hall, standing where it would really be.
> Come to our table, look at something, and say: *I dream of.* [ask / category]

---

## 30-second elevator version

> Dream Labs lets you remix reality with your voice. Wearing SPECS, you look at a place and say *"I dream of a flower park in front of this building."*
> The glasses capture the spot, AI edits the photo and turns that single image into a life-size 3D world,
> and about twenty seconds later the dream stands exactly where you looked. A glowing portal marks it on the floor.
> Step in and you're inside the dream. Step out and you're back in reality. Leave dreams around a space and your friends can walk into them.
> We share photos of places every day. Now you can share what you dream they could be, right where it belongs.

---

## Likely judge questions

**1. "Twenty seconds is a long time. Isn't the wait a problem?"**
It's real: one dream takes roughly 20 s (Gemini edit, then SHARP 3D, then download). That's why the wait is designed, not hidden:
your words show live, there's a countdown with a camera cut-out, and then the photo floats in front of you as a water surface you can touch.
The tile fly-in turns the arrival into the payoff. Faster image and 3D models will shorten it, and the experience doesn't change.

**2. "How does a Gaussian splat run on glasses?"**
Carefully. SHARP outputs a dense splat, and the server prunes it to a budget we measured on the SPECS itself:
we benchmarked frame time against splat count and overdraw, so each dream ships with as many splats as the device can draw.
Splats render natively in Lens Studio via `GaussianSplattingVisual`. Dense dreams seen close up are still the heaviest case. Dreams fade
out when you leave their circle, so you mostly see the dream you're standing in.

**3. "It's one image. What happens when I walk around it?"**
Single-image 3D is the honest limit. It looks best from roughly where the photo was taken, and from the side you start to see the
back of it. That's exactly why the dream lives inside a ~2 m floor circle at the capture spot: the portal puts you
in the place where the illusion holds. Multi-view capture is a natural next step.

**4. "What runs where? Does it need a server?"**
Yes. The lens (Lens Studio 5.25, TypeScript) handles capture, pose, UI, the intro and the splat rendering. A GPU server runs speech
(Parakeet live wake phrase, then a Whisper re-decode), the Gemini 2.5 Flash Image call (via OpenRouter), SHARP, and splat pruning.
The lens streams the compressed splat back. No phone or controller is needed.

**5. "Is the sharing real, or is it a mock-up?"**
On one pair of glasses, it's real: dreams stay in the room as portal circles. You walk out of yours and into someone else's, and inside a
circle you can swipe between versions. Syncing dreams between different devices and keeping them across sessions is the next
step. We had one device for the whole team, so we didn't fake it. *(Team: double-check this answer against the build before you say it.)*

---

## Placeholders to fill in before presenting
- [ ] Teammate names (in the repo we only found Nigel Hartman, MaryAnn and Nolween; the code calls the team "Waffle Vision").
- [ ] The ask on slide 5 (People's Choice vote and/or the category you entered).
- [ ] MaryAnn's hero illustration in the ring on slide 1. Optional: one lens-footage still on slide 3.
