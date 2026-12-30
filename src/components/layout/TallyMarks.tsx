import { useLayoutEffect, useState, type RefObject } from 'react'
import { useSettingsStore } from '../../stores/settings-store'
import { useUIStore } from '../../stores/ui-store'
import { doneTodayTaskDialog } from '../../services/task-dialog'
import { useDoneToday } from '../../hooks/use-done-today'
import { TALLY_HEIGHT_PX, tallyLabel, tallyLayout, tallyMarks } from '../../utils/tally'
import { useTooltip } from '../shared/use-tooltip'
import styles from './TallyMarks.module.css'

/** The tally's least distance from what is left and right of it, px. */
const TALLY_GAP_PX = 10

/** The free stretch of bar between the tray's group (New task, History) and the right zone, bar-relative px. */
interface Gap {
  left: number
  room: number
}

/**
 * The gap between the right edge of what follows the tray (`after`: New task
 * and History) and the right zone's left edge, measured after each resize of
 * the bar, the tray, its parts, the centring gap (it moves the tray), what
 * follows the tray or the right zone, on the next frame. Set up once
 * while enabled (not on every render of the bar).
 */
function useTallyGap(
  enabled: boolean,
  barRef: RefObject<HTMLElement | null>,
  spacerRef: RefObject<HTMLElement | null>,
  trayRef: RefObject<HTMLElement | null>,
  afterRef: RefObject<HTMLElement | null>,
  rightRef: RefObject<HTMLElement | null>,
): Gap | null {
  const [gap, setGap] = useState<Gap | null>(null)
  useLayoutEffect(() => {
    if (!enabled || typeof ResizeObserver === 'undefined') return
    let frame = 0
    // The parts are watched as they appear: on the first mount the bar's own
    // ref is attached only after this (a child's) layout effect.
    const watched = new Set<Element>()
    const watch = () => {
      const parts = [barRef.current, spacerRef.current, trayRef.current, afterRef.current, rightRef.current, ...Array.from(trayRef.current?.children ?? [])]
      for (const el of parts) if (el && !watched.has(el)) { watched.add(el); observer.observe(el) }
    }
    const measure = () => {
      frame = 0
      watch()
      const bar = barRef.current
      const after = afterRef.current
      const right = rightRef.current
      if (!bar || !after || !right) return
      const barLeft = bar.getBoundingClientRect().left
      const afterRight = after.getBoundingClientRect().right
      // The right zone's first shown part (the gear), not its box: the zone's own left padding is empty bar.
      const parts = Array.from(right.children, (el) => el.getBoundingClientRect()).filter((r) => r.width > 0)
      const rightLeft = parts.length > 0 ? Math.min(...parts.map((r) => r.left)) : right.getBoundingClientRect().left
      const left = Math.round(afterRight - barLeft + TALLY_GAP_PX)
      const room = Math.max(0, Math.floor(rightLeft - afterRight - 2 * TALLY_GAP_PX))
      setGap((shown) => (shown && shown.left === left && shown.room === room ? shown : { left, room }))
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    const observer = new ResizeObserver(schedule)
    watch()
    schedule()
    return () => {
      observer.disconnect()
      if (frame) cancelAnimationFrame(frame)
    }
    // Once per switch on: the refs are stable, and `measure` watches parts attached later.
  }, [enabled, barRef, spacerRef, trayRef, afterRef, rightRef])
  return enabled ? gap : null
}

/**
 * The tally of tasks finished today: scratched marks
 * in the top bar's free stretch right of the filter tray, New task and
 * History, at its right end (just left of the gear), four strokes then a slash. An absolute layer, so the bar's fold and centring never see it.
 * The newest whole groups that fit show; with no room for one, nothing. Off
 * in Settings › Appearance › Theme (`tallyMarks`). A click lists today's
 * tasks in the task dialog (`showDoneToday`).
 */
export function TallyMarks({ barRef, spacerRef, trayRef, afterRef, rightRef }: {
  barRef: RefObject<HTMLElement | null>
  spacerRef: RefObject<HTMLElement | null>
  trayRef: RefObject<HTMLElement | null>
  /** What follows the tray (New task, History): the stretch starts after it. */
  afterRef: RefObject<HTMLElement | null>
  rightRef: RefObject<HTMLElement | null>
}) {
  const on = useSettingsStore((s) => s.tallyMarks)
  const count = useDoneToday()
  const gap = useTallyGap(on && count > 0, barRef, spacerRef, trayRef, afterRef, rightRef)
  if (!gap || count <= 0) return null
  return <TallyWall count={count} left={gap.left} room={gap.room} />
}

/** The task dialog of the tasks completed today, the last first (the tally's click). */
function showDoneToday(): void {
  useUIStore.getState().showTaskDialog(doneTodayTaskDialog())
}

/**
 * The marks themselves. The newest mark scratches itself in only when the
 * count rises while this is mounted — never on load, never when the setting
 * or the room brings the wall back; a mark that goes (undo, reopen, a
 * delete) goes at once.
 */
function TallyWall({ count, left, room }: { count: number; left: number; room: number }) {
  // The last count seen, and the mark that arrived with it (derived state, no effect).
  const [seen, setSeen] = useState<{ count: number; fresh: number | null }>({ count, fresh: null })
  let current = seen
  if (count !== seen.count) {
    current = { count, fresh: count > seen.count ? count - 1 : null }
    setSeen(current)
  }
  const layout = tallyLayout(count, room)
  if (layout.width === 0) return null
  const label = tallyLabel(count)
  const width = Math.ceil(layout.width) + 1
  // Against the right zone (History first), not the tray: the marks end where the gap does.
  const end = left + room
  return <TallyButton label={label} left={Math.max(left, end - width)} width={width} layout={layout} fresh={current.fresh} />
}

function TallyButton({ label, left, width, layout, fresh }: {
  label: string
  left: number
  width: number
  layout: ReturnType<typeof tallyLayout>
  fresh: number | null
}) {
  const { triggerProps, tooltip } = useTooltip(`${label} · click to see them`)
  return (
    <button
      type="button"
      className={styles.tally}
      style={{ left }}
      data-tally=""
      aria-label={`${label}. Show them`}
      onClick={showDoneToday}
      {...triggerProps}
    >
      <svg
        className={styles.marks}
        width={width}
        height={TALLY_HEIGHT_PX}
        viewBox={`0 0 ${width} ${TALLY_HEIGHT_PX}`}
        aria-hidden="true"
      >
        {tallyMarks(layout).map((mark) => (
          <path
            key={mark.index}
            d={mark.path}
            transform={mark.x ? `translate(${mark.x} 0)` : undefined}
            pathLength={1}
            className={mark.index === fresh ? styles.fresh : undefined}
          />
        ))}
      </svg>
      {tooltip}
    </button>
  )
}
