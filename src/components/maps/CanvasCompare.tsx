import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import type { MapNode } from '../../models/maps/map-doc'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { bestColumns, bestOf, bestOptions, COMPARE_NAMES_WIDTH, COMPARE_OPTION_WIDTH, readCompare, type CompareRead } from '../../utils/maps/map-compare'
import { shownEnd } from '../../utils/maps/map-links'
import { mapTables } from '../../utils/maps/map-tables'
import { MoreIcon } from '../shared/icons'
import { Chevron, OptionActions, Words } from './CanvasNodes'
import { COMPARE_ATTR, COMPARE_OPTION_ATTR, COMPARE_POINT_ATTR, COMPARE_VALUE_ATTR, GRAB_ATTR, OBJECT_ATTR, TOP_ATTR, lightNode, nodeIdOf, pressPans, useCanvas, type ComparePick, mainPress } from './canvas-context'
import { CompareValue } from './CompareValue'
import { CompareGlyph } from './MapBarGlyphs'
import { MapKindMark } from './MapKindGlyph'
import { MapTaskSquare } from './MapTaskSquare'
import { bestWord, compareColumnId } from './map-compare-menu'
import { onTaskControl, openTask, TASK_TEXT_CLASS, taskLineProps, taskWordsClass } from './map-task'
import styles from './MapCompare.module.css'
import canvasStyles from './MapCanvas.module.css'

/**
 * A comparison on the canvas: a titled box among the parts and notes
 * (dragged by its header or its body, pushed and settled as a part is) that
 * reads one table (`utils/maps/map-compare`) and draws rows of it side by
 * side as options: each option's line, its value in each column the
 * comparison draws (`CompareValue`: the table's own cell, edited in place),
 * and the rows under it, its points, with a button per reason type (For,
 * Against, a risk, a question) that adds a row of that type under it in the
 * table. It copies nothing: an option or a point lives in the table, so a
 * click on it puts the caret in its words there, a right-click opens its
 * menu, and pointing at it lights it where it sits (pointing at a row there
 * lights it here). Its own menu is on its title bar's button. Collapsed, it
 * is its header alone.
 */
export function CanvasCompare({ node }: { node: MapNode }) {
  const { map, kids, selection, marked, api } = useCanvas()
  const read = useMemo(() => readCompare(map, kids, node), [map, kids, node])
  const selected = selection.has(node.id)
  const isMarked = marked === node.id
  const cls = [canvasStyles.box, canvasStyles.wide, node.folded ? canvasStyles.folded : '', selected ? canvasStyles.selected : '', isMarked ? canvasStyles.marked : ''].join(' ')
  return (
    <section
      className={cls}
      {...{ [OBJECT_ATTR]: node.id, [COMPARE_ATTR]: node.id }}
      data-selected={selected ? '' : undefined}
      data-marked={isMarked ? '' : undefined}
      data-compare-state={read.state}
      aria-label={node.text || 'Comparison'}
    >
      <header className={canvasStyles.head} {...{ [GRAB_ATTR]: node.id }}>
        <Chevron node={node} has />
        {/* The comparison's glyph, as Compare options… has it. */}
        <span className={canvasStyles.timelineIcon} aria-hidden="true"><CompareGlyph /></span>
        <Words node={node} placeholder="Comparison" label="Comparison" />
        {api.interactive && (
          <button
            type="button"
            className={canvasStyles.objectMore}
            tabIndex={-1}
            aria-label="Comparison menu"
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
      {!node.folded && (read.state === 'drawn' ? <CompareOptions node={node} read={read} /> : <CompareEmpty node={node} read={read} />)}
    </section>
  )
}

/** A pick named in a comparison's empty state: a quiet button that opens its menu under itself. */
function Pick({ node, pick, children }: { node: MapNode; pick: ComparePick; children: ReactNode }) {
  const { api } = useCanvas()
  return (
    <button
      type="button"
      className={canvasStyles.objectPick}
      tabIndex={-1}
      aria-haspopup="menu"
      data-map-control=""
      data-compare-pick={pick}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation()
        api.openComparePick(node.id, pick, e.currentTarget)
      }}
    >
      {children}
    </button>
  )
}

