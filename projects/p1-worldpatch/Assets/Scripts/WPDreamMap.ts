// WorldPatch dream map: a dream saved with "Save here" is pinned to its GPS spot on the team server, and anyone
// who comes near later (any glasses) sees a glowing marker in its real direction: "a dream was made here · 12 m".
// Within OPEN_M the controller offers "Open dream". GPS is outdoor-grade (~5-10 m), so "here" is generous.
// Direction: the compass (north-aligned orientation) gives the world direction of north; offsets are
// local east/north metres (equirectangular, fine at these distances). Preview has a fixed London GPS stub.
// Server routes: see DREAM-MAP-API.md.

import {PatchClient, SavedDream} from "./WPPatchClient"
import {makeText, Sprite, SpriteTextures} from "./WPSpriteKit"

const TEX_STAR: Texture = requireAsset("../Icons/life_star.png") as Texture

const FIX_EVERY_S = 3 // GPS refresh
const POLL_S = 20 // ask the server for nearby dreams
const RADIUS_M = 60 // query radius and marker visibility
const OPEN_M = 12 // close enough to open
const MAX_SHOW_CM = 600 // far markers float at most 6 m away, in their true direction
const MIN_SHOW_CM = 150 // and never closer than 1.5 m (a marker in your face is unreadable)
const LIFT_CM = 25 // markers float a little above eye height
const M_PER_DEG = 111320

export interface GeoFix {
  lat: number
  lon: number
  accuracyM: number
}

class Marker {
  readonly so: SceneObject
  private glow: Sprite
  private star: Sprite
  private label: Text
  private t0 = Math.random() * 10

  constructor(parent: SceneObject, d: SavedDream) {
    this.so = global.scene.createSceneObject("DreamMarker")
    this.so.setParent(parent)
    // designed at 1.5 m (cm units); place() scales it with distance so it reads the same everywhere
    this.glow = new Sprite(this.so, "Glow", SpriteTextures.glow, 16, new vec4(1.0, 0.42, 0.86, 0.6), 0)
    this.star = new Sprite(this.so, "Star", TEX_STAR, 9, new vec4(0.9, 0.84, 1.0, 1), 0.1)
    this.label = makeText(this.so, "Label", 110, new vec4(0.95, 0.9, 1, 1), Rect.create(-30, 30, -20, -6), 0.2)
    this.setText(d, 0)
  }

  setText(d: SavedDream, distM: number): void {
    const p = d.prompt.length > 34 ? d.prompt.substring(0, 33) + "…" : d.prompt
    this.label.text = "✨ “" + p + "”\n" + (distM < OPEN_M ? "a dream was made here" : Math.round(distM) + " m")
  }

  /** pos = world position, scale = 1 at 1.5 m (grows with distance), face = world point to face. */
  place(pos: vec3, scale: number, face: vec3, now: number): void {
    const t = this.so.getTransform()
    t.setWorldPosition(pos)
    const to = face.sub(pos)
    const flat = new vec3(to.x, 0, to.z)
    if (flat.length > 0.001) t.setWorldRotation(quat.lookAt(flat.normalize(), vec3.up()))
    t.setWorldScale(new vec3(scale, scale, scale))
    const pulse = 0.5 + 0.5 * Math.sin((now + this.t0) * 2.2)
    this.glow.setAlpha(0.3 + 0.3 * pulse)
    this.star.setAlpha(0.75 + 0.25 * pulse)
  }
}

export class DreamMap {
  /** Nearest dream within OPEN_M changed (null = none in reach any more). */
  onNear: (d: SavedDream | null) => void = null

  private svc: LocationService
  private root: SceneObject
  private fix: GeoFix | null = null
  private north = new vec3(0, 0, -1) // world direction of true north (Preview default: -Z)
  private hasCompass = false
  private dreams: SavedDream[] = []
  private markers: {[id: string]: Marker} = {}
  private near: SavedDream | null = null
  private nextFix = 0
  private nextPoll = 0
  private polling = false

  constructor(
    parent: SceneObject,
    private client: PatchClient,
    private isEditor: boolean,
    private cam: Transform
  ) {
    this.root = global.scene.createSceneObject("DreamMap")
    this.root.setParent(parent)
    this.svc = GeoLocation.createLocationService()
    this.svc.accuracy = GeoLocationAccuracy.Navigation
    this.svc.onNorthAlignedOrientationUpdate.add((q: quat) => this.onCompass(q))
  }

  /** Current GPS fix (asks once more for a fresh one). */
  locate(): Promise<GeoFix> {
    return new Promise<GeoFix>((resolve, reject) => {
      this.svc.getCurrentPosition(
        (g) => {
          this.fix = {lat: g.latitude, lon: g.longitude, accuracyM: g.horizontalAccuracy}
          resolve(this.fix)
        },
        (err) => reject(new Error("Location unavailable: " + err))
      )
    })
  }

