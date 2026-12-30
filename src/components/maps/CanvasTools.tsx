import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ChevronDownIcon, LayoutIcon, LinkIcon, WidgetKindIcon } from '../shared/icons'
import { useUndoStore } from '../../stores/undo-store'
import { TOOL_KEYS, type CanvasTool } from '../../utils/maps/canvas-keys'
import { mainPress } from './canvas-context'
import styles from './MapCanvas.module.css'

/** Marks the Canvas's tool palette (what a press, a right-click or a drop on it is not the canvas's). */
export const TOOLS_ATTR = 'data-canvas-tools'

/** How far (screen pixels) a press on a tool travels before it is dragged out onto the canvas. */
const DRAG_START = 4

/** Room (screen pixels) kept between the palette and the app's undo bar while the bar shows over it. */
const LIFT_CLEAR = 8

/**
 * How far (screen pixels) palette `tools` must lift to clear the app's undo
 * bar while it floats at the window's foot over it; 0 when it shows
 * elsewhere (or not at all). Its resting place is read without the lift.
 */
function liftOver(tools: HTMLElement): number {
  const bar = document.querySelector<HTMLElement>('[data-snackbar-live] > *')
  if (!bar || getComputedStyle(bar).position !== 'fixed') return 0
  const t = tools.getBoundingClientRect()
  const lift = parseFloat(getComputedStyle(tools).getPropertyValue('--tools-lift')) || 0
  const restBottom = t.bottom + lift
  const b = bar.getBoundingClientRect()
  // Its own transform may still be gliding in: its resting top is its foot's offset and its height.
  const barTop = window.innerHeight - (parseFloat(getComputedStyle(bar).bottom) || 0) - bar.offsetHeight
  const across = b.left < t.right && t.left < b.right
  return across && restBottom > barTop ? Math.ceil(restBottom - barTop + LIFT_CLEAR) : 0
}

/** The tools that place a thing: a click arms them, a drag drops one where it is let go. */
const PLACING: ReadonlySet<CanvasTool> = new Set(['part', 'note', 'table', 'timeline', 'chart', 'board'])

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg width={14} height={14} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  )
}

/**
 * The glyphs the app's icon family has no word for, drawn in its line style
 * (16×16, stroke 1.6, round): the pointer, the hand and a part's titled box.
 * A table is a grid under a heading row. A note is the Notes widget's page, a timeline the calendar, a chart the
 * scatter plot, a board the layout's three columns, a line the link.
 */
const ICONS: Readonly<Record<CanvasTool, ReactNode>> = {
  select: <Glyph><path d="M4 2.5v10.25l2.75-2.6 1.9 4.1 1.75-.8-1.9-4.05h3.75z" /></Glyph>,
  hand: (
    <Glyph>
      <path d="M5.5 8.5V4a1 1 0 0 1 2 0v3.5M7.5 7V3a1 1 0 0 1 2 0v4.5M9.5 7.25V4.25a1 1 0 0 1 2 0v5.25c0 2.4-1.6 4-3.9 4h-.6c-1.4 0-2.4-.6-3.1-1.8L2.6 9.4a1 1 0 0 1 1.65-1.1l1.25 1.5" />
    </Glyph>
  ),
  part: <Glyph><rect x="2" y="2.5" width="12" height="11" rx="2" /><path d="M2 6h12M4.75 8.75h5M4.75 11h3.5" /></Glyph>,
  // A sticky note, its corner turned: never mistaken for a part's titled box.
  note: <Glyph><path d="M3 2.5h10v7l-4 4H3z" /><path d="M13 9.5H9v4" /></Glyph>,
  table: <Glyph><rect x="2" y="2.5" width="12" height="11" rx="2" /><path d="M2 6.25h12M2 9.9h12M6.5 6.25v7.25" /></Glyph>,
  timeline: <WidgetKindIcon kind="calendar" />,
  chart: <WidgetKindIcon kind="neglect" />,
  board: <LayoutIcon />,
  line: <LinkIcon size={14} />,
}

const NAMES: Readonly<Record<CanvasTool, string>> = {
  select: 'Select',
  hand: 'Hand',
  part: 'Box',
  note: 'Note',
  table: 'Table',
  timeline: 'Timeline',
  chart: 'Chart',
  board: 'Board',
  line: 'Line',
}

/** A tool’s icon, for a menu entry that does what the tool does. */
export function ToolIcon({ tool }: { tool: CanvasTool }) {
  return ICONS[tool]
}

const GROUPS: readonly (readonly CanvasTool[])[] = [['select', 'hand'], ['part', 'note', 'table', 'line']]
const INSERT: readonly CanvasTool[] = ['timeline', 'chart', 'board']

/**
 * The Canvas's tool palette, floating at its bottom center: Select and Hand,
 * then Box, Note, Table and Line. Insert reveals Timeline, Chart and Board. Each tool's
 * tooltip names it and its key; the tool armed shows pressed. A click on
 * Box, Note, Table, Timeline, Chart or Board arms it (the canvas places one at the next press), and a press
 * dragged out from it drops one where it is let go (`onDrag` follows the
 * pointer, `onDrop` places it). Line arms Connect to…'s pointing mode. While
 * the app's undo bar shows over it, it lifts clear of the bar (a short
 * eased move) and comes back when the bar goes. `hint` is a quiet line over
 * it (a status, so a screen reader says it).
 */
