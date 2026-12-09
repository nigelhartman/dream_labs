# HOWTO: AI on SPECS via Remote Service Gateway (RSG)

LS 5.25.2 · RSG package v4.0.0 · CLAD skill `specs-ai-remote-service` (+ `specs-asr`, `specs-camera`).
Sources: CLAD 1.2.0 skills, RSG source installed in `~/Projects/Pokar` (older RSG copy, same API),
developers.snap.com RSG page. "(unverified)" = not yet tested by us.

## TL;DR
- **No API keys of your own.** RSG proxies OpenAI / Gemini / Imagen / Lyria / DeepSeek / Snap3D. You get
  tokens from your signed-in Lens Studio account (Window → Remote Service Gateway Token → Generate).
- Docs say "The APIs are only available on Spectacles." Our capability test saw HTTP working in Preview, and
  chat over HTTP *probably* works in Preview with a signed-in LS (unverified, test 6 never ran).
  **Realtime voice (OpenAI Realtime / Gemini Live) + mic: test on device only.**
- OpenAI chat has **no streaming** through RSG. A full reply arrives at once.
- Camera/mic/location + internet means the **Transparent Permission** prompt on device (allowed, publishable).
  Experimental API = **not publishable** (fine for a hack demo).

## Install (5–10 min)
1. Asset Library → Spectacles → **Remote Service Gateway** (v4.0.0, asset id `6t4hhnuVFexlUIGORHNqEJ`).
   Agent: `/ensure-package-installed RemoteServiceGateway`. The 5.25 name is `RemoteServiceGateway` (no spaces).
2. The install drops a `RemoteServiceGatewayExamples` prefab into the scene. Disable or delete it once you've read it.
3. Credentials: keep **exactly one** `RemoteServiceGatewayCredentials` component in the scene, above all caller scripts.
   Agent path (ExecuteEditorCode, absolute paths into the CLAD skill dir):
   - `actions/bootstrap-requirements.ts` → `REQUIREMENTS_READY` | `DUPLICATE_CREDENTIALS` | `ACTION_REQUIRED`
   - `actions/generate-and-assign-tokens.ts` → `TOKENS_ASSIGNED` (then SAVE the project) or
     `ACTION_REQUIRED reason:not_signed_in` (sign in via the LS profile menu, then re-run).
   - Fallback for humans: Window → Remote Service Gateway Token → Generate → paste the Snap/OpenAI/Google tokens into the component → save.
4. **Never commit tokens.** They sit in the scene file. Check `git diff` before you push. Docs say tokens don't
   expire, but CLAD says "tokens expire; on auth errors regenerate". If you get a 401, regenerate.
   Revoking a token breaks every Lens that uses it.

## Imports (installed-package paths)
```ts
import { OpenAI } from "RemoteServiceGateway.lspkg/HostedExternal/OpenAI";
import { Gemini } from "RemoteServiceGateway.lspkg/HostedExternal/Gemini";
import { GeminiTypes } from "RemoteServiceGateway.lspkg/HostedExternal/GeminiTypes";
import { Snap3D } from "RemoteServiceGateway.lspkg/HostedSnap/Snap3D";
import { Snap3DTypes } from "RemoteServiceGateway.lspkg/HostedSnap/Snap3DTypes";
// also: HostedExternal/Imagen, Lyria; HostedSnap/Deepseek; Helpers/MicrophoneRecorder, DynamicAudioOutput
```
Static methods: `OpenAI.chatCompletions / imagesGenerate / imagesEdit / speech / createRealtimeSession`,
`Gemini.models / liveConnect`, `Snap3D.submit / getStatus / submitAndGetStatus / submitImageTo3D`.
**Take model strings from the installed examples** (`HostedExternal/Examples/*.ts`), never from memory.
The examples use `gpt-4.1-nano`, `gemini-2.0-flash` (docs: `gemini-2.5-flash-lite`), `gpt-4o-mini-tts`, `dall-e-2`.

