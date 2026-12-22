import { memo, useContext, useLayoutEffect, useRef, type CSSProperties } from 'react'
import { MAP_TEXT_MAX, type MapNode } from '../../models/maps/map-doc'
import { mapKindMeaning, type PersistedMapKind } from '../../models/maps/map-kind'
import { ChevronDownIcon, ChevronRightIcon, CloseIcon, NotesIcon, PlusIcon } from '../shared/icons'
import { MapKindMark } from './MapKindGlyph'
import {
  ADD_LINE_ATTR,
  BOX_ATTR,
  CHILD_ATTR,
  FIELD_ATTR,
  GRAB_ATTR,
  NODE_ATTR,
  PICKED_ATTR,
  RUN_ATTR,
  STACK_ATTR,
  TASK_ATTR,
  TOP_ATTR,
  UNSORTED_ROW_ATTR,
  WIDTH_HANDLE_ATTR,
  WORDS_ATTR,
  useCanvas,
} from './canvas-context'
import { openTask, TASK_TEXT_CLASS, taskLineProps, taskWordsClass, useTaskTitleDraft } from './map-task'
import { MapTaskSquare } from './MapTaskSquare'
import { MapDateMark } from './MapDateMark'
import { MapStatusMark } from './MapStatusMark'
import { MapResolvedMark } from './MapResolvedMark'
import { CanvasBoard } from './CanvasBoard'
import { CanvasCompare } from './CanvasCompare'
import { CanvasChart } from './CanvasChart'
import { CanvasTimeline } from './CanvasTimeline'
import { CanvasGrid } from './CanvasGrid'
import { countUnder, kindOf, sideBySide } from './canvas-shape'
import { MapMatches, useMapMatch } from './map-matches'
import styles from './MapCanvas.module.css'

/**
 * The canvas's parts, items and notes (board 2). A part is a titled box whose
 * items stack themselves (items inside items indented, parts inside parts as
 * boxes in the box, a question's options side by side); a top-level item is a
 * sticky note. Each node's words are text until clicked, then a field
 * (`MapCanvas` says which and handles its keys).
 */

/** A part's or a note's color: its own, else its type's, else none. */
const colorOf = (kinds: readonly PersistedMapKind[], node: MapNode) => node.color ?? kindOf(kinds, node)?.color

const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()

/**
 * A node's words: text, or the field while it is the line being typed in. A
 * task item's are its task's title, typed in place as a task row's is: a
 * draft until the field is left, then the task's new title (Esc: as it was).
 */
export function Words({ node, placeholder, label }: { node: MapNode; placeholder: string; label: string }) {
  const match = useMapMatch(node.id)
  const { editing, api, tasks } = useCanvas()
  const task = tasks.get(node.id) ?? null
  const title = useTaskTitleDraft(task)
  const ref = useRef<HTMLTextAreaElement | null>(null)
  const typing = editing?.id === node.id
  const token = typing ? editing.token : null
  const caret = typing ? editing.caret : null
  const end = typing ? editing.end : undefined
  useLayoutEffect(() => {
    const field = ref.current
    if (token === null || caret === null || !field) return
    field.focus({ preventScroll: true })
    if (caret === 'all') {
      field.select()
      return
    }
    const at = caret === 'end' ? field.value.length : Math.min(caret, field.value.length)
    field.setSelectionRange(at, end ?? at)
  }, [token, caret, end])
  if (!typing) {
    return (
      <span className={`${styles.words} ${taskWordsClass(task)}`} {...{ [WORDS_ATTR]: node.id }} data-map-match={match}>
        {task ? <span className={TASK_TEXT_CLASS}>{task.title}</span> : node.text === '' ? <span className={styles.placeholder}>{placeholder}</span> : node.text}
      </span>
    )
  }
  return (
    <textarea
      ref={ref}
      className={`${styles.field} ${taskWordsClass(task)}`}
      rows={1}
      value={task ? title.value : node.text}
      readOnly={task !== null && !task.live}
      maxLength={MAP_TEXT_MAX}
      placeholder={placeholder}
      aria-label={task ? `Task ${task.title}` : label}
      {...{ [FIELD_ATTR]: node.id, [WORDS_ATTR]: node.id }}
      data-map-match={match}
      onChange={(e) => {
        const text = e.target.value.replace(/[\r\n]+/g, ' ')
        if (task) title.change(text)
        api.onFieldText(node.id, text)
      }}
      onKeyDown={(e) => {
        if (task && e.key === 'Escape') title.discard()
        api.onFieldKey(e, node)
      }}
      onBlur={(e) => {
        if (task) title.commit()
        api.onFieldBlur(node.id, e.relatedTarget)
      }}
    />
  )
}

