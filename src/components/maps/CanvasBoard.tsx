import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import type { MapBoardField, MapNode, MapPoint } from '../../models/maps/map-doc'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useStatusStore } from '../../stores/status-store'
import { setMapStatus } from '../../services/maps/map-status'
import { BOARD_LANE_WIDTH, laneColumns, readBoard, restLaneName, type BoardRead } from '../../utils/maps/map-board'
import { shownEnd } from '../../utils/maps/map-links'
import { boardBoxes, mapTables } from '../../utils/maps/map-tables'
import { LayoutIcon, MoreIcon } from '../shared/icons'
import { StatusMark } from '../shared/StatusMark'
import { Chevron, Words } from './CanvasNodes'
import { BOARD_ATTR, BOARD_CARD_ATTR, GRAB_ATTR, OBJECT_ATTR, TOP_ATTR, lightNode, nodeIdOf, pressPans, useCanvas, type BoardPick, mainPress, pointIn } from './canvas-context'
import { MapKindMark } from './MapKindGlyph'
import { MapTaskSquare } from './MapTaskSquare'
import { onTaskControl, openTask, statusOf, TASK_TEXT_CLASS, taskLineProps, taskWordsClass } from './map-task'
import styles from './MapBoard.module.css'
import canvasStyles from './MapCanvas.module.css'

/** How far (screen pixels) a press on a card travels before the card is dragged. */
const DRAG_START = 4

/**
 * A board on the canvas: a titled box among the parts and notes (dragged by
 * its header or its body, pushed and settled as a part is) that reads one
 * box (`utils/maps/map-board`) and draws its items as cards in lanes, one
 * per option of a table's column, per status or per type, in rows by the
 * boxes inside it. A card dragged onto another lane gets what that lane is:
 * its row's cell, its status (a task's: the task's) or its type (one undo step); it stays where it is in the table. Pointing at a card
 * lights its row in the table and pointing at the row lights the card; a
 * click on a card puts the caret in its item, a double-click on a task's
 * card opens the task, and a right-click opens that item's menu (the
 * canvas's). Its own menu is on its title bar's button. Collapsed, it is
 * its header alone.
 */
export function CanvasBoard({ node }: { node: MapNode }) {
  const { map, kids, kinds, tasks, selection, marked, api } = useCanvas()
  const statuses = useStatusStore((s) => s.statuses)
  const board = useMemo(() => readBoard(map, kids, node, { statuses, kinds, statusOf: (n) => statusOf(n, tasks.get(n.id)) }), [map, kids, node, statuses, kinds, tasks])
  const selected = selection.has(node.id)
  const isMarked = marked === node.id
  const cls = [canvasStyles.box, canvasStyles.wide, node.folded ? canvasStyles.folded : '', selected ? canvasStyles.selected : '', isMarked ? canvasStyles.marked : ''].join(' ')
  return (
    <section
      className={cls}
      {...{ [OBJECT_ATTR]: node.id, [BOARD_ATTR]: node.id }}
      data-selected={selected ? '' : undefined}
      data-marked={isMarked ? '' : undefined}
      data-board-state={board.state}
      aria-label={node.text || 'Board'}
    >
      <header className={canvasStyles.head} {...{ [GRAB_ATTR]: node.id }}>
        <Chevron node={node} has />
        {/* The app's three columns, as the tool's button. */}
        <span className={canvasStyles.timelineIcon} aria-hidden="true"><LayoutIcon /></span>
        <Words node={node} placeholder="Board" label="Board" />
        {api.interactive && (
          <button
            type="button"
            className={canvasStyles.objectMore}
            tabIndex={-1}
            aria-label="Board menu"
            aria-haspopup="menu"
            data-map-control=""
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation()
              const r = e.currentTarget.getBoundingClientRect()
              api.openItemMenu(node.id, r.left, r.bottom + 4)
            }}
          >
            <MoreIcon />
          </button>
        )}
      </header>
      {!node.folded && (board.state === 'drawn' ? <BoardLanes node={node} board={board} /> : <BoardEmpty node={node} board={board} />)}
    </section>
  )
}