## Minimal chat call (OpenAI)
```ts
import { OpenAI } from "RemoteServiceGateway.lspkg/HostedExternal/OpenAI";

@component
export class AskAI extends BaseScriptComponent {
  @input textOut: Text;

  onAwake() {
    // RULE: never call RSG in onAwake. The credentials component must have woken up first.
    this.createEvent("OnStartEvent").bind(() => this.ask("Name one fun fact about Brussels."));
  }

  async ask(q: string) {
    this.textOut.text = "Thinking…";
    try {
      const r = await OpenAI.chatCompletions({
        model: "gpt-4.1-nano",
        messages: [
          { role: "system", content: "Answer in one short sentence." },
          { role: "user", content: q },
        ],
        temperature: 0.7,
      });
      this.textOut.text = r.choices?.[0]?.message?.content ?? "(empty)";
    } catch (e) {
      this.textOut.text = "AI error: " + e; // show it, people need to see why the demo stalled
    }
  }
}
```
Function calling works too: pass `tools` + `tool_choice:"auto"`, then read `message.tool_calls[0].function.arguments`
(JSON string). See `ExampleOAICalls.doFunctionCalling`. Useful for "voice → game action".

## Gemini text call
```ts
const res = await Gemini.models({
  model: "gemini-2.0-flash", type: "generateContent",
  body: { contents: [{ role: "user", parts: [{ text: prompt }] }] },
} as GeminiTypes.Models.GenerateContentRequest);
const text = res.candidates?.[0]?.content?.parts?.[0]?.text;
```
Vision: add an image part (base64 JPEG from a camera frame via `Base64.encodeTextureAsync`). Pattern:
`specs-camera` + `specs-depth` (`DepthCache.ts` maps returned pixels back to 3D).

## TTS (OpenAI speech → AudioTrackAsset)
```ts
const track = await OpenAI.speech({ model: "gpt-4o-mini-tts", input: "Goal!", voice: "coral",
  instructions: "excited stadium announcer" });
const aud = this.sceneObject.createComponent("AudioComponent"); aud.audioTrack = track; aud.play(1);
```

## Image gen
`OpenAI.imagesGenerate({model:"dall-e-2", prompt, n:1, size:"512x512"})` returns `data[0].url` or `b64_json`.
For a URL: `InternetModule.performHttpRequest` → `RemoteMediaModule.loadResourceAsImageTexture`.
For b64: `Base64.decodeTextureAsync`. Set it on a **cloned** Image material. Imagen = `HostedExternal/Imagen`.

## Snap3D text-to-3D (runtime)
```ts
Snap3D.submitAndGetStatus({ prompt: "a red rubber duck", format: "glb", refine: true, use_vertex_color: false })
  .then(res => res.event.add(([stage, data]) => {
    if (stage === "image") { /* Snap3DTypes.TextureAssetData: preview image, show it early */ }
    else if (stage === "base_mesh") { /* Snap3DTypes.GltfAssetData: first mesh, show it */ }
    else if (stage === "refined_mesh") { /* better mesh: swap in */ }
    else if (stage === "failed") { print("Snap3D failed " + JSON.stringify(data)); }
  }));
```
- **Gotcha (crashes the editor):** never instantiate the GLTF with a `null`/`undefined` material. Always pass a real `Material` (`@input`).
- Time: **tens of seconds** per object (CLAD). Show the staged status. Spawn about 1 m ahead, slightly above eye level.
- Build time instead of runtime? Use the `/build-mesh` skill (SPECS text-to-3D → GLB in Assets). Note: our capture test had `GenerateFast3DAssets` time out at 61 s (LS was wedged). Re-test it.

## Realtime voice (OpenAI Realtime / Gemini Live)
- Start from `HostedExternal/Examples/ExampleOAIRealtime.ts` / `ExampleGeminiLive.ts`. Wire with
  `actions/wire-realtime-assistants.ts` (args: credentials object name, `"Websocket requirements"`,
  `"MicrophoneRecorder"`, `"DynamicAudioOutput"`, assistant object name).
- The Gemini Live model is fixed (docs: `models/gemini-2.0-flash-live-preview-04-09`). Use what the installed example uses.
- Rules: one session at a time. Register listeners once per session. Stream the mic only after session-ready.
  Barge-in = clear queued audio. **Answer every function call**, or the conversation stalls. Close the session + stop the mic on end.