/** The fold chevron (a node with children), else its room. */
export function Chevron({ node, has }: { node: MapNode; has: boolean }) {
  const { api } = useCanvas()
  return (
    <span className={styles.chev}>
      {has && (
        <button
          type="button"
          className={styles.iconButton}
          tabIndex={-1}
          aria-label={node.folded ? 'Expand' : 'Collapse'}
          aria-expanded={!node.folded}
          data-map-control=""
          onMouseDown={keepFocus}
          onClick={() => api.toggleFold(node)}
        >
          {node.folded ? <ChevronRightIcon /> : <ChevronDownIcon />}
        </button>
      )}
    </span>
  )
}

/**
 * The kind glyph (a button that opens the kind picker); a plain item without a kind shows a dot. `lead`: it stands
 * at the start of an item's line, in the bullet's column (`--map-lead` wide), where a task item has its square.
 */
export function KindButton({ node, dot, lead = false }: { node: MapNode; dot: boolean; lead?: boolean }) {
  const { kinds, api } = useCanvas()
  const kind = kindOf(kinds, node)
  if (!kind && !dot) return null
  return (
    <button
      type="button"
      className={`${styles.iconButton} ${styles.kind} ${lead ? styles.lead : ''}`}
      style={kind ? { color: kind.color } : undefined}
      tabIndex={-1}
      aria-label={`Type: ${kind?.name ?? 'none'}`}
      aria-haspopup="menu"
      data-tooltip="Type"
      data-canvas-kind={kind?.name ?? ''}
      onMouseDown={keepFocus}
      onClick={(e) => api.pickKind(node, e.currentTarget)}
    >
      {kind ? <MapKindMark kind={kind} /> : <span className={styles.dot} aria-hidden="true" />}
    </button>
  )
}

/**
 * What starts an item's line, before its words: a task item's square in the bullet's column, then its type's icon
 * when it has a type; a plain item's type icon, or its dot (`dot`), in that column.
 */
export function Lead({ node, dot }: { node: MapNode; dot: boolean }) {
  const { tasks } = useCanvas()
  const task = tasks.get(node.id)
  if (!task) return <KindButton node={node} dot={dot} lead />
  return (
    <>
      <MapTaskSquare task={task} />
      <KindButton node={node} dot={false} />
    </>
  )
}

/**
 * A dated node's date mark, after its words (a task item's: its task's,
 * quieter): a click opens Dates…, or a task item's task. Not drawn in a
 * grid's or a timeline's rows, which show the dates themselves.
 */
function DateMark({ node }: { node: MapNode }) {
  const { dates, tasks, api } = useCanvas()
  const when = dates.get(node.id)
  if (!when) return null
  const task = tasks.get(node.id)
  return (
    <MapDateMark
      nodeId={node.id}
      dates={when}
      task={task ?? null}
      onOpen={() => {
        if (!task) api.openDates(node.id)
        else if (task.live) openTask(task.id)
      }}
    />
  )
}

/** The notes glyph, after the words, when the node has notes (a task item: when its task has). */
export function NotesButton({ node }: { node: MapNode }) {
  const { api, notes } = useCanvas()
  if (!notes.get(node.id)) return null
  return (
    <button
      type="button"
      className={`${styles.iconButton} ${styles.notes}`}
      tabIndex={-1}
      aria-label="Details"
      data-tooltip="Details"
      onMouseDown={keepFocus}
      onClick={() => api.openNotes(node.id)}
    >
      <NotesIcon />
    </button>
  )
}

/**
 * A node's words with what follows them on their line (the status and the date mark): one
 * run that wraps, so the date drops under the words when there is no room
 * beside them, and words break only whole.
 */
function Run({ node, placeholder, label }: { node: MapNode; placeholder: string; label: string }) {
  const { tasks, api } = useCanvas()
  return (
    <span className={styles.run} {...{ [RUN_ATTR]: node.id }}>
      <Words node={node} placeholder={placeholder} label={label} />
      <MapStatusMark node={node} task={tasks.get(node.id) ?? null} onOpen={(anchor) => api.pickStatus(node, anchor)} />
      <DateMark node={node} />
      {node.resolved && <MapResolvedMark nodeId={node.id} />}
    </span>
  )
}

