import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { PersistedTodoItem, Person, Status, Tag } from '../../models'
import { NEUTRAL_PERSON_COLOR } from '../../constants'
import { useInlineEdit } from '../../hooks/use-inline-edit'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore, type MakeTasksRequest } from '../../stores/maps/map-dialogs-store'
import { usePersonStore } from '../../stores/person-store'
import { autoNextFollowup, useSettingsStore } from '../../stores/settings-store'
import { useStatusStore } from '../../stores/status-store'
import { useTagStore } from '../../stores/tag-store'
import { useUIStore } from '../../stores/ui-store'
import { draftsFromItems, makeTasksFromItems, type ItemDraft } from '../../services/maps/map-tasks'
import { draftFromEditor, draftToTodo, type TaskDraft } from '../../services/task-draft'
import { startOfToday } from '../../utils/date'
import { factDateWords } from '../../utils/fact-dates'
import { markerSummary } from '../../utils/markers'
import { generateInitials } from '../../utils/person'
import { plural } from '../../utils/text'
import { DialogFrame } from '../shared/Dialog'
import { DialogCloseButton } from '../shared/DialogCloseButton'
import { RemoveButton } from '../shared/RemoveButton'
import { DatesCell, MarkerGutterStatic, NotesCell, PeopleCell, RowCheckbox, StatusCell, TagsCell } from '../task/row-cells'
import { TaskEditPopup } from '../task/TaskEditPopup'
import { TaskRowGrid } from '../task/TaskRowGrid'
import { useTaskRowColumn, useTaskRowTracks } from '../task/task-row-grid-context'
import rowStyles from '../task/TaskRow.module.css'
import previewStyles from '../task/notes/NotesConvert.module.css'
import styles from './MapMakeTasks.module.css'

/** A row of the preview: an item and the task it would become; `edited`: changed since it was read off the map. */
interface PreviewRow extends ItemDraft {
  edited: boolean
}

interface Lookups {
  people: readonly Person[]
  tags: readonly Tag[]
  statuses: readonly Status[]
  /** The next follow-up a new task gets by default; null = none. */
  defaultFollowup: Date | null
  today: Date
}

const noop = () => {}

/** What was selected and can't be made a task, in words: tasks already, boxes, items with no words. */
function notListed(mapId: number, ids: readonly string[]): string[] {
  const nodes = useMapsStore.getState().maps.find((m) => m.id === mapId)?.nodes.filter((n) => ids.includes(n.id)) ?? []
  const tasks = nodes.filter((n) => n.taskId !== undefined).length
  const boxes = nodes.filter((n) => n.role === 'part').length
  const empty = nodes.filter((n) => n.role === 'item' && n.taskId === undefined && n.text.trim() === '').length
  return [
    tasks > 0 ? `${tasks} ${tasks === 1 ? 'is already a task' : 'are already tasks'}` : null,
    boxes > 0 ? `${plural(boxes, 'box', 'boxes')} can’t be ${boxes === 1 ? 'a task' : 'tasks'}` : null,
    empty > 0 ? `${plural(empty, 'empty item', 'empty items')} skipped` : null,
  ].filter((n): n is string => n !== null)
}

/**
 * Make tasks…: the items selected on the canvas listed as the tasks they
 * would become, on a task row's columns, before anything is made. A click on
 * a title renames it; a double-click, or a click on any detail, opens the app's
 * task editor on that draft (Save draft hands it back); × leaves the item as
 * it is. The button makes the tasks and each item is then its task, all one
 * undo step (`makeTasksFromItems`).
 *
 * ↑ / ↓ move, Enter opens the editor, Del leaves a row out, Ctrl/⌘+Enter
 * confirms: the keys of the notes' convert preview, whose look this has.
 * Cancel drops everything; Esc, the backdrop and × ask first over changes.
 * However it closes, the selection it was opened on is back.
 */
export function MapMakeTasks() {
  const request = useMapDialogsStore((s) => s.makeTasks)
  const openMapId = useMapsStore((s) => s.openMapId)
  if (!request || request.mapId !== openMapId) return null
  return <MakeTasksPreview request={request} />
}

