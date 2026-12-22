import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import type { MapNode, MapTimelineSpan } from '../../models/maps/map-doc'
import { useSettingsStore } from '../../stores/settings-store'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useMapsStore } from '../../stores/maps/maps-store'
import { dayKey } from '../../utils/date'
import { dayOf, firstDay, fullDates, type MapDates } from '../../utils/maps/map-dates'
import { shownEnd } from '../../utils/maps/map-links'
import { daysDragged, draggedDates, offAxis, placeOnAxis, scrolledStart, spanAt, timelineAxis, timelineGroups, type TimelineAxis, type TimelineGrip, type TimelineGroup, type TimelineRow } from '../../utils/maps/map-timeline'
import { CalendarIcon } from '../shared/CommandIcons'
import { ChevronLeftIcon, ChevronRightIcon } from '../shared/icons'
import { Chevron, Words } from './CanvasNodes'
import { MapKindMark } from './MapKindGlyph'
import { MapTaskSquare } from './MapTaskSquare'
import { openTask, TASK_TEXT_CLASS, taskLineProps, taskWordsClass } from './map-task'
import { GRAB_ATTR, OBJECT_ATTR, TIMELINE_ATTR, TIMELINE_ROW_ATTR, lightNode, pressPans, useCanvas } from './canvas-context'
import styles from './MapCanvas.module.css'

/**
 * A timeline on the canvas: a titled box among the parts and notes (dragged
 * by its header, pushed and settled as a part is) that reads the dates of
 * the items of the parts it shows (`utils/maps/map-timeline`) and draws them
 * on a date axis — months named, weeks ticked, a line for today — one row
 * per dated item under a quiet line naming its part: a bar from start to
 * end, a diamond for one day, in the item's color (its own, else its
 * type's). A part's own dates are a bracket on its line. A bar (or a
 * bracket) dragged moves both its dates, an end dragged moves that date, a
 * diamond moves as a point, by whole days (a task item's bar is look-only:
 * its dates are its task's). Pointing at a row lights its item where it
 * sits, a click on its words reveals it, and a right-click opens its menu
 * (the canvas's). Collapsed, it is its header alone.
 *
 * With no window it fits every date it shows. With one (`node.span`: a
 * scale and a first day, from its Scale menu) it shows about 720 px of time
 * at that scale: the date header dragged sideways moves the window by whole
 * weeks (one step when let go, Esc puts it back), and a row whose dates lie
 * wholly outside it has an arrow at that edge that brings them into view.
 */
export function CanvasTimeline({ node }: { node: MapNode }) {
  const { map, dates, selection, marked } = useCanvas()
  const weekStartsOn = useSettingsStore((s) => s.weekStartsOn)
  const today = dayKey(new Date())
  const groups = useMemo(() => timelineGroups(map, node, (n) => dates.get(n.id) ?? null), [map, node, dates])
  /** The window's first day while its header is dragged: drawn, not yet written. */
  const [peek, setPeek] = useState<string | null>(null)
  const scale = node.span?.scale
  const start = peek ?? node.span?.start
  const axis = useMemo(
    () => timelineAxis(groups, dayOf(today), weekStartsOn, scale !== undefined && start !== undefined ? { scale, start } : undefined),
    [groups, today, weekStartsOn, scale, start],
  )
  const isMarked = marked === node.id
  const cls = [styles.box, styles.timeline, node.folded ? styles.folded : '', selection.has(node.id) ? styles.selected : '', isMarked ? styles.marked : ''].join(' ')
  return (
    <section className={cls} {...{ [OBJECT_ATTR]: node.id, [TIMELINE_ATTR]: node.id }} data-selected={selection.has(node.id) ? '' : undefined} data-marked={isMarked ? '' : undefined} aria-label={node.text || 'Timeline'}>
      <header className={styles.head} {...{ [GRAB_ATTR]: node.id }}>
        <Chevron node={node} has />
        <span className={styles.timelineIcon} aria-hidden="true"><CalendarIcon /></span>
        <Words node={node} placeholder="Timeline" label="Timeline" />
      </header>
      {!node.folded && (axis
        ? <TimelineBody groups={groups} axis={axis} timelineId={node.id} span={node.span} weekStartsOn={weekStartsOn} onPeek={setPeek} />
        : <div className={styles.timelineEmpty} data-timeline-empty="">No dated items</div>)}
    </section>
  )
}

