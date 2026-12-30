// Touch-only inbox gestures. Keep the synthetic click after a hold/swipe
// from reaching either the row link or its nested selection/actions.
export const HOLD_MS = 450
export const MOVE_TOLERANCE = 10
export const SWIPE_TRIGGER = 88

type Direction = "right" | "left"
type Press = {
  id: number
  x: number
  y: number
  horizontal: boolean | null
  offset: number
  held: boolean
  swipe: boolean
}

export class RowTouchGesture {
  private press: Press | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private suppressClick = false

  private clearTimer() {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }

  reset() {
    this.cancel()
    this.suppressClick = false
  }

  start(id: number, x: number, y: number, hold: (() => void) | undefined, swipe: boolean) {
    this.reset()
    const press: Press = { id, x, y, horizontal: null, offset: 0, held: false, swipe }
    this.press = press
    if (hold) {
      this.timer = setTimeout(() => {
        this.timer = null
        if (this.press !== press || press.horizontal !== null) return
        press.held = true
        this.suppressClick = true
        hold()
      }, HOLD_MS)
    }
  }

  move(id: number, x: number, y: number): number | null {
    const press = this.press
    if (!press || press.id !== id) return null
    if (press.held) return 0
    const dx = x - press.x
    const dy = y - press.y
    if (press.horizontal === null && Math.max(Math.abs(dx), Math.abs(dy)) > MOVE_TOLERANCE) {
      this.clearTimer()
      press.horizontal = Math.abs(dx) > Math.abs(dy)
      // A drag is not a tap even if the browser emits a click afterward.
      this.suppressClick = true
    }
    press.offset = press.swipe && press.horizontal ? Math.max(-160, Math.min(160, dx)) : 0
    return press.offset
  }

  end(id: number): Direction | null {
    const press = this.press
    if (!press || press.id !== id) return null
    this.cancel()
    return !press.held && press.swipe && press.horizontal && Math.abs(press.offset) >= SWIPE_TRIGGER
      ? press.offset > 0 ? "right" : "left"
      : null
  }

  cancel(id?: number) {
    if (id !== undefined && this.press?.id !== id) return
    this.clearTimer()
    this.press = null
  }

  consumeClick() {
    const suppress = this.suppressClick
    this.suppressClick = false
    return suppress
  }

  shouldSuppressContextMenu() {
    return this.press !== null || this.suppressClick
  }
}