function MakeTasksPreview({ request }: { request: MakeTasksRequest }) {
  const { mapId, ids, back } = request
  const mapName = useMapsStore((s) => s.maps.find((m) => m.id === mapId)?.name ?? '')
  const people = usePersonStore((s) => s.people)
  const tags = useTagStore((s) => s.tags)
  const statuses = useStatusStore((s) => s.statuses)
  const followupDefaultInterval = useSettingsStore((s) => s.followupDefaultInterval)
  const autoFollowup = useSettingsStore((s) => s.autoFollowup)
  // Read off the map once: nothing else changes it while this is open.
  const [rows, setRows] = useState<PreviewRow[]>(() => draftsFromItems(ids).map((r) => ({ ...r, edited: false })))
  const [skipped] = useState(() => notListed(mapId, ids))
  const [leftOut, setLeftOut] = useState(0)
  const [editing, setEditing] = useState<string | null>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const asking = useRef(false)
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const rowEls = useRef(new Map<string, HTMLLIElement>())
  const today = startOfToday()
  const lookups: Lookups = { people, tags, statuses, today, defaultFollowup: autoNextFollowup(today, { autoFollowup, followupDefaultInterval }) }

  // On open, after the editor closes and after a row is left out.
  const firstId = rows[0]?.nodeId
  useEffect(() => {
    if (editing !== null) return
    const target = (focusId !== null ? rowEls.current.get(focusId) : undefined) ?? (firstId !== undefined ? rowEls.current.get(firstId) : undefined)
    ;(target ?? dialogRef.current)?.focus()
  }, [focusId, firstId, editing])

  const close = () => {
    const dialogs = useMapDialogsStore.getState()
    dialogs.closeMakeTasks()
    dialogs.revealNode(mapId, back.nodeId, false, back.position)
  }
  const change = (nodeId: string, draft: TaskDraft) => setRows((all) => all.map((r) => (r.nodeId === nodeId ? { ...r, draft, edited: true } : r)))
  const leaveOut = (nodeId: string) => {
    const left = rows.filter((r) => r.nodeId !== nodeId)
    const next = left[Math.min(rows.findIndex((r) => r.nodeId === nodeId), left.length - 1)]
    setRows(left)
    setLeftOut((n) => n + 1)
    setFocusId(next?.nodeId ?? null)
  }
  const canCreate = rows.length > 0 && !busy
  const createLabel = `Create ${plural(rows.length, 'task')}`
  const create = async () => {
    if (!canCreate) return
    setBusy(true)
    // Not made: it said so, and the drafts stay to try again.
    if (await makeTasksFromItems(rows)) close()
    else setBusy(false)
  }
  const dismiss = () => {
    if (busy || asking.current) return
    if (leftOut === 0 && !rows.some((r) => r.edited)) {
      close()
      return
    }
    asking.current = true
    void useUIStore.getState().askChoice({
      title: 'Keep your changes to these tasks?',
      message: 'Nothing has been created yet.',
      confirmLabel: rows.length > 0 ? createLabel : 'Keep editing',
      discardLabel: 'Discard',
      cancelLabel: 'Keep editing',
    }).then((picked) => {
      asking.current = false
      if (picked === 'discard') close()
      else if (picked === 'confirm') void create()
    })
  }

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      void create()
      return
    }
    const target = e.target instanceof HTMLElement ? e.target : null
    const index = rows.findIndex((r) => rowEls.current.get(r.nodeId)?.contains(target) === true)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = rows[e.key === 'ArrowDown' ? Math.min(rows.length - 1, index + 1) : Math.max(0, index - 1)]
      if (next) rowEls.current.get(next.nodeId)?.focus()
      return
    }
    const row = rows[index]
    if (!row) return
    if (e.key === 'Enter' && target?.hasAttribute('data-draft-row')) {
      e.preventDefault()
      setFocusId(row.nodeId)
      setEditing(row.nodeId)
    } else if (e.key === 'Delete') {
      e.preventDefault()
      leaveOut(row.nodeId)
    }
  }

  const newPeople = [...new Set(rows.flatMap((r) => r.draft.newPeople))]
  const notes = [
    newPeople.length > 0 ? `New ${newPeople.length === 1 ? 'person' : 'people'}: ${newPeople.join(', ')}` : null,
    leftOut > 0 ? `${leftOut} left out` : null,
    ...skipped,
  ].filter((n) => n !== null)
  const editingRow = rows.find((r) => r.nodeId === editing)

  return (
    <>
      <DialogFrame
        onClose={dismiss}
        aria-labelledby={titleId}
        className={previewStyles.dialog}
        panelRef={dialogRef}
        initialFocus="panel"
        onKeyDown={onKeyDown}
        data={{ 'map-make-tasks': '' }}
        // The editor on top isn't an `aria-modal` dialog: while it is open, Esc is its.
        escapeBelongsElsewhere={() => editingRow !== undefined}
      >
        <div className={previewStyles.header}>
          <h2 id={titleId} className={previewStyles.dialogTitle}>Make tasks</h2>
          <DialogCloseButton size={24} className={previewStyles.closeBtn} onClick={dismiss} />
        </div>
        <p className={previewStyles.subline} data-tooltip="Click a title to rename it, double-click for every detail">{`From “${mapName}” · not saved yet`}</p>
        <TaskRowGrid className={previewStyles.list}>
          <ul className={previewStyles.items} aria-label="Tasks to create">
            {rows.length === 0 && <li className={previewStyles.empty}>No items left</li>}
            {rows.map((row) => (
              <MakeTaskRow
                key={row.nodeId}
                draft={row.draft}
                lookups={lookups}
                onChange={(draft) => change(row.nodeId, draft)}
                onEdit={() => { setFocusId(row.nodeId); setEditing(row.nodeId) }}
                onLeaveOut={() => leaveOut(row.nodeId)}
                rowRef={(el) => {
                  if (el) rowEls.current.set(row.nodeId, el)
                  else rowEls.current.delete(row.nodeId)
                }}
              />
            ))}
          </ul>
        </TaskRowGrid>
        <div className={previewStyles.footer}>
          <span className={previewStyles.footerNote} role="status">{notes.join(' · ')}</span>
          <button type="button" className={previewStyles.cancelBtn} disabled={busy} onClick={close}>
            Cancel <kbd className={previewStyles.kbd}>Esc</kbd>
          </button>
          <button type="button" className={previewStyles.createBtn} disabled={!canCreate} onClick={() => { void create() }}>{createLabel}</button>
        </div>
      </DialogFrame>
      {editingRow && (
        <TaskEditPopup
          key={editingRow.nodeId}
          mode="create"
          nested
          seed={editingRow.draft}
          assignedPeople={[]}
          allPeople={people}
          assignedTags={[]}
          allTags={tags}
          onClose={() => setEditing(null)}
          onCreate={() => Promise.resolve(null)}
          onSaveDraft={(fields, assignments) => change(editingRow.nodeId, draftFromEditor(fields, assignments, { people, statuses, tags, today: new Date() }))}
          onAssignPerson={noop}
          onUnassignPerson={noop}
          onAssignTag={noop}
          onUnassignTag={noop}
          onCreatePerson={(name) => usePersonStore.getState().getOrCreate(name)}
          onCreateTag={(name) => useTagStore.getState().add(name)}
        />
      )}
    </>
  )
}