/** A pick named in a board's empty state: a quiet button that opens its menu under itself. */
function Pick({ node, pick, children }: { node: MapNode; pick: BoardPick; children: ReactNode }) {
  const { api } = useCanvas()
  return (
    <button
      type="button"
      className={canvasStyles.objectPick}
      tabIndex={-1}
      aria-haspopup="menu"
      data-map-control=""
      data-board-pick={pick}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation()
        api.openBoardPick(node.id, pick, e.currentTarget)
      }}
    >
      {children}
    </button>
  )
}

/** A board with no lanes to draw: why, in a quiet line, with the pick it waits for. */
function BoardEmpty({ node, board }: { node: MapNode; board: Exclude<BoardRead, { state: 'drawn' }> }) {
  const { map, kids, api } = useCanvas()
  if (board.state === 'table') {
    return (
      <div className={canvasStyles.objectEmpty} data-board-empty="table">
        {mapTables(map, kids).length + boardBoxes(map).length > 0
          ? <Pick node={node} pick="table"><span>Pick a box…</span></Pick>
          : (
            <>
              <span>No box on this map</span>
              <button
                type="button"
                className={canvasStyles.objectPick}
                tabIndex={-1}
                data-map-control=""
                data-object-new-table=""
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation()
                  api.newTableFor(node.id)
                }}
              >
                <span>New table</span>
              </button>
            </>
          )}
      </div>
    )
  }
  if (laneColumns(board.table).length === 0) {
    return <div className={canvasStyles.objectEmpty} data-board-empty="options"><span>No column with options in {board.table.text.trim() || 'the table'}</span> <Pick node={node} pick="lanes"><span>Lanes from…</span></Pick></div>
  }
  return (
    <div className={canvasStyles.objectEmpty} data-board-empty="lanes">
      <Pick node={node} pick="lanes"><span>Lanes from: pick a column…</span></Pick>
    </div>
  )
}

/** A press on a card, and the drag it becomes once it has traveled `DRAG_START`. */
interface CardPress {
  id: string
  /** The lane the card is in. */
  from: number
  pointerId: number
  startX: number
  startY: number
  /** Where on the card the pointer holds it, and how wide it is (canvas units). */
  held: MapPoint
  width: number
}

/** A card being dragged: where its ghost is drawn in the lanes' frame, and the lane under the pointer (null: none). */
interface CardDrag {
  id: string
  from: number
  left: number
  top: number
  width: number
  over: number | null
}