/** What an option is weighed by: an item of the type that means each, added under it. */
const OPTION_REASONS = ['for', 'against', 'risk', 'question'] as const

/**
 * An option's quiet row, shown while it is pointed at or holds the focus: a button per reason type. `className`: one
 * more class (a comparison of a table's rows shows every option's while it is pointed at).
 */
export function OptionActions({ id, className }: { id: string; className?: string }) {
  const { kinds, api } = useCanvas()
  if (!api.interactive) return null
  return (
    <div className={`${styles.reasons} ${className ?? ''}`} data-map-control="" onPointerDown={(e) => e.stopPropagation()}>
      {OPTION_REASONS.map((meaning) => {
        // The type that means it (whatever it is named or drawn with); without one, no button.
        const kind = kinds.find((k) => mapKindMeaning(k) === meaning)
        if (!kind) return null
        return (
          <button type="button" key={meaning} aria-label={`Add ${kind.name}`} data-tooltip={`Add ${kind.name}`}
            onMouseDown={keepFocus} onClick={() => api.addItem(id, kind.id)}>
            <span style={{ color: kind.color }}>{kind.name}</span>
          </button>
        )
      })}
    </div>
  )
}

/** The children of a box or an item, as its stack draws them. */
function Children({ node, options = false }: { node: MapNode; options?: boolean }) {
  const { kids } = useCanvas()
  const children = kids.get(node.id) ?? []
  return children.map((c, i) => (
    <div key={c.id} className={styles.child} {...{ [CHILD_ATTR]: c.id }}>
      {c.role === 'part'
        ? <CanvasBox node={c} nested option={options} step={node.steps ? i + 1 : undefined} />
        : <CanvasItem node={c} step={node.steps ? i + 1 : undefined} />}
    </div>
  ))
}

/** A folded branch reports its hidden hits while a search is active. */
function FoldCount({ id }: { id: string }) {
  const { kids } = useCanvas()
  const matches = useContext(MapMatches)
  let hits = 0
  if (matches) {
    const queue = [...(kids.get(id) ?? [])]
    for (const child of queue) {
      if (matches.has(child.id)) hits++
      queue.push(...(kids.get(child.id) ?? []))
    }
  }
  return <span className={styles.count} data-canvas-count="" data-hidden-matches={hits || undefined}>
    {hits ? `${hits} ${hits === 1 ? 'match' : 'matches'}` : countUnder(kids, id)}
  </span>
}

/** A part's box: its title (fold, kind, words, folded count, notes) and its stack. */
function CanvasBox({ node, nested = false, step, option = false }: { node: MapNode; nested?: boolean; step?: number; option?: boolean }) {
  const { api, kids, kinds, selection, lifted, marked, picked, focusId } = useCanvas()
  const children = kids.get(node.id) ?? []
  const has = children.length > 0
  const isPicked = nested && picked.has(node.id)
  // Shown as a grid (a part in a list part only: inside a grid a part is a heading row, never a box).
  const grid = node.form === 'grid'
  const row = !grid && sideBySide(node, children, kinds)
  // Its boxes are options side by side (a Question box, a box of Options, one Compare options… made, with no option left too): Add option, and each a ×.
  const comparison = row || (!grid && node.form === 'comparison')
  const tint = colorOf(kinds, node)
  const cls = [
    styles.box,
    nested ? styles.nested : '',
    node.folded && has ? styles.folded : '',
    row || grid ? styles.wide : '',
    selection.has(node.id) ? styles.selected : '',
    nested && lifted.has(node.id) ? styles.ghosted : '',
    marked === node.id ? styles.marked : '',
  ].join(' ')
  // A width of its own (its handle's), on a top-level list part only: a grid or a question side by side sizes itself.
  const sized = !nested && !grid && !row && node.width !== undefined
  const style: CSSProperties = {
    ...(tint ? { '--part-tint': tint } : {}),
    ...(sized ? { width: node.width, maxWidth: 'none' } : {}),
  }
  return (
    <section
      className={cls}
      style={style}
      data-tinted={tint ? '' : undefined}
      {...{ [BOX_ATTR]: node.id, [NODE_ATTR]: node.id }}
      data-in-focus={focusId === node.id ? '' : undefined}
      data-selected={selection.has(node.id) ? '' : undefined}
      aria-label={node.text || 'Box'}
    >
      <header className={`${styles.head} ${isPicked ? styles.picked : ''}`} {...{ [GRAB_ATTR]: node.id, [PICKED_ATTR]: isPicked ? '' : undefined }}>
        <Chevron node={node} has={has} />
        {step !== undefined && <span className={styles.step}>{step}</span>}
        <KindButton node={node} dot={false} />
        <Run node={node} placeholder="Box" label="Box" />
        {node.folded && has && <FoldCount id={node.id} />}
        <NotesButton node={node} />
        {option && api.interactive && (
          <button type="button" className={styles.removeOption} aria-label={`Remove option ${node.text || 'Untitled'}`}
            data-tooltip={has ? 'Remove option and its contents' : 'Remove option'}
            onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
            onMouseDown={keepFocus} onClick={() => api.removeOption(node.id)}>
            <CloseIcon size={11} />
          </button>
        )}
      </header>
      {grid && !node.folded && <CanvasGrid part={node} />}
      {!grid && has && !node.folded && (
        <div className={`${styles.stack} ${row ? styles.row : ''}`} {...{ [STACK_ATTR]: node.id }} data-row={row ? '' : undefined}>
          <Children node={node} options={comparison} />
        </div>
      )}
      {comparison && api.interactive && (
        <button type="button" className={styles.addOption} onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()} onMouseDown={keepFocus} onClick={() => api.addOption(node.id)}>
          <PlusIcon size={13} /> Add option
        </button>
      )}
      {/* A top-level list part, pointed at or selected: a quiet line at the foot of its stack that adds an item there. */}
      {!nested && !grid && !comparison && !(node.folded && has) && <AddLine node={node} />}
      {option && !grid && !node.folded && <OptionActions id={node.id} />}
      {!nested && !grid && !row && <WidthHandle node={node} />}
    </section>
  )
}