  /** The dream pinned here, or null. */
  get nearDream(): SavedDream | null {
    return this.near
  }

  /** Call after saving: show it right away (no need to wait for the next poll). */
  add(d: SavedDream): void {
    if (!this.dreams.some((x) => x.id === d.id)) this.dreams.push(d)
  }

  update(): void {
    const now = getTime()
    if (now >= this.nextFix) {
      this.nextFix = now + FIX_EVERY_S
      this.locate().catch(() => {}) // no fix yet: markers wait
    }
    if (this.fix && now >= this.nextPoll && !this.polling) {
      this.nextPoll = now + POLL_S
      this.poll(this.fix)
    }
    this.layout(now)
  }

  clear(): void {
    for (const id in this.markers) this.markers[id].so.destroy()
    this.markers = {}
  }

  private async poll(at: GeoFix): Promise<void> {
    this.polling = true
    try {
      this.dreams = await this.client.nearbyDreams(at.lat, at.lon, RADIUS_M)
    } catch (e) {
      if (this.isEditor && this.dreams.length === 0) {
        // Preview without the server routes: two sample pins near the GPS stub, so the markers can be checked
        this.dreams = DreamMap.samples(at)
        print("[WP] dream map: server has no /dreams yet (" + e + ") - showing 2 editor samples")
      } else {
        print("[WP] dream map poll failed: " + e)
      }
    }
    this.polling = false
  }

  private onCompass(q: quat): void {
    // view direction (flat) has compass bearing H; north = view direction turned back by H (counter-clockwise)
    const h = (GeoLocation.getNorthAlignedHeading(q) * Math.PI) / 180
    const fwd = this.cam.forward.uniformScale(-1) // camera looks along -forward
    const flat = new vec3(fwd.x, 0, fwd.z)
    if (flat.length < 0.001) return
    const n = quat.angleAxis(h, vec3.up()).multiplyVec3(flat.normalize())
    this.north = this.hasCompass ? vec3.slerp(this.north, n, 0.1).normalize() : n
    this.hasCompass = true
  }

  private layout(now: number): void {
    const seen: {[id: string]: boolean} = {}
    let nearest: SavedDream | null = null
    let nearestM = OPEN_M
    if (this.fix) {
      const camPos = this.cam.getWorldPosition()
      const east = quat.angleAxis(-Math.PI / 2, vec3.up()).multiplyVec3(this.north)
      const cosLat = Math.cos((this.fix.lat * Math.PI) / 180)
      for (const d of this.dreams) {
        const dn = (d.lat - this.fix.lat) * M_PER_DEG
        const de = (d.lon - this.fix.lon) * M_PER_DEG * cosLat
        const distM = Math.sqrt(dn * dn + de * de)
        if (distM > RADIUS_M) continue
        seen[d.id] = true
        if (distM < nearestM) {
          nearestM = distM
          nearest = d
        }
        let m = this.markers[d.id]
        if (!m) m = this.markers[d.id] = new Marker(this.root, d)
        m.setText(d, distM)
        // world direction from the compass; a dream "here" floats just in front of the view
        let dir = this.north.uniformScale(dn).add(east.uniformScale(de))
        if (dir.length < 0.5) {
          const f = this.cam.forward.uniformScale(-1)
          dir = new vec3(f.x, 0, f.z)
        }
        const showCm = Math.max(MIN_SHOW_CM, Math.min(MAX_SHOW_CM, distM * 100))
        const pos = camPos.add(dir.normalize().uniformScale(showCm)).add(new vec3(0, LIFT_CM, 0))
        m.place(pos, showCm / MIN_SHOW_CM, camPos, now) // same apparent size at any distance
      }
    }
    for (const id in this.markers) {
      if (!seen[id]) {
        this.markers[id].so.destroy()
        delete this.markers[id]
      }
    }
    if ((nearest ? nearest.id : "") !== (this.near ? this.near.id : "")) {
      this.near = nearest
      if (this.onNear) this.onNear(nearest)
    }
  }

  private static samples(at: GeoFix): SavedDream[] {
    const cosLat = Math.cos((at.lat * Math.PI) / 180)
    const mk = (id: string, prompt: string, northM: number, eastM: number): SavedDream => ({
      id,
      job_id: id,
      lat: at.lat + northM / M_PER_DEG,
      lon: at.lon + eastM / (M_PER_DEG * cosLat),
      accuracy_m: 8,
      prompt,
      spz_url: "/files/" + id + ".spz",
      image_url: "/files/" + id + "_edited.jpg",
      kx: 1,
      ky: 1,
      depth_cm: 250,
      created_at: "",
      distance_m: 0
    })
    return [mk("sample-here", "a lantern festival under a starry night", 4, 0), mk("sample-east", "a snowy winter village", 0, 30)]
  }
}