/** The lanes: a header per lane, then each row's cards under them; a card is dragged from lane to lane here. */
function BoardLanes({ node, board }: { node: MapNode; board: Extract<BoardRead, { state: 'drawn' }> }) {
  const { map, api } = useCanvas()
  const frameRef = useRef<HTMLDivElement>(null)
  const [lit, setLit] = useState<string | null>(null)
  const [pressed, setPressed] = useState<string | null>(null)
  const [drag, setDrag] = useState<CardDrag | null>(null)
  const press = useRef<CardPress | null>(null)
  const dragging = useRef(false)
  /** A drag just ended: the click that follows it is not a click on a card. */
  const dragged = useRef(false)
  const lanes = useRef(board.lanes)
  useEffect(() => { lanes.current = board.lanes })

  const named = board.byBox && board.rows.some((r) => r.box !== null)
  const cards = useMemo(() => new Map(board.rows.flatMap((r) => r.lanes.flat()).map((c) => [c.id, c])), [board.rows])

  // Pointing at a row of the table lights its card here.
  useEffect(() => {
    const frame = frameRef.current
    const own = frame?.closest(`[${TOP_ATTR}]`)
    const world = own?.parentElement
    if (!frame || !own || !world || !api.interactive) return
    const over = (e: Event) => {
      const target = e.target
      if (!(target instanceof Element)) return
      const id = own.contains(target) ? null : nodeIdOf(target)
      setLit(id !== null && cards.has(id) ? id : null)
    }
    const out = () => setLit(null)
    world.addEventListener('pointerover', over)
    world.addEventListener('pointerleave', out)
    return () => {
      world.removeEventListener('pointerover', over)
      world.removeEventListener('pointerleave', out)
    }
  }, [cards, api.interactive])

  // A press on a card: followed on the window until it is let go, so the canvas never takes it for its own.
  useEffect(() => {
    if (pressed === null) return
    let last: MapPoint | null = null
    /** The lane under a client point: by where it is across the lanes, anywhere down the board; null outside it. */
    const laneAt = (x: number, y: number): number | null => {
      const frame = frameRef.current
      if (!frame) return null
      const f = frame.getBoundingClientRect()
      if (x < f.left || x >= f.right || y < f.top || y >= f.bottom) return null
      const heads = [...frame.querySelectorAll('[data-board-lane], [data-board-unassigned-lane]')]
      const at = heads.findIndex((el) => {
        const r = el.getBoundingClientRect()
        return x >= r.left && x < r.right
      })
      const lane = lanes.current[at]
      // A card is let go on the last lane only where that means having no status or type; a cell keeps its words.
      return !lane || (lane.unassigned && lane.value === undefined) ? null : at
    }
    const end = () => {
      press.current = null
      dragging.current = false
      setPressed(null)
      setDrag(null)
    }
    /** Draws the card under client point `x`, `y`. */
    const follow = (p: CardPress, x: number, y: number) => {
      const frame = frameRef.current
      if (!frame) return
      last = { x, y }
      const at = pointIn(frame, x, y)
      setDrag({ id: p.id, from: p.from, left: at.x - p.held.x, top: at.y - p.held.y, width: p.width, over: laneAt(x, y) })
    }
    const onMove = (e: PointerEvent) => {
      const p = press.current
      if (!p || p.pointerId !== e.pointerId) return
      if (!dragging.current && Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < DRAG_START) return
      dragging.current = true
      e.preventDefault()
      follow(p, e.clientX, e.clientY)
    }
    // The canvas panned or zoomed under the drag (it says so as a scroll): the card stays under the pointer.
    const onScroll = () => { if (press.current && dragging.current && last) follow(press.current, last.x, last.y) }
    const onUp = (e: PointerEvent) => {
      const p = press.current
      if (!p || p.pointerId !== e.pointerId) return
      const wasDragged = dragging.current
      end()
      if (!wasDragged) return
      // The click this release makes, if it makes one, is the drag's end and nothing more.
      dragged.current = true
      window.setTimeout(() => { dragged.current = false }, 0)
      if (e.type !== 'pointerup') return
      const over = laneAt(e.clientX, e.clientY)
      const lane = over === null || over === p.from ? undefined : lanes.current[over]
      if (!lane || useMapsStore.getState().openMapId !== map.id) return
      if (lane.value === undefined) {
        useMapsStore.getState().moveBoardCard(node.id, p.id, lane.option)
      } else if (board.by === 'status') void setMapStatus([p.id], lane.value)
      else useMapsStore.getState().setNodeKind(p.id, lane.value)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !dragging.current) return
      e.preventDefault()
      e.stopPropagation()
      end()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    window.addEventListener('blur', end)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('blur', end)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [pressed, map.id, node.id, board.by])

  /**
   * A press on the card of `item` in lane `lane`: the card's own, never the board's drag or a selection. With
   * the Hand tool or Space held it pans the canvas, as anywhere on it.
   */
  const grip = (e: ReactPointerEvent<HTMLElement>, item: MapNode, lane: number) => {
    if (!mainPress(e) || !api.interactive || onTaskControl(e.target as Element) || pressPans(e.currentTarget)) return
    e.preventDefault()
    e.stopPropagation()
    press.current = { id: item.id, from: lane, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, held: pointIn(e.currentTarget, e.clientX, e.clientY), width: e.currentTarget.offsetWidth }
    dragging.current = false
    setPressed(item.id)
  }

  /** A card pointed at: its item is lit where it sits (or the box it is collapsed into). */
  const point = (el: Element, id: string | null) => lightNode(el, id === null ? null : shownEnd(map, id))
  /** A click on a card: its item shown where it sits, the caret in its words. */
  const pick = (item: MapNode) => useMapDialogsStore.getState().revealNode(map.id, item.id, false, { start: item.text.length })

  const columns = `${named ? 'fit-content(112px) ' : ''}repeat(${board.lanes.length}, ${BOARD_LANE_WIDTH}px)`
  const first = named ? 2 : 1
  const rest = restLaneName(board.by)
  const dragCard = drag ? cards.get(drag.id) : undefined
  return (
    <div className={styles.body} data-board-body="">
      <div
        ref={frameRef}
        className={styles.frame}
        style={{ gridTemplateColumns: columns, gridTemplateRows: `auto repeat(${board.rows.length}, auto)` }}
        data-board-dragging={drag ? '' : undefined}
        // A drag's end makes no click of its own.
        onClickCapture={(e) => {
          if (!dragged.current) return
          dragged.current = false
          e.stopPropagation()
          e.preventDefault()
        }}
      >
        {board.lanes.map((lane, i) => (
          <div
            key={lane.unassigned ? '__unassigned' : i}
            className={`${styles.laneHead} ${lane.unassigned ? styles.unassignedHead : ''}`}
            style={{ gridColumn: first + i, gridRow: 1 }}
            data-first-lane={i === 0 ? '' : undefined}
            data-board-lane={lane.unassigned ? undefined : lane.option}
            data-board-unassigned-lane={lane.unassigned ? '' : undefined}
            data-count={lane.count}
            data-color={lane.color ?? undefined}
          >
            <LaneMark lane={lane} by={board.by} />
            <span className={styles.laneName} data-tooltip={lane.option}>{lane.option}</span>
            <span className={styles.laneCount} aria-label={`${lane.count} ${lane.count === 1 ? 'card' : 'cards'}`}>{lane.count}</span>
            {board.totalMetric !== null && lane.totalText !== undefined && (
              <span
                className={`${styles.laneTotal} ${lane.total === null ? styles.laneTotalEmpty : ''}`}
                data-board-lane-total={lane.total === null ? '' : lane.totalText}
                data-total-empty={lane.total === null ? '' : undefined}
                aria-label={`${board.totalMetric.fn === 'sum' ? 'Sum' : 'Average'} of ${board.totalMetric.column.name}: ${lane.total === null ? 'no numeric values' : lane.totalText}`}
              >
                {lane.totalText}
              </span>
            )}
          </div>
        ))}
        {board.rows.map((row, r) => (
          <Fragment key={row.box?.id ?? ''}>
            {named && (
              <div className={styles.rowName} style={{ gridRow: r + 2 }} data-board-row={row.box?.id ?? ''}>
                {row.box && <span data-tooltip={row.box.text || undefined}>{row.box.text.trim() || 'Box'}</span>}
              </div>
            )}
            {row.lanes.map((items, i) => {
              const lane = board.lanes[i]
              return (
                <div
                  key={lane?.unassigned ? '__unassigned' : i}
                  className={`${styles.cell} ${lane?.unassigned ? styles.unassignedCell : ''}`}
                  style={{ gridColumn: first + i, gridRow: r + 2 }}
                  data-first-lane={i === 0 ? '' : undefined}
                  data-board-cell={lane?.unassigned ? undefined : (lane?.option ?? '')}
                  data-board-unassigned-cell={lane?.unassigned ? '' : undefined}
                  data-row={row.box?.id ?? ''}
                >
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className={styles.card}
                      {...{ [BOARD_CARD_ATTR]: item.id }}
                      data-board-lit={lit === item.id ? '' : undefined}
                      data-dragging={drag?.id === item.id ? '' : undefined}
                      onPointerEnter={(e) => point(e.currentTarget, item.id)}
                      onPointerLeave={(e) => point(e.currentTarget, null)}
                      onPointerDown={(e) => grip(e, item, i)}
                      onClick={(e) => { if (!onTaskControl(e.target as Element)) pick(item) }}
                    >
                      <CardFace item={item} unmatched={lane?.unassigned ? board.unmatchedText.get(item.id) : undefined} />
                    </div>
                  ))}
                </div>
              )
            })}
          </Fragment>
        ))}
        {drag && drag.over !== null && drag.over !== drag.from && (
          <div className={styles.target} style={{ gridColumn: first + drag.over, gridRow: '1 / -1' }} data-board-target={board.lanes[drag.over]?.option ?? ''} />
        )}
        {drag && dragCard && (
          <div className={`${styles.card} ${styles.ghost}`} style={{ left: drag.left, top: drag.top, width: drag.width }} data-board-ghost="" aria-hidden="true">
            <CardFace item={dragCard} />
          </div>
        )}
      </div>
      {(board.totalMetric !== null || (!board.showUnassigned && board.unassignedCount > 0)) && (
        <div className={styles.footer} data-board-footer="">
          {board.totalMetric !== null && (
            <span className={styles.metricNote} data-board-total-label="">
              {board.totalMetric.fn === 'sum' ? 'Sum' : 'Average'} of {board.totalMetric.column.name}
            </span>
          )}
          {!board.showUnassigned && board.unassignedCount > 0 && (
            api.interactive ? (
              <button
                type="button"
                className={styles.unassignedToggle}
                data-board-unassigned-count={board.unassignedCount}
                aria-label={`${board.unassignedCount} ${rest.toLowerCase()}: show the ${rest} lane`}
                onMouseDown={(e) => e.preventDefault()}
                // The press is the button's own: it neither selects nor drags the board. With the Hand tool or Space held it pans the canvas.
                onPointerDown={(e) => { if (!pressPans(e.currentTarget)) e.stopPropagation() }}
                onClick={(e) => {
                  e.stopPropagation()
                  if (pressPans(e.currentTarget)) return
                  // Pressed by key, the button goes with what it showed: the keys are the page's again.
                  if (document.activeElement === e.currentTarget) api.toPage()
                  if (useMapsStore.getState().openMapId === map.id) useMapsStore.getState().setBoardUnassigned(node.id, true)
                }}
              >
                {board.unassignedCount} {rest.toLowerCase()}
              </button>
            ) : (
              <span className={styles.unassignedNote} data-board-unassigned-count={board.unassignedCount}>
                {board.unassignedCount} {rest.toLowerCase()}
              </span>
            )
          )}
        </div>
      )}
    </div>
  )
}