/**
 * One draft on a task row's columns: the square first (still: nothing is a
 * task yet), its title, the day the map's start date plans it for, then the
 * row's own cells, each opening the editor.
 */
function MakeTaskRow({ draft, lookups, onChange, onEdit, onLeaveOut, rowRef }: {
  draft: TaskDraft
  lookups: Lookups
  onChange: (draft: TaskDraft) => void
  onEdit: () => void
  onLeaveOut: () => void
  rowRef: (el: HTMLLIElement | null) => void
}) {
  const { people, tags, statuses, defaultFollowup, today } = lookups
  const hasPeople = useTaskRowColumn((c) => c.people > 0)
  const hasTags = useTaskRowColumn((c) => c.tags > 0)
  const gridRef = useRef<HTMLDivElement>(null)
  useTaskRowTracks(gridRef)
  const notesRef = useRef<HTMLButtonElement>(null)
  const peopleRef = useRef<HTMLElement>(null)
  const tagsRef = useRef<HTMLButtonElement>(null)
  const dueRef = useRef<HTMLInputElement>(null)
  const followupRef = useRef<HTMLButtonElement>(null)
  const statusRef = useRef<HTMLButtonElement>(null)

  // The cells read a task: the one this draft would make.
  const todo = useMemo<PersistedTodoItem>(() => ({
    ...draftToTodo(draft, today, defaultFollowup ?? undefined), id: -1, uid: 'draft', sortOrder: 0,
  }), [draft, today, defaultFollowup])
  const urgentRange = useSettingsStore((s) => s.urgentDueWithinDays)
  const rowDates = useSettingsStore((s) => s.rowDates)
  const markers = markerSummary(todo, today, urgentRange)
  // People and tags still to create have no id yet: one below every stored one.
  const shownPeople: Person[] = [
    ...draft.personIds.flatMap((id) => people.find((p) => p.id === id) ?? []),
    ...draft.newPeople.map((name, i) => ({ id: -1 - i, name, initials: generateInitials(name), color: NEUTRAL_PERSON_COLOR })),
  ]
  const shownTags: Tag[] = [
    ...draft.tagIds.flatMap((id) => tags.find((t) => t.id === id) ?? []),
    ...draft.newTags.map((name, i) => ({ id: -1 - i, name, color: NEUTRAL_PERSON_COLOR })),
  ]
  const planned = draft.doDate ? factDateWords(draft.doDate, today, rowDates, 'next') : null

  const { isEditing, editTitle, setEditTitle, inputRef, save, handleKeyDown, scheduleEdit, cancelScheduledEdit } =
    useInlineEdit(draft.title, (title) => onChange({ ...draft, title }))

  return (
    <li ref={rowRef} className={previewStyles.item} tabIndex={0} data-draft-row="" aria-label={draft.title}>
      <div
        ref={gridRef}
        className={`${rowStyles.row} ${previewStyles.draftRow}`}
        onMouseDown={(e) => { if (e.detail > 1 && !(e.target instanceof HTMLInputElement)) e.preventDefault() }}
        onDoubleClick={(e) => {
          if (isEditing || (e.target instanceof Element && e.target.closest('[data-row-cell]'))) return
          cancelScheduledEdit()
          onEdit()
        }}
      >
        <MarkerGutterStatic summary={markers} />
        <RowCheckbox summary={markers} className={previewStyles.draftCheck} checked={false} disabled tabIndex={-1} aria-label="Open" />
        {isEditing ? (
          <input
            ref={inputRef}
            className={rowStyles.titleInput}
            value={editTitle}
            maxLength={500}
            aria-label="Task title"
            onChange={(e) => setEditTitle(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              // Esc ends the rename: the dialog's own Esc skips a handled key.
              if (e.key === 'Escape') e.preventDefault()
              handleKeyDown(e)
            }}
          />
        ) : (
          <span className={`${rowStyles.title} ${styles.title}`} data-task-title={draft.title} onClick={(e) => { if (e.detail === 1) scheduleEdit() }}>
            <span className={styles.words}>{draft.title}</span>
            {planned && <span className={styles.planned} data-tooltip={planned.full}>{`Planned ${planned.words}`}</span>}
          </span>
        )}
        <NotesCell update={draft.statusUpdates?.at(0)} notes={draft.notes} anchorRef={notesRef} open={false} onToggle={onEdit} />
        {hasPeople && <PeopleCell people={shownPeople} anchorRef={peopleRef} open={false} onToggle={onEdit} />}
        {hasTags && <TagsCell tags={shownTags} anchorRef={tagsRef} open={false} onToggle={onEdit} />}
        <DatesCell
          todo={todo}
          today={today}
          deadlineInputRef={dueRef}
          onOpenDue={onEdit}
          onClearDue={() => { const { dueDate: _due, ...rest } = draft; void _due; onChange(rest) }}
          onDueInputChange={noop}
          followupAnchorRef={followupRef}
          followupOpen={false}
          onToggleFollowup={onEdit}
          onClearFollowup={() => onChange({ ...draft, nextFollowupAt: null })}
        />
        <StatusCell status={statuses.find((s) => s.id === draft.statusId)} anchorRef={statusRef} open={false} onToggle={onEdit} />
      </div>
      <div className={previewStyles.rowActions}>
        <RemoveButton
          className={`${previewStyles.iconBtn} ${previewStyles.removeBtn}`}
          iconSize={10}
          label={`Leave out "${draft.title}"`}
          tooltip="Leave this one as it is"
          tabIndex={-1}
          onClick={onLeaveOut}
        />
      </div>
    </li>
  )
}