/**
 * The quiet line at the foot of a part's stack (drawn as Unsorted's New item
 * line), shown while the part is pointed at or selected: a click adds an
 * item at the end of the stack, the caret in it. It is left out of the
 * part's measured size (`ADD_LINE_ATTR`), so showing it pushes nothing.
 */
function AddLine({ node }: { node: MapNode }) {
  const { api } = useCanvas()
  return (
    <button
      type="button"
      className={`${styles.item} ${styles.newItem} ${styles.addLine}`}
      tabIndex={-1}
      aria-label="Add an item"
      {...{ [ADD_LINE_ATTR]: node.id }}
      onMouseDown={keepFocus}
      onClick={() => api.addItem(node.id)}
    >
      <span className={`${styles.iconButton} ${styles.kind} ${styles.lead}`} aria-hidden="true"><PlusIcon size={12} /></span>
      <span className={styles.placeholder}>Item</span>
    </button>
  )
}

/** An item in a stack: its line (fold, number, kind, words, folded count, notes), and its own items indented under it. */
function CanvasItem({ node, step }: { node: MapNode; step?: number }) {
  const { kids, editing, lifted, tasks, marked, picked } = useCanvas()
  const children = kids.get(node.id) ?? []
  const has = children.length > 0
  const cls = [styles.item, editing?.id === node.id ? styles.editing : '', picked.has(node.id) ? styles.picked : '', lifted.has(node.id) ? styles.ghosted : '', marked === node.id ? styles.marked : ''].join(' ')
  return (
    <>
      <div className={cls} {...{ [GRAB_ATTR]: node.id, [NODE_ATTR]: node.id, [TASK_ATTR]: tasks.get(node.id)?.id, [PICKED_ATTR]: picked.has(node.id) ? '' : undefined }} {...taskLineProps(tasks.get(node.id))} data-canvas-item={node.id}>
        {has && <Chevron node={node} has />}
        {step !== undefined && <span className={styles.step} data-canvas-step="">{step}</span>}
        <Lead node={node} dot={!has} />
        <Run node={node} placeholder="Item" label="Item" />
        {node.folded && has && <FoldCount id={node.id} />}
        <NotesButton node={node} />
      </div>
      {has && !node.folded && (
        <div className={styles.sub} {...{ [STACK_ATTR]: node.id }}>
          <Children node={node} />
        </div>
      )}
    </>
  )
}

