import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { emptyPredicate, type PersistedTodoItem, type TodoPredicate } from '../../models'
import { useExpressionField } from '../../hooks/use-expression-field'
import { useNlpPopupAnchor } from '../../hooks/use-nlp-popup-anchor'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useTodoStore } from '../../stores/todo-store'
import { currentTaskDialogEnv, resolveTaskDialog } from '../../services/task-dialog'
import type { TaskItemsTarget } from '../../utils/maps/map-edits'
import { Dialog } from '../shared/Dialog'
import { NlpPopup } from '../shared/NlpPopup'
import { TintedText } from '../shared/TintedText'
import styles from './MapAddTasks.module.css'

/** What the empty field shows: what may be typed (the top bar's own). */
const PLACEHOLDER = '@person #tag due fri'

/** How many rows show before Show all. */
const FIRST_ROWS = 60

/** A row: a task, and where on the maps it sits now (if anywhere). */
interface Row {
  task: PersistedTodoItem
  /** The map it is on (this one or another), by name; undefined = on no map. */
  onMap?: string
  here: boolean
}

/**
 * Add tasks (board 4): existing tasks come onto the open map by hand. The
 * user finds them with the filter the top bar uses — the expression grammar
 * with its `@ # ! /` popup (`useExpressionField`), the tasks it matches
 * listed as a popup task list lists them (`resolveTaskDialog`) — and selects
 * several, as rows in a list are selected: a click, Ctrl-click for more,
 * Shift-click for a run; ↑ ↓ move, Space selects, Enter adds. They land
 * where the panel was opened from (`TaskItemsTarget`: Unsorted, a part, a
 * spot on the canvas), as one undo step. A task already on a map says so;
 * adding it moves it here (`maps-store.addTasks`).
 */
export function MapAddTasks() {
  const request = useMapDialogsStore((s) => s.addTasks)
  const openMapId = useMapsStore((s) => s.openMapId)
  if (!request || request.mapId !== openMapId) return null
  return <AddTasksPanel mapId={request.mapId} to={request.to} />
}

