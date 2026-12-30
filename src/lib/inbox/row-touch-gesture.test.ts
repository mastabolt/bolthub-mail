import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { HOLD_MS, RowTouchGesture } from "./row-touch-gesture"

describe("inbox touch gestures", () => {
  let gesture: RowTouchGesture
  beforeEach(() => {
    vi.useFakeTimers()
    gesture = new RowTouchGesture()
  })
  afterEach(() => {
    gesture.reset()
    vi.useRealTimers()
  })

  it("holds to select once and swallows the synthetic click", () => {
    const hold = vi.fn()
    gesture.start(1, 20, 40, hold, true)
    vi.advanceTimersByTime(HOLD_MS)
    expect(hold).toHaveBeenCalledTimes(1)
    expect(gesture.shouldSuppressContextMenu()).toBe(true)
    gesture.move(1, 140, 40)
    expect(gesture.end(1)).toBeNull()
    expect(gesture.consumeClick()).toBe(true)
    expect(gesture.consumeClick()).toBe(false)
  })

  it("leaves a normal tap available for opening or toggling another row", () => {
    const hold = vi.fn()
    gesture.start(1, 20, 40, hold, true)
    gesture.end(1)
    vi.advanceTimersByTime(HOLD_MS)
    expect(hold).not.toHaveBeenCalled()
    expect(gesture.consumeClick()).toBe(false)
    // Selection mode has neither hold nor swipe; regular taps toggle selection.
    gesture.start(2, 20, 40, undefined, false)
    gesture.end(2)
    expect(gesture.consumeClick()).toBe(false)
  })

  it("cancels the hold on vertical scrolling without swiping", () => {
    const hold = vi.fn()
    gesture.start(1, 20, 40, hold, true)
    expect(gesture.move(1, 22, 90)).toBe(0)
    vi.advanceTimersByTime(HOLD_MS)
    expect(hold).not.toHaveBeenCalled()
    expect(gesture.end(1)).toBeNull()
    expect(gesture.consumeClick()).toBe(true)
  })

  it("keeps left and right swipes distinct from holding", () => {
    const hold = vi.fn()
    for (const [dx, direction] of [[110, "right"], [-110, "left"]] as const) {
      gesture.start(1, 150, 40, hold, true)
      gesture.move(1, 150 + dx, 40)
      vi.advanceTimersByTime(HOLD_MS)
      expect(gesture.end(1)).toBe(direction)
      expect(gesture.consumeClick()).toBe(true)
    }
    expect(hold).not.toHaveBeenCalled()
  })

  it("does not execute a swipe after pointer cancellation", () => {
    const hold = vi.fn()
    gesture.start(1, 20, 40, hold, true)
    gesture.move(1, 140, 40)
    gesture.cancel(1)
    vi.advanceTimersByTime(HOLD_MS)
    expect(gesture.end(1)).toBeNull()
    expect(hold).not.toHaveBeenCalled()
  })

  it("ignores unrelated pointers and clears a pending hold on cancellation", () => {
    const hold = vi.fn()
    gesture.start(1, 20, 40, hold, true)
    expect(gesture.move(2, 150, 50)).toBeNull()
    expect(gesture.end(2)).toBeNull()
    gesture.cancel(1)
    vi.advanceTimersByTime(HOLD_MS)
    expect(hold).not.toHaveBeenCalled()
  })

  it("does not swallow a later deliberate tap if a hold generated no click", () => {
    gesture.start(1, 20, 40, vi.fn(), true)
    vi.advanceTimersByTime(HOLD_MS)
    gesture.end(1)
    gesture.start(2, 20, 40, undefined, false)
    gesture.end(2)
    expect(gesture.consumeClick()).toBe(false)
  })
})
