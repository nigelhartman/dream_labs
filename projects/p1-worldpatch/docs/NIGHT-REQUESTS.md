# Night polish: everything Stefano asked for (12-11, ~03:50-04:20)

Working rules
- Autonomous: user asleep, approval given. Document steps. Push ONLY to fork https://github.com/stefanomax/dream_labs
  (branch `night-polish`), never to nigelhartman/dream_labs.
- Use CLAD skills + LEAF to iterate/test. Save Lens Studio project after every step (save-project-safe.ts).
- Budget: 2 h (+1 h buffer). Laptop: Latitude 5410, i5, no dGPU, slow. Don't generate heavy things locally,
  no GB downloads, keep disk use < 5-10 GB. Light local Python is OK.
- Lens size < 20 MB ideal, 24.5 MB max. Perf: > 43 fps on device, p95 < 20 ms, no frame > 40 ms.
- Priority: animated splat + other visuals FIRST, audio last. Present plan in .txt first (done: NIGHT-PLAN.txt).

Context
- Specs glasses, SPECS Hack Brussels. Theme "Ceci n'est pas une Lens" (Magritte; bend reality).
  Prizes incl. Hands-On, Most Convincing, Brussels Bend. Judging: built for Specs (hands-free, spatial, real room),
  execution (works on device, polished), creativity, experience (compelling, usable, memorable).
- Must be polished, optimised, fun, visually impressive.
- Mockup (not for Specs, shows steps): Figma Make "Dream Environment App": 01 Imagine (voice "I dream of") ->
  02 voice captured -> 03 capture -> 04 dreaming (tap floating visitors, progress %) -> 05 dream is here
  (save & share) -> 06 dream captured / dream again. Lime accent on dark glass.

Feature requests
1. Procedural shader for the portal around users.
2. Animations for all 6 steps (incl. 4.5), GPU, cheap, polished. Mix of 2D comic/hand-drawn outline
   (Despelote-like boil) and 3D particles.
3. Waiting image (step 4) interactive: users play with it while it's generating.
4. Splat interactive (optimised). Colour animation moving under the hand over the splat.
5. Splat more beautifully animated (ml-sharp splat).
6. Ending: splat becomes a MINIATURE DIORAMA (like the intro island) in front of the user = "dream saved"
   confirmation. (Earlier idea: fly into an orb.)
7. Voice tutorial: 3 sentences, one call to action ("Welcome, here you can imagine worlds by dreaming.
   What are you dreaming of? Tell me by using the sentence 'I dream of'"). Suggest MaryAnn's real voice.
8. Voice orb: floating orb that spatially represents the narrator voice, moves/pulses with it, angelic hum.
9. One-time voice tweak of the generated dream; then clearly say to share; audiovisual completion feedback.
10. 3 ambient beds chosen from the prompt: nature, city, busy bar.
11. Keep the diorama intro (user likes it).
