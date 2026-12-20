import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react'

export interface AimPoint {
  x: number
  y: number
}

/**
 * The way from the point where the pointer left a submenu's item to the
 * submenu: a polygon from that point (a few pixels back, so a pointer
 * still on the item's edge is in it) to the submenu's four corners, near
 * edge first.
 */
interface AimCorridor {
  area: readonly AimPoint[]
  /** The x of the submenu's edge facing the menu. */
  nearX: number
  /** The side of the menu the submenu opens on. */
  side: 'left' | 'right'
}

/** How far behind the exit point the corridor starts. */
const AIM_BLEED_PX = 5
/** How far the pointer may drift back from the submenu between two moves and still be heading for it. */
const AIM_SLACK_PX = 2
/** How long the pointer may rest on another row in the corridor before that row takes over. */
export const SUBMENU_AIM_DELAY_MS = 300

/** The corridor from `exit` to the submenu at `sub` (its viewport box). */
export function aimCorridor(exit: AimPoint, sub: { left: number; right: number; top: number; bottom: number }): AimCorridor {
  const side = (sub.left + sub.right) / 2 >= exit.x ? 'right' : 'left'
  const nearX = side === 'right' ? sub.left : sub.right
  const farX = side === 'right' ? sub.right : sub.left
  const apex = { x: exit.x + (side === 'right' ? -AIM_BLEED_PX : AIM_BLEED_PX), y: exit.y }
  return {
    area: [apex, { x: nearX, y: sub.top }, { x: farX, y: sub.top }, { x: farX, y: sub.bottom }, { x: nearX, y: sub.bottom }],
    nearX,
    side,
  }
}

/** `p` is inside the polygon `area` (even-odd rule). */
export function insidePolygon(p: AimPoint, area: readonly AimPoint[]): boolean {
  let inside = false
  for (let i = 0, j = area.length - 1; i < area.length; j = i++) {
    const a = area[i]
    const b = area[j]
    if (!a || !b) continue
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** How far `p` is from the submenu's near edge (negative past it). */
function edgeGap(corridor: AimCorridor, p: AimPoint): number {
  return corridor.side === 'right' ? corridor.nearX - p.x : p.x - corridor.nearX
}

/**
 * The pointer, at `p`, is still heading for the submenu along `corridor`
 * (drawn from `from`): inside it, and no farther from the submenu's near
 * edge than `from` was.
 */
export function headingForSubmenu(corridor: AimCorridor, from: AimPoint, p: AimPoint): boolean {
  return insidePolygon(p, corridor.area) && edgeGap(corridor, p) <= edgeGap(corridor, from) + AIM_SLACK_PX
}

interface SubmenuAim {
  /** The pointer left the open submenu's item at `p`: the corridor runs from there to the submenu. */
  leave: (p: AimPoint) => void
  /**
   * The pointer is over another row of the menu at `p`; `apply` is that row's
   * hover. While the pointer heads through the corridor it waits — until the
   * pointer leaves the corridor, turns away from the submenu or rests for
   * `SUBMENU_AIM_DELAY_MS` — and runs at once otherwise.
   */
  hover: (p: AimPoint, apply: () => void) => void
  /** The pointer is back on the submenu's item, or reached the submenu: nothing waits. */
  reset: () => void
}

/**
 * A menu's aim at its open submenu (`subRef`, the submenu's panel): moving
 * from an item to its submenu across the menu's other rows keeps the submenu
 * open, so a diagonal path to its first item works.
 */
export function useSubmenuAim(subRef: RefObject<HTMLElement | null> | undefined): SubmenuAim {
  /** The submenu's box, measured as the pointer left its item. */
  const subBoxRef = useRef<DOMRect | null>(null)
  /**
   * Where the corridor starts: the exit point, then each point nearer the
   * submenu — so a pointer sliding along the menu without nearing it leaves
   * the corridor within a row or so.
   */
  const fromRef = useRef<AimPoint | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const cancel = useCallback(() => {
    if (timerRef.current != null) clearTimeout(timerRef.current)
    timerRef.current = null
  }, [])
  const reset = useCallback(() => {
    cancel()
    subBoxRef.current = null
    fromRef.current = null
  }, [cancel])
  useEffect(() => cancel, [cancel])

  const leave = useCallback((p: AimPoint) => {
    const sub = subRef?.current?.getBoundingClientRect()
    cancel()
    subBoxRef.current = sub ?? null
    fromRef.current = sub ? p : null
  }, [subRef, cancel])

  const hover = useCallback((p: AimPoint, apply: () => void) => {
    cancel()
    const sub = subBoxRef.current
    const from = fromRef.current
    const corridor = sub && from ? aimCorridor(from, sub) : null
    if (corridor && from && headingForSubmenu(corridor, from, p)) {
      if (edgeGap(corridor, p) < edgeGap(corridor, from)) fromRef.current = p
      timerRef.current = setTimeout(() => {
        reset()
        apply()
      }, SUBMENU_AIM_DELAY_MS)
      return
    }
    reset()
    apply()
  }, [cancel, reset])

  return useMemo(() => ({ leave, hover, reset }), [leave, hover, reset])
}