/** A mark being dragged: whose dates, by which grip, from what, and how far a day is on screen. */
interface MarkDrag {
  id: string
  grip: TimelineGrip
  from: MapDates
  pointerId: number
  startX: number
  /** One day's width on screen (the axis's day, zoomed). */
  pxPerDay: number
  dates: MapDates
}

/** A window being moved by its header: from which first day, how far a week is on screen, and where it is now. */
interface WindowDrag {
  pointerId: number
  startX: number
  from: string
  pxPerWeek: number
  now: string
}

/** What a mark is given to be dragged by: its dates as drawn now (a drag's while it is dragged) and the press that starts one. */
interface MarkGrip {
  dates: MapDates
  /** Being dragged: by which grip. */
  dragging: TimelineGrip | null
  onGrip: (e: ReactPointerEvent<HTMLElement>, grip: TimelineGrip) => void
}

/**
 * The axis and the rows under it. A drag on a mark (a bar, its ends, a
 * diamond, a part's bracket) is drawn here alone — the axis stays as it was
 * until it is let go — and written as one step (`Set the dates of …`) when
 * let go; Esc puts it back. With a window (`span`), a drag on the date header
 * moves it: drawn through `onPeek` while dragged, written as one step when
 * let go.
 */
function TimelineBody({ groups, axis, timelineId, span, weekStartsOn, onPeek }: {
  groups: readonly TimelineGroup[]
  axis: TimelineAxis
  timelineId: string
  span: MapTimelineSpan | undefined
  weekStartsOn: 0 | 1
  onPeek: (start: string | null) => void
}) {
  const [drag, setDrag] = useState<MarkDrag | null>(null)
  const dragRef = useRef<MarkDrag | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const active = drag?.id ?? null

  useEffect(() => {
    if (active === null) return
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current
      if (!d || d.pointerId !== e.pointerId) return
      e.preventDefault()
      const dates = draggedDates(d.from, d.grip, daysDragged(e.clientX - d.startX, d.pxPerDay))
      if (dates.start === d.dates.start && dates.end === d.dates.end) return
      d.dates = dates
      setDrag({ ...d })
    }
    const onUp = (e: PointerEvent) => {
      const d = dragRef.current
      if (!d || d.pointerId !== e.pointerId) return
      dragRef.current = null
      setDrag(null)
      const moved = d.dates.start !== d.from.start || d.dates.end !== d.from.end
      if (moved && e.type === 'pointerup') useMapsStore.getState().setNodeDates(d.id, d.dates.start ?? null, d.dates.end ?? null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !dragRef.current) return
      e.preventDefault()
      e.stopPropagation()
      dragRef.current = null
      setDrag(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [active])

  const [scrolling, setScrolling] = useState(false)
  const scrollRef = useRef<WindowDrag | null>(null)
  const scale = span?.scale

  useEffect(() => {
    if (!scrolling) return
    const end = () => {
      scrollRef.current = null
      setScrolling(false)
      onPeek(null)
    }
    const onMove = (e: PointerEvent) => {
      const d = scrollRef.current
      if (!d || d.pointerId !== e.pointerId) return
      e.preventDefault()
      const now = scrolledStart(d.from, e.clientX - d.startX, d.pxPerWeek)
      if (now === d.now) return
      d.now = now
      onPeek(now)
    }
    const onUp = (e: PointerEvent) => {
      const d = scrollRef.current
      if (!d || d.pointerId !== e.pointerId) return
      if (e.type === 'pointerup' && d.now !== d.from && scale !== undefined) useMapsStore.getState().setTimelineSpan(timelineId, { scale, start: d.now })
      end()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !scrollRef.current) return
      e.preventDefault()
      e.stopPropagation()
      end()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [scrolling, scale, timelineId, onPeek])

  /** A press on the date header of a timeline with a window: the window is dragged along. */
  const onScalePress = (e: ReactPointerEvent<HTMLElement>) => {
    // With the Hand tool or Space held, the press pans the canvas, as anywhere on it.
    if (!span || e.button !== 0 || pressPans(e.currentTarget)) return
    // The header's own: never the timeline's drag or a selection.
    e.preventDefault()
    e.stopPropagation()
    const body = bodyRef.current
    const zoom = body && body.offsetWidth > 0 ? body.getBoundingClientRect().width / body.offsetWidth : 1
    const from = dayKey(axis.start)
    scrollRef.current = { pointerId: e.pointerId, startX: e.clientX, from, pxPerWeek: axis.dayWidth * 7 * zoom, now: from }
    setScrolling(true)
  }

  /** Brings dates lying outside the window into it: their first day in its second week. */
  const jump = span ? (dates: MapDates) => { useMapsStore.getState().setTimelineSpan(timelineId, spanAt(span.scale, dayOf(firstDay(dates)), weekStartsOn)) } : undefined

  /** What mark `id` (dated `dates` as stored) is dragged by. */
  const gripOf = (id: string, dates: MapDates): MarkGrip => ({
    dates: drag?.id === id ? drag.dates : dates,
    dragging: drag?.id === id ? drag.grip : null,
    onGrip: (e, grip) => {
      // With the Hand tool or Space held, the press pans the canvas, as anywhere on it.
      if (e.button !== 0 || pressPans(e.currentTarget)) return
      // The mark's own: never the timeline's drag or a selection.
      e.preventDefault()
      e.stopPropagation()
      const body = bodyRef.current
      const zoom = body && body.offsetWidth > 0 ? body.getBoundingClientRect().width / body.offsetWidth : 1
      const next: MarkDrag = { id, grip, from: dates, pointerId: e.pointerId, startX: e.clientX, pxPerDay: axis.dayWidth * zoom, dates }
      dragRef.current = next
      setDrag(next)
    },
  })

  return (
    <div
      ref={bodyRef}
      className={styles.timelineBody}
      style={{ '--axis-width': `${axis.width}px` } as CSSProperties}
      data-timeline-axis-start={dayKey(axis.start)}
      data-timeline-day-width={axis.dayWidth}
      data-timeline-dragging={drag ? drag.grip : undefined}
      data-timeline-window={span?.scale}
      data-timeline-scrolling={scrolling ? '' : undefined}
    >
      <div className={styles.timelineScale}>
        <span className={styles.timelineLabel} />
        <div className={styles.timelineTrack} data-timeline-scale="" data-tooltip={span ? 'Drag to move through time' : undefined} onPointerDown={onScalePress}>
          {axis.months.map((m) => <span key={`m${m.x}`} className={styles.timelineMonth} style={{ left: m.x }}>{m.label}</span>)}
          {axis.dayLabels && axis.weeksAt.map((w) => <span key={`d${w.x}`} className={styles.timelineDay} style={{ left: w.x }}>{w.day}</span>)}
        </div>
      </div>
      <div className={styles.timelineRows}>
        {/* The week lines and today's, under the rows. */}
        <div className={styles.timelineGrid} aria-hidden="true">
          {axis.weeksAt.map((w) => <span key={w.x} className={styles.timelineWeek} style={{ left: w.x }} />)}
          {axis.todayX !== null && <span className={styles.timelineToday} style={{ left: axis.todayX }} data-timeline-today="" />}
        </div>
        {groups.map((g) => (
          <div key={g.key} role="group" aria-label={g.title}>
            <div className={styles.timelineGroup} data-timeline-group={g.partId ?? ''}>
              <span className={styles.timelineLabel}><span className={styles.timelineGroupName}>{g.title}</span></span>
              <span className={styles.timelineTrack}>{g.dates && g.partId !== null && <Bracket axis={axis} grip={gripOf(g.partId, g.dates)} />}</span>
            </div>
            {g.rows.map((r) => <Row key={r.node.id} row={r} axis={axis} grip={gripOf(r.node.id, r.dates)} jump={jump} />)}
          </div>
        ))}
      </div>
    </div>
  )
}

/** One dated item: its number, its task square or its type (a task's type after its square), its words, and its bar or diamond (dragged by `grip`; a task's: look-only). */
function Row({ row, axis, grip, jump }: { row: TimelineRow; axis: TimelineAxis; grip: MarkGrip; jump?: (dates: MapDates) => void }) {
  const { map, kinds, tasks } = useCanvas()
  const { node: item } = row
  const kind = kinds.find((k) => k.id === item.kindId)
  const color = item.color ?? kind?.color
  const task = tasks.get(item.id) ?? null
  const at = placeOnAxis(axis, task ? row.dates : grip.dates)
  // Dates the window does not reach: an arrow at that edge brings them into view.
  const off = jump && grip.dragging === null ? offAxis(axis, row.dates) : null
  const tint = color ? ({ '--bar': color } as CSSProperties) : undefined
  // Lights the item where it sits (or the box it is collapsed into), as a lit line's end.
  const light = (e: ReactPointerEvent<HTMLElement>, on: boolean) => lightNode(e.currentTarget, on ? shownEnd(map, item.id) : null)
  return (
    <div
      className={styles.timelineRow}
      {...{ [TIMELINE_ROW_ATTR]: item.id }}
      data-dates={row.dates.start && row.dates.end ? `${row.dates.start}/${row.dates.end}` : firstDay(row.dates)}
      onPointerEnter={(e) => light(e, true)}
      onPointerLeave={(e) => light(e, false)}
    >
      <span
        className={styles.timelineLabel}
        {...taskLineProps(task)}
        // A task's words or label, double-clicked (not its square): the task details, as on a task row.
        onDoubleClick={(e) => {
          if (!task || (e.target instanceof Element && e.target.closest('[data-map-task-square]'))) return
          e.stopPropagation()
          if (task.live) openTask(task.id)
        }}
      >
        {row.step !== undefined && <span className={styles.step}>{row.step}</span>}
        {task && <MapTaskSquare task={task} />}
        {(kind || !task) && (
          <span className={`${styles.kind} ${task ? '' : styles.lead}`} style={kind ? { color: kind.color } : undefined}>
            {kind ? <MapKindMark kind={kind} /> : <span className={styles.dot} />}
          </span>
        )}
        <button
          type="button"
          tabIndex={-1}
          className={`${styles.timelineWords} ${taskWordsClass(task)}`}
          data-tooltip={task ? task.title : item.text || undefined}
          onClick={() => useMapDialogsStore.getState().revealNode(map.id, item.id, true)}
        >
          {task ? <span className={TASK_TEXT_CLASS}>{task.title}</span> : item.text || 'Item'}
        </button>
      </span>
      <span className={styles.timelineTrack}>
        {off && jump && (
          <button
            type="button"
            tabIndex={-1}
            className={`${styles.timelineOff} ${off === 'after' ? styles.timelineOffAfter : ''}`}
            data-timeline-off={off}
            aria-label={`${off === 'before' ? 'Earlier' : 'Later'}: ${fullDates(row.dates)}`}
            data-tooltip={`${off === 'before' ? 'Earlier' : 'Later'} · ${fullDates(row.dates)}`}
            onClick={() => jump(row.dates)}
          >
            {off === 'before' ? <ChevronLeftIcon /> : <ChevronRightIcon />}
          </button>
        )}
        {task
          ? (
            // A task's dates are its task's: its mark is look-only.
            <span
              className={`${'mid' in at ? styles.timelineDiamond : styles.timelineBar} ${styles.timelineFixed}`}
              style={'mid' in at ? { left: at.mid, ...tint } : { left: at.x, width: at.w, ...tint }}
              data-timeline-mark={'mid' in at ? 'day' : 'bar'}
              data-tooltip={`The task’s dates · ${fullDates(row.dates)}`}
            />
          )
          : 'mid' in at
            ? <span className={styles.timelineDiamond} style={{ left: at.mid, ...tint }} data-timeline-mark="day" data-dragging={grip.dragging ?? undefined} onPointerDown={(e) => grip.onGrip(e, 'move')} />
            : (
              <span className={styles.timelineBar} style={{ left: at.x, width: at.w, ...tint }} data-timeline-mark="bar" data-dragging={grip.dragging ?? undefined} onPointerDown={(e) => grip.onGrip(e, 'move')}>
                <Ends grip={grip} />
              </span>
            )}
      </span>
    </div>
  )
}

/** A bar's two ends: each dragged moves its date alone. */
function Ends({ grip }: { grip: MarkGrip }) {
  return (
    <>
      <span className={`${styles.timelineEnd} ${styles.timelineEndStart}`} data-timeline-end="start" onPointerDown={(e) => grip.onGrip(e, 'start')} />
      <span className={`${styles.timelineEnd} ${styles.timelineEndEnd}`} data-timeline-end="end" onPointerDown={(e) => grip.onGrip(e, 'end')} />
    </>
  )
}

/** A part's own dates on its line: a thin bracket (one day: a short tick), dragged as a bar is. */
function Bracket({ axis, grip }: { axis: TimelineAxis; grip: MarkGrip }) {
  const at = placeOnAxis(axis, grip.dates)
  const style = 'mid' in at ? { left: at.mid - 3, width: 6 } : { left: at.x, width: at.w }
  return (
    <span className={styles.timelineBracket} style={style} data-timeline-mark="bracket" data-dragging={grip.dragging ?? undefined} onPointerDown={(e) => grip.onGrip(e, 'move')}>
      {!('mid' in at) && <Ends grip={grip} />}
    </span>
  )
}
