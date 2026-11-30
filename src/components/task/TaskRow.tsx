import { useRef, useState, useCallback, useLayoutEffect, useMemo, memo, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { type PersistedTodoItem, type Person, type Tag } from '../../models'
import { useTodoStore } from '../../stores/todo-store'
import { useUIStore } from '../../stores/ui-store'
import { useStatusStore } from '../../stores/status-store'
import { useSettingsStore } from '../../stores/settings-store'
import { useInlineEdit } from '../../hooks/use-inline-edit'
import { useToday } from '../../hooks/use-today'
import { rowCue } from '../../utils/priority-cues'
import { markerSummary } from '../../utils/markers'
import { isStale, staleTooltipLine } from '../../utils/stale'
import { oftenDelayedLine } from '../../utils/often-delayed'
import { useOftenDelayed } from '../../hooks/use-often-delayed'
import { TagPicker } from '../shared/TagChipSelector'
import { useTooltip } from '../shared/use-tooltip'
import { TaskMenu } from './TaskMenu'
import { PriorityMenu } from './PriorityMenu'
import { StatusMenuPopover } from './StatusMenuPopover'
import { EntityMenu, type MenuEntity } from '../shared/EntityMenu'
import { useTaskRowPickers } from './use-task-row-pickers'
import { useTaskRowClusterEnd, useTaskRowColumn, useTaskRowTracks } from './task-row-grid-context'
import { keepRowTextUnselected } from './row-events'
import { useTaskRowExtras } from './task-row-extras'
import { statusNotesPreview } from '../../utils/notes-preview'
import { newestStatusUpdate, useStatusUpdateStore } from '../../stores/status-update-store'
import { useSubtaskStore } from '../../stores/subtask-store'
import { subtaskCount } from '../../utils/subtasks'
import { SubtaskAddButton, SubtaskCountButton, SubtaskCountStatic } from './subtasks/SubtaskCountButton'
import { StackedDetails } from './StackedDetails'
import {
  DatesCell, MarkerGutter, MarkerGutterStatic, NotesCell, NotesGlyph, PeopleCell, RowCheckbox, StatusCell, TagsCell } from './row-cells'
import styles from './TaskRow.module.css'
import { TODO_ID_ATTR } from '../../utils/dom-contract'

interface TaskRowProps {
  todo: PersistedTodoItem
  assignedPeople?: Person[]
  isSelected?: boolean
  /** The drag overlay's copy of the row: no triggers or pickers, no hover sync. */
  ghost?: boolean
  /**
   * Stacked (a list tab's zoom, D25 C): the title on its own line (up to
   * two), the details on a line under it — no columns.
   */
  stacked?: boolean
  onSelect?: (todoId: number, mods: { shift: boolean; ctrl: boolean }) => void
  onOpenDetail?: (todoId: number) => void
}

const NO_PEOPLE: Person[] = []

/**
 * The desktop task row: one grid column per field, the same columns on every
 * row of its list (`TaskRowGrid`; the default split outside one):
 *
 *   markers · checkbox · title │ notes · people · tags · dates · status
 *
 * Every column is always there; a click on a cell opens its picker anchored
 * to it (the dates cell: its due part the date input, its follow-up part the
 * follow-up popover), and an empty cell shows its placeholder only on hover /
 * focus — by opacity, so nothing moves. Squeezed details narrow people and
 * tags, then show the dates as icons, then drop tags and people
 * (`utils/task-row-columns`). Click selects, a click on a
 * selected row's title edits it inline, a double-click on the title or empty
 * space opens the editor, right-click opens the task menu at the pointer and
 * Shift+F10 / the context-menu key under the focused cell (there is no ⋯
 * button); the whole row is the drag source (its list wraps it).
 *
 * `stacked` (D25 C) lays it out on two lines instead: the gutter, the
 * checkbox and the title (wrapping to two lines), then under the title
 * `StackedDetails` — due · follow-up · checklist · people · tags; no notes
 * or status cell (the editor and the task menu keep them).
 *
 * The surface around it may add to it (`TaskRowExtrasContext`, the
 * Planner's): a tag after the title (Stacked: leading the details line),
 * buttons at the title's end on hover and focus, and real dates drawn late.
 * With no provider there is none of it.
 */
export const TaskRow = memo(function TaskRow({
  todo, assignedPeople, isSelected, ghost, stacked = false,
  onSelect, onOpenDetail,
}: TaskRowProps) {
  // Whether the people / tags columns are there: a row re-renders when one comes or goes, not on every
  // column change (the tracks go straight to its style, the avatar / tag fit is the cells' own).
  const hasPeople = useTaskRowColumn((c) => c.people > 0)
  const hasTags = useTaskRowColumn((c) => c.tags > 0)
  // The fields the list uses (flair P8): the rest have no column and show in the hover cluster.
  const used = useTaskRowColumn((c) => c.used)
  const anyUnused = !used.notes || !used.people || !used.tags || !used.due || !used.followup || !used.status
  const [showStatusMenu, setShowStatusMenu] = useState(false)
  const [markersOpen, setMarkersOpen] = useState(false)
  /**
   * The task menu: at the pointer (right-click), or under the focused cell
   * (`menuCellRef`; Shift+F10 / the context-menu key), which gets the focus
   * back when it closes.
   */
  const [menu, setMenu] = useState<{ kind: 'point'; x: number; y: number } | { kind: 'cell' } | null>(null)
  const menuCellRef = useRef<HTMLElement | null>(null)
  /** An avatar's / tag's menu: at the pointer, or under its cell (opened from the keyboard). */
  const [entityMenu, setEntityMenu] = useState<
    { entities: MenuEntity[]; at: { kind: 'point'; x: number; y: number } | { kind: 'cell'; cell: 'people' | 'tags' } } | null
  >(null)
  const rowRef = useRef<HTMLDivElement>(null)
  const statusRef = useRef<HTMLButtonElement>(null)
  const markersRef = useRef<HTMLButtonElement>(null)
  useTaskRowTracks(rowRef, !stacked)
  const tagsRef = useRef<HTMLButtonElement>(null)
  // The checklist's `2/5` after the title (cr28): the row re-renders when the task's checklist changes.
  const subtasks = useSubtaskStore((s) => s.byTodo.get(todo.id))
  const count = subtasks && subtasks.length > 0 ? subtaskCount(subtasks) : null
  // No checklist on an open task: the add mark stands where the count would be (shown on hover), and anchors the popover.
  const canAddSubtasks = count === null && !ghost && !todo.isCompleted
  // What the surface around the row adds (the Planner's tag, hover buttons, late dates); null everywhere else.
  const extras = useTaskRowExtras(todo, ghost)
  const tag = extras?.tag
  const actions = extras?.actions
  const lateDates = extras?.late

  const {
    bulk, handleToggleComplete, assignedTags, allTags, tagPickerOpen, toggleTagPicker, closeTagPicker, toggleTag, createTag,
    peopleOpen, togglePeople, peopleRef, followupOpen, toggleFollowup, followupAnchorRef, notesOpen, toggleNotes, notesIconRef,
    subtasksOpen, toggleSubtasks, subtasksRef,
    deadlineInputRef, openDeadlinePicker, onDeadlineInputChange, menuHandlers, panels,
  } = useTaskRowPickers({
    todo,
    assignedPeople,
    ghost,
    onOpenDetail,
    peoplePickerClassName: styles.chipDropdown,
    // With its column removed, the people picker (Assign people…) opens at the row.
    fallbackPeopleAnchorRef: rowRef,
    // A stacked row always has its people part; an unused field's cell is in the hover cluster.
    useFallbackPeopleAnchor: !stacked && !hasPeople && used.people,
    // Without a checklist there is no count: the popover (Add subtask…) opens at the row.
    fallbackSubtasksAnchorRef: rowRef,
    useFallbackSubtasksAnchor: count === null && !canAddSubtasks,
  })

  // The notes cell's first line (the row re-renders only when the task's newest changes).
  const newestUpdate = useStatusUpdateStore((s) => newestStatusUpdate(todo.id, s.byTodo))

  const statuses = useStatusStore((s) => s.statuses)
  const status = useMemo(() => {
    if (!todo.statusId) return undefined
    return statuses.find(st => st.id === todo.statusId)
  }, [todo.statusId, statuses])

  // Cross-surface hover highlighting
  const hoveredSynced = useUIStore((s) => s.hoveredTodoId === todo.id)

  // Inline title editing
  const handleSaveTitle = useCallback((newTitle: string) => {
    void useTodoStore.getState().update(todo.id, { title: newTitle })
  }, [todo.id])
  const {
    isEditing, editTitle, setEditTitle, inputRef: titleInputRef,
    save: saveTitle, handleKeyDown: handleTitleKeyDown, scheduleEdit, cancelScheduledEdit,
  } = useInlineEdit(todo.title, handleSaveTitle)

  const today = useToday()
  const priorityCues = useSettingsStore((s) => s.priorityCues)
  const urgentRange = useSettingsStore((s) => s.urgentDueWithinDays)
  const cue = rowCue(todo, priorityCues, today, urgentRange)
  // The priority: the ring on the checkbox, named by the marker gutter (D25 B).
  const markers = markerSummary(todo, today, urgentRange)
  const people = assignedPeople ?? NO_PEOPLE
  // Stale (untouched for the Settings threshold): the row faded until hovered; the title tooltip says when it was last edited.
  const staleAfterDays = useSettingsStore((s) => s.staleAfterDays)
  const stale = isStale(todo, today, staleAfterDays)
  const staleCobwebs = useSettingsStore((s) => s.staleCobwebs)
  const staleFade = useSettingsStore((s) => s.staleFade)

  // Often delayed (its dates keep slipping): the checkbox's dog-ear; the title tooltip and the checkbox's description say how often.
  const delayed = useOftenDelayed(todo.id)
  const delayedLine = delayed && !todo.isCompleted ? oftenDelayedLine(delayed, today) : null
  const dogEars = useSettingsStore((s) => s.oftenDelayedDogEars)

  // The full title in the tooltip — only when it's cut off; a stale or often delayed row's always, with its lines.
  const titleLines = [todo.title, ...(stale ? [staleTooltipLine(todo, today)] : []), ...(delayedLine ? [delayedLine] : [])]
  const { triggerProps: titleTipProps, tooltip: titleTip } = useTooltip(titleLines.join('\n'))
  const onTitlePointerEnter = (e: React.PointerEvent<HTMLElement>) => {
    const el = e.currentTarget
    // Cut off: past its end, or (stacked) past its second line.
    if (titleLines.length > 1 || el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 1) titleTipProps.onPointerEnter?.(e)
  }
  // The checkbox's marks in words: the dog-ear's, then the surface's (the Planner's corner flag).
  const checkboxDescription = [delayedLine, extras?.description].filter(Boolean).join('. ')

  const closeStatus = useCallback(() => setShowStatusMenu(false), [])
  const pickerOpen = showStatusMenu || peopleOpen || tagPickerOpen || followupOpen || notesOpen || markersOpen || subtasksOpen
    || menu !== null || entityMenu !== null

  // Right-click on an avatar / a tag: Show tasks · Edit… · Delete… for it.
  const openEntityMenu = (e: MouseEvent, entity: MenuEntity) => {
    e.preventDefault()
    e.stopPropagation()
    setEntityMenu({ entities: [entity], at: { kind: 'point', x: e.clientX, y: e.clientY } })
  }
  const onPersonContextMenu = (e: MouseEvent, person: Person) => openEntityMenu(e, { kind: 'person', entity: person })
  const onTagContextMenu = (e: MouseEvent, tag: Tag) => openEntityMenu(e, { kind: 'tag', entity: tag })
  // The cell's own context menu (the keyboard's, or a click beside the
  // avatars / tags): every entry it shows; an empty cell keeps the task menu.
  const onCellContextMenu = (cell: 'people' | 'tags', entities: MenuEntity[]) => (e: MouseEvent) => {
    if (entities.length === 0) return
    e.preventDefault()
    e.stopPropagation()
    setEntityMenu({ entities, at: { kind: 'cell', cell } })
  }

  return (
    <div
      ref={rowRef}
      style={cue.glow ? ({ '--row-glow': cue.glow } as CSSProperties) : undefined}
      className={`${styles.row} ${stacked ? styles.rowStacked : ''} ${todo.isCompleted ? styles.completed : ''} ${pickerOpen ? styles.rowDropdownOpen : ''}`}
      {...{ [TODO_ID_ATTR]: todo.id }}
      data-ghosted={ghost ? '' : undefined}
      data-stale={stale || undefined}
      data-faded={(stale && staleFade) || undefined}
      data-hovered-synced={hoveredSynced ? 'true' : undefined}
      onMouseEnter={ghost ? undefined : () => useUIStore.getState().setHoveredTodoId(todo.id)}
      onMouseLeave={ghost ? undefined : () => useUIStore.getState().setHoveredTodoId(null)}
      onClick={(e) => { e.stopPropagation(); onSelect?.(todo.id, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey }) }}
      onMouseDown={keepRowTextUnselected}
      onDoubleClick={(e) => {
        e.stopPropagation()
        // A double-click on a cell opened its picker (once); only the title and empty space open the editor.
        if (e.target instanceof Element && e.target.closest('[data-row-cell]')) return
        cancelScheduledEdit()
        if (!isEditing) onOpenDetail?.(todo.id)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        // From the keyboard (no right button; Chromium reports -1) on a focused cell.
        if (e.button !== 2 && e.target instanceof HTMLElement && e.target === document.activeElement && e.target !== e.currentTarget) {
          menuCellRef.current = e.target
          setMenu({ kind: 'cell' })
        } else {
          setMenu({ kind: 'point', x: e.clientX, y: e.clientY })
        }
      }}
    >
      {ghost
        ? <MarkerGutterStatic summary={markers} />
        : <MarkerGutter summary={markers} anchorRef={markersRef} open={markersOpen} onToggle={() => setMarkersOpen((v) => !v)} />}

      <RowCheckbox
        summary={markers}
        checked={todo.isCompleted}
        cobweb={stale && staleCobwebs}
        dogEar={delayedLine !== null && dogEars}
        onChange={handleToggleComplete}
        onClick={(e) => e.stopPropagation()}
        aria-label={todo.isCompleted ? 'Mark incomplete' : 'Mark complete'}
        aria-description={checkboxDescription || undefined}
      />

      {isEditing ? (
        <input
          ref={titleInputRef}
          className={styles.titleInput}
          value={editTitle}
          maxLength={500}
          onChange={(e) => setEditTitle(e.target.value)}
          onBlur={saveTitle}
          onKeyDown={handleTitleKeyDown}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        />
      ) : (
        <span
          className={`${styles.title} ${cue.semibold ? styles.titleSemibold : ''} ${todo.isCompleted ? styles.completedTitle : ''} ${(count || canAddSubtasks || tag) && !stacked ? styles.titleWithCount : ''} ${tag && !stacked ? styles.titleWithTag : ''}`}
          data-task-title={todo.title}
          {...titleTipProps}
          onPointerEnter={onTitlePointerEnter}
          onClick={(e) => {
            e.stopPropagation()
            if (e.shiftKey || e.ctrlKey || e.metaKey) {
              onSelect?.(todo.id, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey })
            } else if (isSelected) {
              scheduleEdit()
            } else {
              onSelect?.(todo.id, { shift: false, ctrl: false })
            }
          }}
        >
          <span className={styles.titleText} data-title-text="">{todo.title}</span>
          {!stacked && tag}
          {count && !stacked && (ghost
            ? <SubtaskCountStatic count={count} />
            : <SubtaskCountButton count={count} open={subtasksOpen} buttonRef={subtasksRef} onClick={toggleSubtasks} />)}
          {canAddSubtasks && !stacked && (
            <SubtaskAddButton open={subtasksOpen} buttonRef={subtasksRef} onClick={toggleSubtasks} className={styles.subtaskAdd} />
          )}
          {titleTip}
        </span>
      )}

      {stacked ? (
        <StackedDetails
          todo={todo}
          today={today}
          people={people}
          tags={assignedTags}
          count={count}
          canAddSubtasks={canAddSubtasks}
          ghost={ghost}
          lead={tag}
          late={lateDates}
          deadlineInputRef={deadlineInputRef}
          onOpenDue={openDeadlinePicker}
          onDueInputChange={onDeadlineInputChange}
          followupAnchorRef={followupAnchorRef}
          followupOpen={followupOpen}
          onToggleFollowup={toggleFollowup}
          subtasksRef={subtasksRef}
          subtasksOpen={subtasksOpen}
          onToggleSubtasks={toggleSubtasks}
          peopleRef={peopleRef}
          peopleOpen={peopleOpen}
          onTogglePeople={togglePeople}
          onPersonContextMenu={onPersonContextMenu}
          onPeopleContextMenu={onCellContextMenu('people', people.map((p) => ({ kind: 'person', entity: p })))}
          tagsRef={tagsRef}
          tagsOpen={tagPickerOpen}
          onToggleTags={toggleTagPicker}
          onTagContextMenu={onTagContextMenu}
          onTagsContextMenu={onCellContextMenu('tags', assignedTags.map((t) => ({ kind: 'tag', entity: t })))}
        />
      ) : ghost ? (
        // The drag overlay's copy: the title and a notes mark only.
        statusNotesPreview(newestUpdate, todo.notes)
          ? <span className={`${styles.cell} ${styles.cellCenter}`} role="img" aria-label="Has a status or notes" data-tooltip="Has a status or notes"><NotesGlyph /></span>
          : null
      ) : (
        <>
          {used.notes && <NotesCell update={newestUpdate} notes={todo.notes} anchorRef={notesIconRef} open={notesOpen} onToggle={toggleNotes} />}
          {hasPeople && (
            <PeopleCell
              people={people}
              anchorRef={peopleRef}
              open={peopleOpen}
              onToggle={togglePeople}
              onPersonContextMenu={onPersonContextMenu}
              onCellContextMenu={onCellContextMenu('people', people.map((p) => ({ kind: 'person', entity: p })))}
            />
          )}
          {hasTags && (
            <TagsCell
              tags={assignedTags}
              anchorRef={tagsRef}
              open={tagPickerOpen}
              onToggle={toggleTagPicker}
              onTagContextMenu={onTagContextMenu}
              onCellContextMenu={onCellContextMenu('tags', assignedTags.map((t) => ({ kind: 'tag', entity: t })))}
            />
          )}
          {(used.due || used.followup) && (
            <DatesCell
              todo={todo}
              today={today}
              deadlineInputRef={deadlineInputRef}
              onOpenDue={openDeadlinePicker}
              onClearDue={() => bulk.setDeadline(todo.id, null)}
              onDueInputChange={onDeadlineInputChange}
              followupAnchorRef={followupAnchorRef}
              followupOpen={followupOpen}
              onToggleFollowup={toggleFollowup}
              onClearFollowup={() => bulk.setFollowup(todo.id, null)}
              late={lateDates}
            />
          )}
          {used.status && <StatusCell status={status} anchorRef={statusRef} open={showStatusMenu} onToggle={() => setShowStatusMenu((v) => !v)} />}
          {(anyUnused || actions) && !isEditing && (
            // On hover / focus at the title's end: the surface's buttons, then the fields the list has no column for (each its empty cell).
            <RowFieldCluster reserve={tag != null}>
              {actions}
              {!used.notes && <NotesCell update={newestUpdate} notes={todo.notes} anchorRef={notesIconRef} open={notesOpen} onToggle={toggleNotes} />}
              {!used.people && (
                <PeopleCell
                  people={people}
                  anchorRef={peopleRef}
                  open={peopleOpen}
                  onToggle={togglePeople}
                  onPersonContextMenu={onPersonContextMenu}
                  onCellContextMenu={onCellContextMenu('people', [])}
                />
              )}
              {!used.tags && (
                <TagsCell
                  tags={assignedTags}
                  anchorRef={tagsRef}
                  open={tagPickerOpen}
                  onToggle={toggleTagPicker}
                  onTagContextMenu={onTagContextMenu}
                  onCellContextMenu={onCellContextMenu('tags', [])}
                />
              )}
              {(!used.due || !used.followup) && (
                <DatesCell
                  todo={todo}
                  today={today}
                  deadlineInputRef={deadlineInputRef}
                  onOpenDue={openDeadlinePicker}
                  onClearDue={() => bulk.setDeadline(todo.id, null)}
                  onDueInputChange={onDeadlineInputChange}
                  followupAnchorRef={followupAnchorRef}
                  followupOpen={followupOpen}
                  onToggleFollowup={toggleFollowup}
                  onClearFollowup={() => bulk.setFollowup(todo.id, null)}
                  late={lateDates}
                  inCluster
                />
              )}
              {!used.status && <StatusCell status={status} anchorRef={statusRef} open={showStatusMenu} onToggle={() => setShowStatusMenu((v) => !v)} />}
            </RowFieldCluster>
          )}
        </>
      )}

      {stacked && actions && !isEditing && (
        // A stacked row has no cluster: the surface's buttons over the title line's end.
        <span className={`${styles.fieldCluster} ${styles.stackedActions}`} data-row-cluster="">{actions}</span>
      )}

      {/* The people picker, the follow-up popover and the notes popover. */}
      {panels}

      {!ghost && tagPickerOpen && (
        <TagPicker
          // With its column removed, the tag picker (Add tag…) opens at the row.
          anchorRef={hasTags || stacked || !used.tags ? tagsRef : rowRef}
          anchorIsInside={hasTags || stacked || !used.tags}
          assignedTags={assignedTags}
          allTags={allTags}
          onToggle={toggleTag}
          onCreate={createTag}
          onClose={closeTagPicker}
        />
      )}

      {!ghost && showStatusMenu && (
        <StatusMenuPopover
          anchorRef={statusRef}
          statuses={statuses}
          statusId={todo.statusId}
          onPick={(statusId) => bulk.setStatus(todo.id, statusId)}
          onClose={closeStatus}
        />
      )}

      {markersOpen && (
        <PriorityMenu
          todo={todo}
          anchorRef={markersRef}
          onSetMarker={menuHandlers.onSetMarker}
          onClose={() => setMarkersOpen(false)}
        />
      )}

      {entityMenu && (
        <EntityMenu
          entities={entityMenu.entities}
          anchorRef={entityMenu.at.kind === 'cell' ? (entityMenu.at.cell === 'people' ? peopleRef : tagsRef) : undefined}
          point={entityMenu.at.kind === 'point' ? { x: entityMenu.at.x, y: entityMenu.at.y } : undefined}
          closeOnScroll={entityMenu.at.kind === 'point'}
          onClose={() => setEntityMenu(null)}
        />
      )}

      {menu && (
        <TaskMenu
          todo={todo}
          anchorRef={menu.kind === 'cell' ? menuCellRef : undefined}
          point={menu.kind === 'point' ? { x: menu.x, y: menu.y } : undefined}
          handlers={menuHandlers}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  )
})

/**
 * A desktop row's hover cluster (flair P8): the empty cells of the fields its
 * list has no column for, over the title's end just left of the remaining
 * details (`useTaskRowClusterEnd`); shown with the placeholders — row hover,
 * focus, an open picker — by opacity only, so nothing moves. It leads with
 * the surface's buttons (`TaskRowExtras.actions`) when there are any.
 *
 * `reserve` (a row with the surface's tag after its title): the cluster's
 * width is written on the row (`--row-cluster-width`), and the title keeps
 * that room clear while the cluster shows — the title's text gives way, so
 * the tag stays in view beside the cluster instead of under it.
 */
function RowFieldCluster({ reserve = false, children }: { reserve?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null)
  useTaskRowClusterEnd(ref)
  /** The width was written on the row: a row that never reserves touches nothing. */
  const reserved = useRef(false)
  useLayoutEffect(() => {
    const node = ref.current
    const row = node?.parentElement
    if (!node || !row) return
    if (reserve) {
      row.style.setProperty('--row-cluster-width', `${node.offsetWidth}px`)
      reserved.current = true
    } else if (reserved.current) {
      row.style.removeProperty('--row-cluster-width')
      reserved.current = false
    }
  })
  return <span ref={ref} className={styles.fieldCluster} data-row-cluster="">{children}</span>
}
