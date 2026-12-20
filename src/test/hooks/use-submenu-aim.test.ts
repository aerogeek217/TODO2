import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { aimCorridor, headingForSubmenu, insidePolygon, SUBMENU_AIM_DELAY_MS, useSubmenuAim } from '../../hooks/use-submenu-aim'

afterEach(() => {
  vi.useRealTimers()
})

/** A submenu right of a 200px menu (x 0–200), 2px away, from y 40 to 400. */
const rightSub = { left: 202, right: 402, top: 40, bottom: 400 }

describe('the corridor to a submenu', () => {
  it('runs from a little behind the exit point to the submenu’s corners, near edge first', () => {
    const c = aimCorridor({ x: 150, y: 100 }, rightSub)
    expect(c.side).toBe('right')
    expect(c.nearX).toBe(202)
    expect(c.area).toEqual([{ x: 145, y: 100 }, { x: 202, y: 40 }, { x: 402, y: 40 }, { x: 402, y: 400 }, { x: 202, y: 400 }])
  })

  it('opens the other way for a submenu on the left', () => {
    const c = aimCorridor({ x: 250, y: 100 }, { left: 0, right: 198, top: 40, bottom: 400 })
    expect(c.side).toBe('left')
    expect(c.nearX).toBe(198)
    expect(c.area[0]).toEqual({ x: 255, y: 100 })
  })

  it('holds a point in the triangle to the submenu and the submenu itself, not one beside it', () => {
    const { area } = aimCorridor({ x: 150, y: 100 }, rightSub)
    expect(insidePolygon({ x: 180, y: 90 }, area)).toBe(true)
    expect(insidePolygon({ x: 300, y: 300 }, area)).toBe(true)
    // Straight up or down from the exit point: outside.
    expect(insidePolygon({ x: 150, y: 70 }, area)).toBe(false)
    expect(insidePolygon({ x: 150, y: 130 }, area)).toBe(false)
    // Back the way it came.
    expect(insidePolygon({ x: 100, y: 100 }, area)).toBe(false)
  })

  it('heading for the submenu: in the corridor and not drifting back from its edge', () => {
    const c = aimCorridor({ x: 150, y: 100 }, rightSub)
    // Diagonally up toward its top.
    expect(headingForSubmenu(c, { x: 150, y: 100 }, { x: 165, y: 90 })).toBe(true)
    // A pixel back is slack; more is turning away.
    expect(headingForSubmenu(c, { x: 170, y: 95 }, { x: 169, y: 96 })).toBe(true)
    expect(headingForSubmenu(c, { x: 175, y: 95 }, { x: 170, y: 96 })).toBe(false)
    // Leaving the corridor: down along the menu.
    expect(headingForSubmenu(c, { x: 150, y: 100 }, { x: 151, y: 140 })).toBe(false)
  })
})

/** The hook over a submenu panel at `rightSub`. */
function aimAt(sub = rightSub) {
  const el = { getBoundingClientRect: () => ({ ...sub, x: sub.left, y: sub.top, width: sub.right - sub.left, height: sub.bottom - sub.top }) } as HTMLElement
  return renderHook(() => useSubmenuAim({ current: el }))
}

describe('useSubmenuAim', () => {
  it('with no corridor, a hover runs at once', () => {
    const { result } = aimAt()
    const apply = vi.fn()
    result.current.hover({ x: 100, y: 100 }, apply)
    expect(apply).toHaveBeenCalledTimes(1)
  })

  it('heading for the submenu across another row: the hover waits, and runs once the pointer rests', () => {
    vi.useFakeTimers()
    const { result } = aimAt()
    const apply = vi.fn()
    result.current.leave({ x: 150, y: 100 })
    result.current.hover({ x: 160, y: 92 }, apply)
    vi.advanceTimersByTime(SUBMENU_AIM_DELAY_MS - 50)
    // Still moving on toward it: the wait starts over.
    result.current.hover({ x: 170, y: 85 }, apply)
    vi.advanceTimersByTime(SUBMENU_AIM_DELAY_MS - 50)
    expect(apply).not.toHaveBeenCalled()
    vi.advanceTimersByTime(50)
    expect(apply).toHaveBeenCalledTimes(1)
  })

  it('the corridor starts again from each point nearer the submenu: sliding down the menu leaves it', () => {
    vi.useFakeTimers()
    const { result } = aimAt()
    const apply = vi.fn()
    result.current.leave({ x: 150, y: 100 })
    result.current.hover({ x: 160, y: 100 }, apply)
    // From the exit point this would still be in the corridor (the submenu runs far below); from x 160 it isn't.
    result.current.hover({ x: 161, y: 145 }, apply)
    expect(apply).toHaveBeenCalledTimes(1)
  })

  it('turning away runs the hover at once, and drops the one that waited', () => {
    vi.useFakeTimers()
    const { result } = aimAt()
    const waited = vi.fn()
    const now = vi.fn()
    result.current.leave({ x: 150, y: 100 })
    result.current.hover({ x: 160, y: 92 }, waited)
    result.current.hover({ x: 160, y: 140 }, now)
    expect(now).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(SUBMENU_AIM_DELAY_MS * 2)
    expect(waited).not.toHaveBeenCalled()
  })

  it('reaching the submenu (or its item) drops the waiting hover', () => {
    vi.useFakeTimers()
    const { result } = aimAt()
    const apply = vi.fn()
    result.current.leave({ x: 150, y: 100 })
    result.current.hover({ x: 160, y: 92 }, apply)
    result.current.reset()
    vi.advanceTimersByTime(SUBMENU_AIM_DELAY_MS * 2)
    expect(apply).not.toHaveBeenCalled()
    // And the corridor is gone: the next hover runs at once.
    result.current.hover({ x: 160, y: 92 }, apply)
    expect(apply).toHaveBeenCalledTimes(1)
  })

  it('clears its timer on unmount', () => {
    vi.useFakeTimers()
    const { result, unmount } = aimAt()
    result.current.leave({ x: 150, y: 100 })
    result.current.hover({ x: 160, y: 92 }, () => {})
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