export function CanvasTools({ tool, hint, onTool, onDrag, onDrop, actions }: {
  actions?: ReactNode
  tool: CanvasTool
  /** What the canvas waits for (the Line tool armed, a line's other end to point at): said over the palette. */
  hint?: string
  onTool: (tool: CanvasTool) => void
  /** A placing tool being dragged out: where the pointer is (client pixels), or null when it is let go. */
  onDrag: (tool: CanvasTool, at: { x: number; y: number } | null) => void
  /** A placing tool let go at a client point, after a drag. */
  onDrop: (tool: CanvasTool, at: { x: number; y: number }) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const insert = useRef<HTMLButtonElement>(null)
  const showInsert = expanded || INSERT.includes(tool)
  const press = useRef<{ tool: CanvasTool; pointerId: number; x: number; y: number; dragging: boolean } | null>(null)
  /** A drag out just ended on this button: its click is not a click. */
  const dragged = useRef(false)
  const handlers = useRef({ onDrag, onDrop })
  useEffect(() => { handlers.current = { onDrag, onDrop } })

  // Clear of the undo bar while it shows (read from the undo store; its place read from the page).
  const rootRef = useRef<HTMLDivElement>(null)
  const snackbar = useUndoStore((s) => s.snackbar)
  const [lift, setLift] = useState(0)
  const hasActions = !!actions
  useLayoutEffect(() => {
    const el = rootRef.current
    if (!el) return
    const measure = () => setLift(snackbar ? liftOver(el) : 0)
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [snackbar, hasActions, showInsert])

  useEffect(() => {
    if (!expanded) return
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setExpanded(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || press.current?.dragging) return
      event.preventDefault()
      if (rootRef.current?.contains(document.activeElement)) insert.current?.focus()
      setExpanded(false)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', escape, true)
    }
  }, [expanded])

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const p = press.current
      if (!p || p.pointerId !== e.pointerId) return
      if (!p.dragging && Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_START) return
      p.dragging = true
      handlers.current.onDrag(p.tool, { x: e.clientX, y: e.clientY })
    }
    const onUp = (e: PointerEvent) => {
      const p = press.current
      if (!p || p.pointerId !== e.pointerId) return
      press.current = null
      if (!p.dragging) return
      setExpanded(false)
      dragged.current = true
      handlers.current.onDrag(p.tool, null)
      if (e.type === 'pointerup') handlers.current.onDrop(p.tool, { x: e.clientX, y: e.clientY })
    }
    const onKey = (e: KeyboardEvent) => {
      const p = press.current
      if (e.key !== 'Escape' || !p?.dragging) return
      e.preventDefault()
      e.stopPropagation()
      press.current = null
      dragged.current = true
      handlers.current.onDrag(p.tool, null)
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
  }, [])

  const position = lift > 0 ? ({ '--tools-lift': `${lift}px` } as CSSProperties) : undefined
  if (actions) return <div ref={rootRef} className={styles.tools} style={position}>{actions}</div>
  return (
    <div
      ref={rootRef}
      className={styles.tools}
      role="toolbar"
      aria-label="Tools"
      style={position}
      data-lifted={lift > 0 ? '' : undefined}
      {...{ [TOOLS_ATTR]: '' }}
    >
      <div className={styles.toolHint} role="status" data-canvas-tool-hint="">{hint}</div>
      {(showInsert ? [...GROUPS, INSERT] : GROUPS).map((group, i) => (
        <div key={group.join()} className={styles.toolGroup}>
          {i > 0 && <span className={styles.toolDivider} aria-hidden="true" />}
          {group.map((t) => (
            <button
              key={t}
              type="button"
              className={`${styles.toolButton} ${tool === t ? styles.toolOn : ''}`}
              aria-label={NAMES[t]}
              aria-pressed={tool === t}
              data-tooltip={NAMES[t]}
              data-tooltip-shortcut={TOOL_KEYS[t]}
              data-canvas-tool={t}
              // A click leaves the focus on the page, so the canvas's keys answer at once.
              onMouseDown={(e) => e.preventDefault()}
              onPointerDown={(e) => {
                dragged.current = false
                if (!mainPress(e) || !PLACING.has(t)) return
                press.current = { tool: t, pointerId: e.pointerId, x: e.clientX, y: e.clientY, dragging: false }
              }}
              onClick={() => {
                if (dragged.current) {
                  dragged.current = false
                  return
                }
                // A placing tool or Line pressed again lets go of it.
                setExpanded(false)
                onTool(tool === t && t !== 'select' && t !== 'hand' ? 'select' : t)
              }}
            >
              {ICONS[t]}
            </button>
          ))}
        </div>
      ))}
      <button ref={insert} type="button" className={styles.insert} aria-expanded={showInsert} data-tooltip="Insert a timeline, chart or board"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          if (INSERT.includes(tool)) onTool('select')
          setExpanded(!showInsert)
          if (!showInsert && e.detail === 0) requestAnimationFrame(() => {
            rootRef.current?.querySelector<HTMLButtonElement>('[data-canvas-tool="timeline"]')?.focus()
          })
        }}>
        Insert <ChevronDownIcon />
      </button>
    </div>
  )
}