function AddTasksPanel({ mapId, to }: { mapId: number; to: TaskItemsTarget }) {
  const close = () => useMapDialogsStore.getState().closeAddTasks()
  const maps = useMapsStore((s) => s.maps)
  const todos = useTodoStore((s) => s.todos)
  const map = maps.find((m) => m.id === mapId)
  const partName = to.parentId === null ? null : (map?.nodes.find((n) => n.id === to.parentId)?.text.trim() || 'Box')

  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [predicate, setPredicate] = useState<TodoPredicate>(() => emptyPredicate())
  const field = useExpressionField({ predicate, onChange: setPredicate, inputRef, searchForms: true })
  const { text, parse, tints, ac } = field
  const popupOpen = ac.state.visible && ac.state.view !== null
  const popup = useNlpPopupAnchor(inputRef, ac.state)
  const error = !parse.ok && field.unreadable && !popupOpen ? parse.error : null

  // The tasks the filter matches, as a popup task list orders them; each with the map it sits on.
  const rows = useMemo<Row[]>(() => {
    const placed = new Map<number, { name: string; here: boolean }>()
    for (const m of maps) for (const n of m.nodes) if (n.taskId !== undefined) placed.set(n.taskId, { name: m.name, here: m.id === mapId })
    const byId = new Map(todos.map((t) => [t.id, t]))
    const ids = resolveTaskDialog({ kind: 'predicate', predicate }, { ...currentTaskDialogEnv(), todos }).flatMap((g) => g.todoIds)
    return ids.flatMap((id) => {
      const task = byId.get(id)
      if (!task) return []
      const at = placed.get(id)
      return [{ task, ...(at ? { onMap: at.name } : {}), here: at?.here === true }]
    })
  }, [predicate, todos, maps, mapId])
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? rows : rows.slice(0, FIRST_ROWS)

  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set())
  const [cursor, setCursor] = useState<number | null>(null)
  const anchorRef = useRef<number | null>(null)
  const picked = shown.filter((r) => selected.has(r.task.id))

  const select = (id: number, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => {
    const index = shown.findIndex((r) => r.task.id === id)
    setCursor(id)
    if (e.shiftKey && anchorRef.current !== null) {
      const from = shown.findIndex((r) => r.task.id === anchorRef.current)
      const [a, b] = from < index ? [from, index] : [index, from]
      setSelected(new Set(shown.slice(Math.max(0, a), b + 1).map((r) => r.task.id)))
      return
    }
    anchorRef.current = id
    if (e.ctrlKey || e.metaKey) {
      setSelected((cur) => {
        const next = new Set(cur)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
      return
    }
    setSelected(new Set([id]))
  }

  const add = () => {
    if (picked.length === 0) return
    const ids = useMapsStore.getState().addTasks(picked.map((r) => ({ id: r.task.id, title: r.task.title })), to)
    close()
    const first = ids[0]
    if (first !== undefined) useMapDialogsStore.getState().revealNode(mapId, first, false)
  }

  const focusRow = (id: number) => listRef.current?.querySelector<HTMLElement>(`[data-add-task="${id}"]`)?.focus()

  const onRowKey = (e: ReactKeyboardEvent<HTMLDivElement>, id: number) => {
    const index = shown.findIndex((r) => r.task.id === id)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = shown[index + (e.key === 'ArrowDown' ? 1 : -1)]
      if (!next) {
        if (e.key === 'ArrowUp') inputRef.current?.focus()
        return
      }
      setCursor(next.task.id)
      if (e.shiftKey) select(next.task.id, { ctrlKey: false, metaKey: false, shiftKey: true })
      focusRow(next.task.id)
    } else if (e.key === ' ') {
      e.preventDefault()
      select(id, { ctrlKey: true, metaKey: false, shiftKey: false })
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (selected.size === 0) select(id, { ctrlKey: false, metaKey: false, shiftKey: false })
      else add()
    }
  }

  const onFieldKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (field.onKeyDown(e)) {
      e.stopPropagation()
      return
    }
    if (e.key === 'ArrowDown' && shown[0]) {
      e.preventDefault()
      const id = cursor ?? shown[0].task.id
      setCursor(id)
      focusRow(id)
    }
  }

  const title = partName !== null ? `Add tasks to ${partName}` : to.at ? 'Add tasks here' : 'Add tasks to Unsorted'
  return (
    <Dialog open onClose={close} title={title} size="lg" initialFocusRef={inputRef} className={styles.panel}>
      <div className={`${styles.fieldWrap} ${error ? styles.fieldError : ''}`}>
        <div className={styles.mirror} aria-hidden="true">
          <TintedText text={text} spans={tints} />
        </div>
        <input
          ref={inputRef}
          className={styles.input}
          type="text"
          placeholder={PLACEHOLDER}
          aria-label="Filter tasks"
          aria-invalid={error ? true : undefined}
          value={text}
          spellCheck={false}
          data-add-tasks-filter=""
          onChange={(e) => field.onTextChange(e.target.value, e.target.selectionStart ?? e.target.value.length, e.target)}
          onSelect={(e) => field.onSelect(e.currentTarget)}
          onBlur={field.onBlur}
          onKeyDown={onFieldKey}
        />
      </div>
      {error && <div className={styles.error} role="status">{error.message}</div>}
      <div ref={listRef} className={styles.list} role="listbox" aria-label="Tasks" aria-multiselectable="true">
        {shown.length === 0 && <div className={styles.empty}>No tasks match</div>}
        {shown.map((r, i) => {
          const on = selected.has(r.task.id)
          const prevOn = on && i > 0 && selected.has(shown[i - 1]?.task.id ?? -1)
          const nextOn = on && selected.has(shown[i + 1]?.task.id ?? -1)
          return (
            <div
              key={r.task.id}
              role="option"
              aria-selected={on}
              tabIndex={cursor === r.task.id || (cursor === null && i === 0) ? 0 : -1}
              className={[
                styles.row,
                on ? styles.selected : '',
                on && !prevOn ? styles.selFirst : '',
                on && !nextOn ? styles.selLast : '',
                r.task.isCompleted ? styles.done : '',
              ].join(' ')}
              data-add-task={r.task.id}
              onMouseDown={(e: ReactMouseEvent) => { if (e.shiftKey) e.preventDefault() }}
              onClick={(e) => select(r.task.id, e)}
              onKeyDown={(e) => onRowKey(e, r.task.id)}
            >
              <span className={styles.title}>{r.task.title}</span>
              {r.onMap !== undefined && <span className={styles.where}>{r.here ? 'On this map' : `On ${r.onMap}`}</span>}
            </div>
          )
        })}
        {!showAll && rows.length > FIRST_ROWS && (
          <button type="button" className={styles.showAll} onClick={() => setShowAll(true)}>Show all {rows.length}</button>
        )}
      </div>
      <div className={styles.footer}>
        <span className={styles.count} role="status">{picked.length > 0 ? `${picked.length} selected` : ''}</span>
        <button type="button" className={styles.cancel} onClick={close}>Cancel</button>
        <button type="button" className={styles.confirm} disabled={picked.length === 0} onClick={add} data-add-tasks-confirm="">
          {/* Where they go, as the heading names it: a box, Unsorted, or here (a spot on the canvas). */}
          {`Add${picked.length > 1 ? ` ${picked.length}` : ''}${partName !== null ? ` to ${partName}` : to.at ? '' : ' to Unsorted'}`}
        </button>
      </div>
      {popupOpen && ac.state.view && createPortal(
        <NlpPopup
          view={ac.state.view}
          selectedIndex={ac.state.selectedIndex}
          onPick={(row) => ac.select(row, inputRef.current)}
          onHighlight={ac.highlight}
          popupRef={popup.setPopupEl}
          className={styles.popup}
          style={popup.style}
          entityMenu={{ keyTarget: () => inputRef.current }}
        />,
        document.body,
      )}
    </Dialog>
  )
}