/** What a lane is, before its name: its status's or type's mark, or a dot in its option's color. */
function LaneMark({ lane, by }: { lane: Extract<BoardRead, { state: 'drawn' }>['lanes'][number]; by: MapBoardField | null }) {
  const { kinds } = useCanvas()
  const status = useStatusStore((s) => (by === 'status' ? s.statuses.find((x) => x.id === lane.value) : undefined))
  if (lane.color === null) return null
  const kind = by === 'type' ? kinds.find((k) => k.id === lane.value) : undefined
  if (status || kind) {
    return <span className={styles.laneMark} style={{ color: lane.color }} aria-hidden="true">{status ? <StatusMark status={status} filled /> : kind && <MapKindMark kind={kind} />}</span>
  }
  return <span className={styles.laneDot} style={{ background: lane.color }} aria-hidden="true" />
}

/** A card's face, drawn as its item's line is in a box: a task's square, its type's glyph or a bullet, then its words (a task's: its title, with a task row's done look). */
function CardFace({ item, unmatched }: { item: MapNode; unmatched?: string }) {
  const { kinds, tasks } = useCanvas()
  const kind = kinds.find((k) => k.id === item.kindId)
  const task = tasks.get(item.id) ?? null
  const tint: CSSProperties | undefined = kind ? { color: kind.color } : undefined
  return (
    <>
      <span
        className={styles.face}
        {...taskLineProps(task)}
        // A task's card double-clicked (not its square): the task details, as on a task row.
        onDoubleClick={(e) => {
          if (!task || onTaskControl(e.target as Element)) return
          e.stopPropagation()
          if (task.live) openTask(task.id)
        }}
      >
        {task && <MapTaskSquare task={task} />}
        {(kind || !task) && (
          <span className={`${canvasStyles.kind} ${styles.lead} ${task ? '' : canvasStyles.lead}`} style={tint}>
            {kind ? <MapKindMark kind={kind} /> : <span className={canvasStyles.dot} />}
          </span>
        )}
        <span className={`${canvasStyles.words} ${taskWordsClass(task)}`}>
          {task ? <span className={TASK_TEXT_CLASS}>{task.title}</span> : item.text || 'Item'}
        </span>
      </span>
      {unmatched !== undefined && (
        <span className={styles.unmatchedTag} data-board-unmatched="" data-tooltip={`Unrecognized option: ${unmatched}`}>
          {unmatched}
        </span>
      )}
    </>
  )
}
