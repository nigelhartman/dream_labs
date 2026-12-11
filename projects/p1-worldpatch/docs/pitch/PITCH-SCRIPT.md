# Dream Labs: Remixing Reality · pitch script (v2, connection story)

**Story: "Look up. Dream out loud."** Dream Labs gives people a reason to look up from their phones, at the place
they are standing in and at the person next to them. Why this story: see `ANGLES.md`.

The deck is a private artifact: https://claude.ai/artifact/F4LZ1q7iWARvuqYmTFS5ZN
(the source is in `deck/project/`, and the speaker notes are in each slide's `<aside>`).
Devpost asks for **Google Slides**. To get there, use Share › Export › PowerPoint in the artifact, then
File › Import in Google Slides. You can also rebuild the 5 slides by hand. **If you embed the trailer, make the video public.**

Stage format (from EVENT.md): Fri 13:45, **3 minutes, slides/video only**, no live demo on stage.
Judges try it at the table afterwards (15:15). Judging criteria: **built for SPECS · execution · creativity · overall experience**.

Read the script out loud once with a timer. Target: **2:30**. That leaves 30 s of buffer, or room for a 20–30 s trailer clip on slide 3.

| # | Slide title | Time |
|---|---|---|
| 1 | Dream Labs: Look up. Dream out loud. | 0:00–0:15 |
| 2 | Same place, different screens. | 0:15–0:40 |
| 3 | Say it. Step into it. Share it. | 0:40–1:25 |
| 4 | Eyes, voice, body. No phone. | 1:25–1:55 |
| 5 | Closer to the place. Closer to each other. | 1:55–2:30 |

---

## Full script (~2:30)

### Slide 1 · Cover: "Look up. Dream out loud." (0:00–0:15)
> Think of the last time you stood on a street with friends. How many of you were looking at a phone?
> We built something that makes you look up. You look at the street and say, out loud:
> *"I dream of a flower park in front of this building."* Twenty seconds later you can walk into it.
> We're Dream Labs, and this is **Remixing Reality**.

### Slide 2 · The insight: "Same place, different screens." (0:15–0:40)
> Phones pull us out of the place we're in, and away from the person next to us.
> But every place holds wishes. A park instead of a car park. Snow on your street. Almost nobody says them out loud.
> On glasses you can. Your head stays up, your hands stay free, and the dream appears in the place itself, not on a screen.
> And once a dream stands in the street, people start talking about the street. And to each other.

### Slide 3 · How it feels: "Say it. Step into it. Share it." (0:40–1:25)
*(If you have device footage, play 10–15 s of it here and talk over it.)*
> You look at a spot and just speak: *"I dream of…"*. Your words show up live. No menus, no controller, no phone.
> The glasses take a photo. The dream takes about twenty seconds, and while you wait the photo floats in front of you like water.
> **Touch it and it ripples.**
> Then the photo breaks into tiles, the tiles fly into place, and your dream stands there **life-size, exactly where you looked**.
> A glowing circle on the floor marks it. Step in and you're inside the dream. Step out and reality is back.
> And then the best part: you hand the glasses to the person next to you. They step into your dream, add their own,
> and you swipe between them. We have one pair of glasses, so today friends take turns. And passing the glasses is half the fun.

### Slide 4 · Why only on SPECS: "Eyes, voice, body. No phone." (1:25–1:55)
> Under the hood it's one line: **voice → photo → Gemini edit → single-image 3D → anchored portal.**
> The SPECS camera captures the spot with your head pose. Gemini changes only what you asked for. Apple's SHARP model turns that one
> image into a 3D Gaussian splat, we prune it to a budget we measured on the device, and anchor it back at the exact pose.
> But the reason it belongs on glasses is simpler. **Your eyes are the camera. Your voice is the interface. Your body is the navigation.**
> There is nothing to hold up between you and the place, or between you and the person you're with.

### Slide 5 · Why it matters: "Closer to the place. Closer to each other." (1:55–2:30)
> That's what we care about. A dream connects you to a place, because you say what you wish it was while you're standing in it.
> And it connects you to people, because a dream is a reason to talk.
> And a dream stays a dream: it only lives inside its circle. One step out, and reality is untouched.
> Next, we want dreams to be shared between glasses and stay in the place, so a whole neighbourhood can dream its street out loud.
> Come to our table, look up, and say: *I dream of.* [ask / category]

---

## 30-second elevator version

> Dream Labs makes you look up. Wearing SPECS, you look at a place and say *"I dream of a flower park in front of this building."*
> The glasses capture the spot, AI edits the photo and turns it into a life-size 3D world,
> and about twenty seconds later the dream stands exactly where you looked, inside a glowing circle on the floor.
> Step in and you're in the dream. Step out and reality is back. Then hand the glasses to a friend and let them walk into it.
> No phone, no menus: your eyes are the camera, your voice is the interface, your body is the navigation.
> It brings people closer to the places they stand in, and closer to each other.

---

## Likely judge questions

**1. "Isn't this just an AI image generator in 3D?"**
The generator is the engine, not the point. The point is where and how it happens: outdoors or in a room, head up, out loud, in the exact
place the dream is about, with the people you're with. On a phone you would type a prompt alone and look at a rectangle.
Here you say a wish for a real place and then walk a friend into it.

**2. "You say it connects people. But only one person sees the dream?"**
Today, yes. We had one pair of SPECS for the whole team, so everything runs on one device and friends take turns: dreams stay in the
room as circles, you pass the glasses, the next person walks in, adds a dream, swipes between them. Seeing the same dream at the same time
on two pairs of glasses is the next step, and we didn't fake it. *(Team: double-check this answer against the build before you say it.)*

**3. "Twenty seconds is a long time. Isn't the wait a problem?"**
It's real: one dream takes roughly 20 s (Gemini edit, then SHARP 3D, then download). That's why the wait is designed, not hidden:
your words show live, there's a countdown with a camera cut-out, and then the photo floats in front of you as a water surface you can touch.
The tile fly-in turns the arrival into the payoff. Faster image and 3D models will shorten it, and the experience doesn't change.

**4. "What about fake reality, and a camera pointed at people?"**
Three things are already in the design. A dream is always inside a marked circle: step out and you see plain reality, so nobody mistakes it
for the real street. No video is recorded or uploaded: only one photo leaves the glasses, after you say the phrase, with a visible countdown.
And the edit is prompted to change only what you asked for. What is not solved yet: bystanders can be in that photo, the microphone streams to our server while the lens is open
to hear the phrase, the photo is processed and stored on our server and sent to Gemini, and there is no moderation. Before any public release we would blur faces, detect the phrase on the device, delete captures after the dream is built,
and add rules for who may leave dreams where. Details are in the Devpost text.

**5. "How does a Gaussian splat run on glasses?"**
Carefully. SHARP outputs a dense splat, and the server prunes it to a budget we measured on the SPECS itself:
we benchmarked frame time against splat count and overdraw, so each dream ships with as many splats as the device can draw.
Splats render natively in Lens Studio via `GaussianSplattingVisual`. Dreams fade out when you leave their circle, so you mostly
see the dream you're standing in.

**6. "It's one image. What happens when I walk around it?"**
Single-image 3D is the honest limit. It looks best from roughly where the photo was taken. That's exactly why the dream lives inside a
~2 m floor circle at the capture spot: the portal puts you where the illusion holds. Multi-view capture is a natural next step.

**7. "What runs where? Does it need a phone or a server?"**
No phone: the lens (Lens Studio 5.25, TypeScript) handles capture, pose, UI, the intro and the splat rendering, and talks to our GPU server
itself. The server runs speech (Parakeet live wake phrase, then a Whisper re-decode), the Gemini 2.5 Flash Image call (via OpenRouter),
SHARP, and splat pruning. *(Only say "the glasses have their own mobile data" if a Snap mentor confirmed it. Our tests ran on Wi-Fi.)*

---

## Placeholders to fill in before presenting
- [ ] Teammate names (in the repo we only found Nigel Hartman, MaryAnn and Nolween; the code calls the team "Waffle Vision").
- [ ] The ask on slide 5 (People's Choice vote and/or the category you entered).
- [ ] MaryAnn's hero illustration in the ring on slide 1. Optional: one lens-footage still on slide 3.
- [ ] Ask a Snap mentor: do SPECS have built-in mobile data? If yes, add "the glasses have their own connection" to slide 4's spoken text.
