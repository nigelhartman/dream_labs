// WorldPatch splat patches: downloads a .spz at runtime and anchors it at the captured camera pose.
// SHARP output is in the OpenCV camera frame (x right, y down, z forward, metres), so the splat sits
// under a holder at the capture pose with local rotation 180° about X and scale 100 (m -> cm).
// Reveal = "bloom" from the patch's depth centre + glow burst + chime. Keeps at most `maxPatches`.

import {Sprite, SpriteTextures} from "./WPSpriteKit"

const SPLAT_MAT: Material = requireAsset("../WorldPatch/Materials/WP_Splat.mat") as Material
const REVEAL_SFX: AudioTrackAsset = requireAsset("../GeneratedSFX/wp_reveal.wav") as AudioTrackAsset

const REVEAL_S = 1.8
const REMOVE_S = 0.5

export interface CapturePose {
  position: vec3
  rotation: quat
}

export interface Patch {
  holder: SceneObject
  pivot: SceneObject
  splatObj: SceneObject
  vis: number // 0..1 visibility (portal distance fade): splats fade out at real size (material opacity)
  mat: Material // own material clone, so each dream fades independently
  appliedVis: number
  burst: Sprite
  t0: number
  removing: boolean
  removeT0: number
  depthCm: number
  settled: boolean
  fadeIn: number // 1 = fading in after the tile assembly
  slide: number // swipe transition: -1/+1 = side it slides in from / out to (0 = none)
}

const FADE_IN_S = 0.45 // instant (tile-assembled) dreams fade in under the shrinking tiles
const SLIDE_IN_S = 0.55
const SLIDE_OUT_S = 0.4
const SLIDE_IN_DELAY_S = 0.25 // 12-11 perf: incoming dream starts when the outgoing one is mostly gone (2 splats ~ 2x frame time)
const SLIDE_FRAC = 0.55 // slide distance = this * patch depth (sideways, in the capture view)

@component
export class WPSplatPatches extends BaseScriptComponent {
  @input
  @hint("Maximum number of patches kept in the world (oldest removed first)")
  maxPatches: number = 1

  private remoteMedia: RemoteMediaModule = require("LensStudio:RemoteMediaModule")
  private patches: Patch[] = []
  private audio: AudioComponent
  private tmpScale = new vec3(1, 1, 1)
  private tmpPos = new vec3(0, 0, 0)
  private counter = 0