/** A comparison with no option to draw: why, in a quiet line, with the pick it waits for. */
function CompareEmpty({ node, read }: { node: MapNode; read: Exclude<CompareRead, { state: 'drawn' }> }) {
  const { map, kids, api } = useCanvas()
  if (read.state === 'table') {
    return (
      <div className={canvasStyles.objectEmpty} data-compare-empty="table">
        {mapTables(map, kids).length > 0
          ? <Pick node={node} pick="table"><span>Pick a table…</span></Pick>
          : (
            <>
              <span>No table on this map</span>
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
  if (read.picked) {
    return (
      <div className={canvasStyles.objectEmpty} data-compare-empty="picked">
        <Pick node={node} pick="rows"><span>No row picked: pick rows…</span></Pick>
      </div>
    )
  }
  return <div className={canvasStyles.objectEmpty} data-compare-empty="rows">No rows in {read.table.text.trim() || 'the table'}</div>
}

/** The options side by side: a head per option, a line per column with each option's value, then each option's points. */
function CompareOptions({ node, read }: { node: MapNode; read: Extract<CompareRead, { state: 'drawn' }> }) {
  const { map, kids, dates, api } = useCanvas()
  const frameRef = useRef<HTMLDivElement>(null)
  const [lit, setLit] = useState<string | null>(null)
  const drawn = useMemo(() => new Set(read.options.flatMap((o) => [o.id, ...(kids.get(o.id) ?? []).map((p) => p.id)])), [read.options, kids])

  // Pointing at a row of the table lights its option or point here.
  useEffect(() => {
    const frame = frameRef.current
    const own = frame?.closest(`[${TOP_ATTR}]`)
    const world = own?.parentElement
    if (!frame || !own || !world || !api.interactive) return
    const over = (e: Event) => {
      const target = e.target
      if (!(target instanceof Element)) return
      const id = own.contains(target) ? null : nodeIdOf(target)
      setLit(id !== null && drawn.has(id) ? id : null)
    }
    const out = () => setLit(null)
    world.addEventListener('pointerover', over)
    world.addEventListener('pointerleave', out)
    return () => {
      world.removeEventListener('pointerover', over)
      world.removeEventListener('pointerleave', out)
    }
  }, [drawn, api.interactive])

  /** A row drawn here pointed at: it is lit where it sits in the table (or the box it is collapsed into). */
  const point = (el: Element, id: string | null) => lightNode(el, id === null ? null : shownEnd(map, id))
  /** A press on a row drawn here is its own: it neither selects nor drags the comparison. With the Hand tool or Space held it pans. */
  const press = (e: ReactPointerEvent<HTMLElement>) => {
    if (!mainPress(e) || !api.interactive || onTaskControl(e.target as Element) || pressPans(e.currentTarget)) return
    e.preventDefault()
    e.stopPropagation()
  }
  /** A click on a row drawn here: shown where it sits in the table, the caret in its words. */
  const reveal = (row: MapNode) => useMapDialogsStore.getState().revealNode(map.id, row.id, false, { start: row.text.length })
  /** What a row drawn here answers: pointing, a press, a click (not on a task's square). */
  const rowProps = (row: MapNode) => ({
    onPointerEnter: (e: ReactPointerEvent<HTMLElement>) => point(e.currentTarget, row.id),
    onPointerLeave: (e: ReactPointerEvent<HTMLElement>) => point(e.currentTarget, null),
    onPointerDown: press,
    onClick: (e: ReactMouseEvent<HTMLElement>) => { if (api.interactive && !onTaskControl(e.target as Element)) reveal(row) },
  })

  /** Selects the value in line `line` of option `at`; whether there is one. */
  const selectValue = (line: number, at: number): boolean => {
    const option = read.options[at]
    const column = read.columns[line]
    if (!option || !column) return false
    const q = (v: string) => v.replace(/["\\]/g, '\\$&')
    const cell = frameRef.current?.querySelector<HTMLElement>(`[${COMPARE_OPTION_ATTR}="${q(option.id)}"][${COMPARE_VALUE_ATTR}="${q(column.key)}"]`)
    cell?.focus({ preventScroll: true })
    return cell != null
  }

  // Which value each line marks as its best, and the lines that could mark one: those names open the choice.
  const lines = useMemo(() => {
    const can = new Set(bestColumns(read.table, node, read.values).map(compareColumnId))
    return read.columns.map((column) => {
      const best = bestOf(node, column)
      return { column, end: best === null ? null : bestWord(column, best), can: can.has(compareColumnId(column)), best: bestOptions(column, best, read.options, read.values, dates) }
    })
  }, [read, node, dates])

  const named = read.columns.length > 0
  const first = named ? 2 : 1
  const columns = `${named ? `fit-content(${COMPARE_NAMES_WIDTH}px) ` : ''}repeat(${read.options.length}, ${COMPARE_OPTION_WIDTH}px)`
  const pointsRow = read.columns.length + 2
  return (
    <div className={styles.body} data-compare-body="">
      <div ref={frameRef} className={styles.frame} style={{ gridTemplateColumns: columns }}>
        {read.options.map((option, i) => (
          <div
            key={option.id}
            className={styles.head}
            style={{ gridColumn: first + i, gridRow: 1 }}
            data-first={i === 0 ? '' : undefined}
            {...{ [COMPARE_OPTION_ATTR]: option.id }}
            data-compare-lit={lit === option.id ? '' : undefined}
            {...rowProps(option)}
          >
            <RowFace row={option} strong />
          </div>
        ))}
        {lines.map(({ column, end, can, best }, r) => (
          <Fragment key={`${column.kind}:${column.key}`}>
            {named && (
              <div className={styles.name} style={{ gridColumn: 1, gridRow: r + 2 }} data-compare-column={column.key}>
                {can && api.interactive ? (
                  <button
                    type="button"
                    className={styles.nameButton}
                    tabIndex={-1}
                    aria-label={`${column.name}: ${end === null ? 'mark the best value' : `best is ${end.toLowerCase()}`}`}
                    aria-haspopup="menu"
                    data-map-control=""
                    data-tooltip={end === null ? `${column.name}: mark the best value` : `${column.name}: ${end.toLowerCase()} is best`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation()
                      api.openComparePick(node.id, 'best', e.currentTarget, compareColumnId(column))
                    }}
                  >
                    <span className={styles.nameWords}>{column.name}</span>
                    {end !== null && <span className={styles.nameEnd}>{end.toLowerCase()}</span>}
                  </button>
                ) : (
                  <span className={styles.nameLine}>
                    <span className={styles.nameWords} data-tooltip={column.name}>{column.name}</span>
                    {end !== null && <span className={styles.nameEnd}>{end.toLowerCase()}</span>}
                  </span>
                )}
              </div>
            )}
            {read.options.map((option, i) => (
              <CompareValue
                key={option.id}
                table={read.table}
                option={option}
                column={column}
                values={read.values}
                style={{ gridColumn: first + i, gridRow: r + 2 }}
                first={i === 0}
                lit={lit === option.id}
                best={end !== null && best.has(option.id) ? end : null}
                onPoint={(el, on) => point(el, on ? option.id : null)}
                onMove={(lines, along) => selectValue(r + lines, i + along)}
              />
            ))}
          </Fragment>
        ))}
        {read.options.map((option, i) => (
          <div key={option.id} className={styles.points} style={{ gridColumn: first + i, gridRow: pointsRow }} data-first={i === 0 ? '' : undefined} data-compare-points={option.id}>
            {(kids.get(option.id) ?? []).map((p) => (
              <div key={p.id} className={styles.point} {...{ [COMPARE_POINT_ATTR]: p.id }} data-compare-lit={lit === p.id ? '' : undefined} {...rowProps(p)}>
                <RowFace row={p} />
              </div>
            ))}
            <OptionActions id={option.id} className={styles.reasons} />
          </div>
        ))}
      </div>
    </div>
  )
}

/** A row's face, drawn as its line is in a box: a task's square, its type's glyph or a bullet, then its words (a task's: its title, with a task row's done look). */
function RowFace({ row, strong = false }: { row: MapNode; strong?: boolean }) {
  const { kinds, tasks } = useCanvas()
  const kind = kinds.find((k) => k.id === row.kindId)
  const task = tasks.get(row.id) ?? null
  const tint: CSSProperties | undefined = kind ? { color: kind.color } : undefined
  return (
    <span
      className={`${styles.face} ${strong ? styles.strong : ''}`}
      {...taskLineProps(task)}
      // A task's line double-clicked (not its square): the task details, as on a task row.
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
        {task ? <span className={TASK_TEXT_CLASS}>{task.title}</span> : row.text || 'Item'}
      </span>
    </span>
  )
}