/** A loose note: a sticky in its color's tint (its own, else its type's), its words and any items under it. */
function CanvasNote({ node }: { node: MapNode }) {
  const { kids, kinds, selection, picked, editing, tasks, marked } = useCanvas()
  const color = colorOf(kinds, node)
  const children = kids.get(node.id) ?? []
  const has = children.length > 0
  const style: CSSProperties = {
    ...(color ? { background: `color-mix(in srgb, ${color} 24%, var(--color-surface-high))` } : {}),
    ...(node.width !== undefined ? { width: node.width } : {}),
  }
  const selected = selection.has(node.id) || picked.has(node.id)
  const cls = [styles.note, selected ? styles.selected : '', editing?.id === node.id ? styles.editing : '', marked === node.id ? styles.marked : ''].join(' ')
  return (
    <div
      className={cls}
      style={style}
      {...{ [GRAB_ATTR]: node.id, [NODE_ATTR]: node.id, [TASK_ATTR]: tasks.get(node.id)?.id }}
      data-canvas-note={node.id}
      data-selected={selected ? '' : undefined}
      {...{ [PICKED_ATTR]: picked.has(node.id) ? '' : undefined }}
    >
      <div className={styles.noteLine} {...taskLineProps(tasks.get(node.id))}>
        {has && <Chevron node={node} has />}
        <Lead node={node} dot={false} />
        <Run node={node} placeholder="Note" label="Note" />
        {node.folded && has && <FoldCount id={node.id} />}
        <NotesButton node={node} />
      </div>
      {has && !node.folded && (
        <div {...{ [STACK_ATTR]: node.id }}>
          <Children node={node} />
        </div>
      )}
      <WidthHandle node={node} />
    </div>
  )
}

/**
 * The quiet handle on the right edge of the one part or note selected: a
 * drag sets its width (its height follows its content), a double-click
 * gives it its own width again. Drawn over its edge, so it moves nothing.
 */
function WidthHandle({ node }: { node: MapNode }) {
  const { selection, api } = useCanvas()
  if (selection.size !== 1 || !selection.has(node.id)) return null
  return (
    <span
      className={styles.widthHandle}
      data-tooltip="Width · double-click to reset"
      {...{ [WIDTH_HANDLE_ATTR]: node.id }}
      onPointerDown={(e) => api.startResize(node.id, e)}
      onDoubleClick={(e) => {
        e.stopPropagation()
        api.resetWidth(node.id)
      }}
    >
      <span className={styles.widthGrip} />
    </span>
  )
}

/** A top-level part, note or object (a timeline, a chart, a board, a comparison), where it sits on the canvas. */
export const CanvasTop = memo(function CanvasTop({ node, lifted }: { node: MapNode; lifted: boolean }) {
  const at = node.at ?? { x: 0, y: 0 }
  return (
    <div
      className={`${styles.top} ${lifted ? styles.lifted : ''}`}
      style={{ left: at.x, top: at.y }}
      {...{ [TOP_ATTR]: node.id }}
    >
      {node.role === 'part' ? <CanvasBox node={node} /> : node.role === 'timeline' ? <CanvasTimeline node={node} /> : node.role === 'chart' ? <CanvasChart node={node} /> : node.role === 'board' ? <CanvasBoard node={node} /> : node.role === 'comparison' ? <CanvasCompare node={node} /> : <CanvasNote node={node} />}
    </div>
  )
})

/** A line of the Unsorted strip (with any items under it, indented). */
export function UnsortedLine({ node, depth = 0 }: { node: MapNode; depth?: number }) {
  const { kids, editing, lifted, tasks, marked, picked } = useCanvas()
  const children = kids.get(node.id) ?? []
  const has = children.length > 0
  const cls = [styles.item, editing?.id === node.id ? styles.editing : '', picked.has(node.id) ? styles.picked : '', lifted.has(node.id) ? styles.ghosted : '', marked === node.id ? styles.marked : ''].join(' ')
  return (
    <>
      <div
        className={cls}
        style={depth > 0 ? { marginLeft: depth * 18 } : undefined}
        {...{ [GRAB_ATTR]: node.id, [NODE_ATTR]: node.id, [UNSORTED_ROW_ATTR]: depth === 0 ? node.id : undefined, [TASK_ATTR]: tasks.get(node.id)?.id, [PICKED_ATTR]: picked.has(node.id) ? '' : undefined }}
        {...taskLineProps(tasks.get(node.id))}
      >
        {has && <Chevron node={node} has />}
        <Lead node={node} dot={!has} />
        <Run node={node} placeholder="Item" label="Item in Unsorted" />
        {node.folded && has && <FoldCount id={node.id} />}
        <NotesButton node={node} />
      </div>
      {has && !node.folded && children.map((c) => <UnsortedLine key={c.id} node={c} depth={depth + 1} />)}
    </>
  )
}