  onAwake(): void {
    this.audio = this.sceneObject.createComponent("Component.AudioComponent") as AudioComponent
    this.audio.audioTrack = REVEAL_SFX
    this.audio.volume = 0.8
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  get count(): number {
    let n = 0
    for (const p of this.patches) if (!p.removing) n++
    return n
  }

  /** Decodes .spz/.ply bytes into a GaussianSplattingAsset. Resolves with the asset and the elapsed ms. */
  decodeSplat(bytes: Uint8Array, timeoutS: number = 30): Promise<{asset: GaussianSplattingAsset; ms: number}> {
    const t0 = getTime()
    return new Promise((resolve, reject) => {
      let done = false
      const to = this.createEvent("DelayedCallbackEvent") as DelayedCallbackEvent
      to.bind(() => {
        if (done) return
        done = true
        reject(new Error("Splat decode timed out after " + timeoutS + " s"))
      })
      to.reset(timeoutS)
      const finish = () => {
        done = true
        this.removeEvent(to)
      }
      try {
        const res = DynamicResource.createWithBuffer(bytes)
        this.remoteMedia.loadResourceAsGaussianSplattingAsset(
          res,
          (asset) => {
            if (done) return
            finish()
            resolve({asset, ms: (getTime() - t0) * 1000})
          },
          (err) => {
            if (done) return
            finish()
            reject(new Error("Splat decode failed: " + err))
          }
        )
      } catch (e) {
        finish()
        reject(new Error("Splat decode threw: " + e))
      }
    })
  }

  /**
   * Places a loaded splat at the capture pose.
   * @param kx,ky lateral rescale = (fx_splat/W_splat)/(fx_cam/W_cam); 1 when the server used our focal length.
   * @param depthCm approximate depth of the patch centre in front of the camera (reveal pivot).
   */
  addPatch(asset: GaussianSplattingAsset, pose: CapturePose, kx: number, ky: number, depthCm: number, instant: boolean = false, chime: boolean = true, slideFrom: number = 0): Patch {
    const id = ++this.counter
    const holder = global.scene.createSceneObject("Patch" + id)
    holder.setParent(this.sceneObject)
    const ht = holder.getTransform()
    ht.setWorldPosition(pose.position)
    ht.setWorldRotation(pose.rotation)
    ht.setWorldScale(vec3.one())

    const pivot = global.scene.createSceneObject("Bloom")
    pivot.setParent(holder)
    pivot.getTransform().setLocalPosition(new vec3(0, 0, -depthCm))
    pivot.getTransform().setLocalScale(new vec3(0.001, 0.001, 0.001))

    const splatObj = global.scene.createSceneObject("Splat")
    splatObj.setParent(pivot)
    const st = splatObj.getTransform()
    st.setLocalPosition(new vec3(0, 0, depthCm))
    st.setLocalRotation(quat.fromEulerAngles(Math.PI, 0, 0))
    st.setLocalScale(new vec3(100 * kx, 100 * ky, 100))
    const vis = splatObj.createComponent("Component.GaussianSplattingVisual") as GaussianSplattingVisual
    const mat = SPLAT_MAT.clone()
    vis.mainMaterial = mat
    vis.asset = asset

    // Glow burst at the bloom centre (faces back toward the capture camera).
    const burst = new Sprite(holder, "Burst", SpriteTextures.glow, 1, new vec4(0.85, 0.75, 1.0, 0), 0)
    burst.so.getTransform().setLocalPosition(new vec3(0, 0, -depthCm))

    const patch: Patch = {holder, pivot, splatObj, mat, vis: 1, appliedVis: 1, burst, t0: getTime(), removing: false, removeT0: 0, depthCm, settled: false, slide: 0, fadeIn: 0}
    if (instant) {
      // the dream FX tiles already assembled it: appear at full size, no bloom
      pivot.getTransform().setLocalScale(vec3.one())
      burst.so.enabled = false
      patch.settled = true
      patch.appliedVis = -1
      patch.fadeIn = 1 // 12-11 polish: short fade-in while the tiles shrink away (no one-frame pop)
      this.setOpacity(patch, 0)
    }
    if (slideFrom !== 0) {
      // swipe: full size right away, slides in sideways while fading in (no bloom, no burst)
      pivot.getTransform().setLocalScale(vec3.one())
      burst.so.enabled = false
      patch.slide = slideFrom > 0 ? 1 : -1
      patch.settled = false
      patch.t0 = getTime() + SLIDE_IN_DELAY_S
      splatObj.enabled = false
      this.setOpacity(patch, 0)
    }
    this.patches.push(patch)
    if (chime) this.audio.play(1)
    return patch
  }

  /** Shrinks the patch away and destroys it. */
  removePatch(p: Patch, slideTo: number = 0): void {
    if (p && !p.removing) {
      p.slide = slideTo > 0 ? 1 : slideTo < 0 ? -1 : 0
      this.beginRemove(p)
    }
  }

  /** 0..1 visibility (applied smoothly by the caller; here only scale + enable). */
  setVisibility(p: Patch, v: number): void {
    if (p) p.vis = Math.max(0, Math.min(1, v))
  }

  clearAll(): number {
    let n = 0
    for (const p of this.patches) {
      if (!p.removing) {
        this.beginRemove(p)
        n++
      }
    }
    return n
  }

  private opacityWarned = false

  private setOpacity(p: Patch, a: number): void {
    try {
      p.mat.mainPass.opacity = Math.max(0, Math.min(1, a))
    } catch (e) {
      if (!this.opacityWarned) print("[WP] splat opacity not settable: " + e)
      this.opacityWarned = true
    }
  }

  private beginRemove(p: Patch): void {
    p.removing = true
    p.removeT0 = getTime()
  }

  private onUpdate(): void {
    if (this.patches.length === 0) return
    const now = getTime()
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const p = this.patches[i]
      let s: number
      if (p.slide !== 0) {
        // swipe transition: sideways slide + fade (two splats render together for ~0.5 s)
        const out = p.removing
        if (!out && now < p.t0) continue // waiting for the outgoing dream to clear
        if (!out && !p.splatObj.enabled) p.splatObj.enabled = true
        const k = Math.min(1, (now - (out ? p.removeT0 : p.t0)) / (out ? SLIDE_OUT_S : SLIDE_IN_S))
        const e = out ? k * k : 1 - Math.pow(1 - k, 3)
        const off = p.slide * p.depthCm * SLIDE_FRAC * (out ? e : 1 - e)
        this.tmpPos.x = off
        this.tmpPos.y = 0
        this.tmpPos.z = -p.depthCm
        p.pivot.getTransform().setLocalPosition(this.tmpPos)
        this.setOpacity(p, (out ? (1 - k) * (1 - k) : e) * p.vis)
        if (k >= 1) {
          if (out) {
            p.holder.destroy()
            this.patches.splice(i, 1)
          } else {
            p.slide = 0
            p.settled = true
            p.appliedVis = -1 // re-apply the distance fade next frame
          }
        }
        continue
      }
      if (p.removing) {
        const k = Math.min(1, (now - p.removeT0) / REMOVE_S)
        s = 1 - 0.15 * k * k // keep (almost) real size; the fade does the work
        this.setOpacity(p, (1 - k) * (1 - k) * p.vis)
        if (k >= 1) {
          p.holder.destroy()
          this.patches.splice(i, 1)
          continue
        }
      } else {
        if (p.settled) {
          if (p.fadeIn > 0) {
            const f = Math.min(1, (now - p.t0) / FADE_IN_S)
            const sv = p.vis * p.vis * (3 - 2 * p.vis)
            this.setOpacity(p, sv * f * f * (3 - 2 * f))
            p.splatObj.enabled = p.vis > 0.01
            if (f >= 1) {
              p.fadeIn = 0
              p.appliedVis = -1
            }
            continue
          }
          if (Math.abs(p.vis - p.appliedVis) < 0.002) continue
          p.appliedVis = p.vis
          p.splatObj.enabled = p.vis > 0.01 // fully faded: stop rendering/sorting it
          this.setOpacity(p, p.vis * p.vis * (3 - 2 * p.vis)) // smoothstep: soft start and end
          continue
        }
        const k = Math.min(1, (now - p.t0) / REVEAL_S)
        // easeOutBack-ish bloom from a seed at the patch centre
        const c1 = 1.4
        const c3 = c1 + 1
        s = Math.max(0.001, 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2))
        this.setOpacity(p, p.vis)
        // burst: grows to ~patch size, fades out
        const b = Math.min(1, (now - p.t0) / 1.2)
        if (b < 1) {
          const size = p.depthCm * (0.2 + 1.4 * b)
          this.tmpScale.x = size
          this.tmpScale.y = size
          this.tmpScale.z = 1
          p.burst.so.getTransform().setLocalScale(this.tmpScale)
          p.burst.setAlpha(0.9 * (1 - b) * (1 - b))
        } else if (p.burst.so.enabled) {
          p.burst.so.enabled = false
        }
        if (k >= 1 && !p.burst.so.enabled) {
          // settled: exact final scale once, then skip further work
          p.pivot.getTransform().setLocalScale(vec3.one())
          p.settled = true
          p.appliedVis = 1 // re-apply the current distance fade next frame
          continue
        }
      }
      this.tmpScale.x = s
      this.tmpScale.y = s
      this.tmpScale.z = s
      p.pivot.getTransform().setLocalScale(this.tmpScale)
    }
  }
}
