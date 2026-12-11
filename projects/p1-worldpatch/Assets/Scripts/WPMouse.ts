// Editor-only mouse for the Specs Preview: InteractionKit's mouse interactor gives the cursor ray, and the
// Preview turns mouse clicks into Touch events. On device this stays inactive (hands drive everything).
// Used by: splat rainbow under the cursor, the waiting photo (click = poke), pinch & hold to save (mouse hold).
import {InteractionManager} from "InteractionKit.lspkg/Core/InteractionManager/InteractionManager"
import {Interactor, InteractorInputType} from "InteractionKit.lspkg/Core/Interactor/Interactor"

export class PreviewMouse {
  private static inst: PreviewMouse = null
  private mouse: Interactor = null
  private lookT = -10
  down = false
  downT = 0
  readonly active: boolean

  /** The mouse if a component already created it (non-component helpers use this). */
  static peek(): PreviewMouse {
    return PreviewMouse.inst
  }

  static get(owner: BaseScriptComponent): PreviewMouse {
    if (!PreviewMouse.inst) PreviewMouse.inst = new PreviewMouse(owner)
    return PreviewMouse.inst
  }

  private constructor(owner: BaseScriptComponent) {
    this.active = global.deviceInfoSystem.isEditor()
    if (!this.active) return
    owner.createEvent("TouchStartEvent").bind(() => {
      this.down = true
      this.downT = getTime()
    })
    owner.createEvent("TouchEndEvent").bind(() => {
      this.down = false
    })
  }

  private find(): Interactor {
    if (this.mouse || getTime() - this.lookT < 1) return this.mouse
    this.lookT = getTime()
    try {
      const list = InteractionManager.getInstance().getInteractorsByType(InteractorInputType.Mouse)
      this.mouse = list && list.length > 0 ? list[0] : null
    } catch (e) {
      this.mouse = null
    }
    return this.mouse
  }

  /** Cursor ray in world space, or null (device, or no mouse interactor yet). */
  ray(): {start: vec3; dir: vec3} {
    if (!this.active) return null
    const m = this.find()
    if (!m) return null
    const s = m.startPoint
    const d = m.direction
    if (!s || !d) return null
    return {start: s, dir: d}
  }

  /** A point on the cursor ray `cm` in front of its start (stands in for a fingertip). */
  point(cm: number): vec3 {
    const r = this.ray()
    return r ? r.start.add(r.dir.uniformScale(cm)) : null
  }
}