- **Device only.** "Editor preview will lie" for mic/realtime. Budget a device slot for it.

## ASR (speech → text, on-device streaming, needs internet)
```ts
private asr = require("LensStudio:AsrModule");
// call from OnStartEvent, not onAwake
const o = AsrModule.AsrTranscriptionOptions.create();
o.mode = AsrModule.AsrMode.HighAccuracy;           // Balanced | HighSpeed
o.silenceUntilTerminationMs = 1000;
o.onTranscriptionUpdateEvent.add(e => { if (e.isFinal && e.text.trim()) this.ask(e.text); });
o.onTranscriptionErrorEvent.add(code => print("ASR err " + code)); // InternalError | Unauthenticated | NoInternet
this.asr.startTranscribing(o);   // stop: await this.asr.stopTranscribing()
```
- Good for dictation → LLM. **Bad for voice commands/keywords** (partials churn, short words get misrecognized). Use pinch/button as the trigger. Hold-to-talk UX.
- Preview: our test got no transcript (`AsrTranscriberLancelot update is null`). Treat ASR as **device-only**.
- CLAD note: "Accessing ASR disables camera frame access (use Extended Permissions for both)" (unverified on 5.25).

## Permissions (read before mixing camera + AI)
| Combo | Result on device | Publishable? |
|---|---|---|
| RSG/Internet only | works | yes |
| Internet + Camera / Mic(ASR) / Location | **Transparent Permission** prompt at launch, LED blinks while capturing | yes |
| SyncKit + ASR without InternetModule | not eligible | add `InternetModule` and it's fine |
| Anything + Experimental API (depth, `ws://`, semantic WorldQuery) | works on your device | **no** (watermark on captures) |
- **Extended Permissions** = a user toggle in the Spectacles phone app. It skips the prompts. Turn it on for the demo device.
- Preview does **not** enforce any of this. Our capture test ran camera + internet + location + mic in one Preview Lens. The device behavior is the open item on the CAPTEST device checklist.

## Preview vs device
| Feature | Preview | Device |
|---|---|---|
| Chat / Gemini text / image / TTS (HTTP) | probably works if signed in + tokens set (unverified) | yes |
| Snap3D | probably (unverified) | yes |
| Realtime voice, mic streaming | no / unreliable | **yes** |
| ASR | no transcript observed | yes |
| Camera frames for vision | yes, 1392×1590 simulated room (verified) | yes, other resolution |
In the editor, RSG examples bind `TapEvent` instead of pinch (`global.deviceInfoSystem.isEditor()`).

## Latency expectations (all unverified, measure with `Date.now()` logs)
- Chat `gpt-4.1-nano` / `gemini-flash`, short answer: ~1–3 s. No streaming, so show "Thinking…".
- TTS: ~1–3 s before the audio starts. Image gen 512²: ~5–15 s. Snap3D: tens of seconds (base mesh first).
- Realtime voice: sub-second turn-taking once connected; connect + session-ready takes ~1–3 s.
- ASR final: about `silenceUntilTerminationMs` (1 s) after you stop talking.
→ For a **fast action game**, keep AI off the hot path: pre-generate content (Snap3D/TTS at round start) or use it for between-round commentary only.

## Time / risk (2-day hack)
| Task | Time | Risk |
|---|---|---|
| Install RSG + tokens + one chat call in Preview | 20–40 min | low (needs LS sign-in; a modal dialog may block MCP) |
| ASR → LLM → TTS loop | 1–2 h | medium (device-only testing) |
| Realtime voice assistant from the example | 2–3 h | medium-high (device-only, cleanup bugs) |
| Snap3D runtime object spawn | 1–2 h | medium (latency, material crash gotcha) |
| Camera frame → Gemini vision | 2–3 h | medium (permissions on device) |

## Debug checklist
401/"Unauthenticated" → regenerate the tokens, save. "model not found" → report the model + RSG version, don't cycle model IDs.
Nothing happens → the call ran in `onAwake`, or a duplicate credentials component exists. Silent on device → check the
Transparent Permission prompt and Wi-Fi. Log every realtime transition (pressed/connected/ready/mic/first audio/closed).
