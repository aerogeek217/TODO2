import { useMemo, useRef, useState } from 'react'
import { useTodoStore } from '../../../stores/todo-store'
import { useStatusUpdateStore } from '../../../stores/status-update-store'
import { markFollowedUpWithUpdate } from '../../../services/mark-followed-up'
import { usePersonStore } from '../../../stores/person-store'
import { personPickerItems, PERSON_PICKER_PLACEHOLDER } from '../../../utils/person'
import { useTagStore } from '../../../stores/tag-store'
import { useUIStore } from '../../../stores/ui-store'
import { ChipSelector } from '../../shared/ChipSelector'
import { AnchoredPicker } from '../../shared/AnchoredPicker'
import { StatusIcon } from '../../shared/StatusIcon'
import { FollowupFlagIcon } from '../../shared/FollowupIcons'
import { FollowupPopover } from '../../shared/followup/FollowupPopover'
import { useSettingsStore } from '../../../stores/settings-store'
import { useToday } from '../../../hooks/use-today'
import { isFollowedUpToday, sharedNextFollowup } from '../../../utils/followup'
import { followedUpMenuEntry, markerMenuEntries } from '../../task/task-menu-entries'
import { MenuPopover } from '../../shared/MenuPopover'
import { AtIcon, CheckIcon, CloseIcon, HashIcon, MoreIcon, TrashIcon } from '../../shared/icons'
import styles from './ListWidget.module.css'
import { KEEPS_SELECTION_ATTR } from '../../../utils/dom-contract'

type OpenPicker = 'people' | 'tags' | 'followup' | 'more' | null

/** Ids assigned to every one of `todoIds` in `map`. */
function sharedIds(map: Map<number, Array<{ id?: number }>>, todoIds: readonly number[]): Set<number> {
  let shared: Set<number> | undefined
  for (const todoId of todoIds) {
    const ids = new Set<number>()
    for (const x of map.get(todoId) ?? []) if (x.id != null) ids.add(x.id)
    const kept: Set<number> = shared ?? ids
    shared = new Set([...kept].filter((id) => ids.has(id)))
    if (shared.size === 0) break
  }
  return shared ?? new Set<number>()
}

/**
 * The bar docked at the foot of a list widget (and a Neglect map)
 * with 2+ rows selected — a flex child after its scroll, so it covers no row,
 * wrapping in a narrow cell: set due date,
 * set follow-up, assign people, add tag, complete, ⋯ More, delete, clear.
 * ⋯ More holds Mark followed up and the Markers (Focus / Urgent / Important) as
 * tri-state checkbox items by flag: when only some tasks have one, a click
 * gives it to all of them; when all have it, a click takes it off all (Urgent
 * too: a due date that keeps a task urgent is left alone). Each goes through the existing bulk paths
 * (`bulkSet*`, `bulkAssign*`, `markFollowedUp`; Delete asks through `showBulkConfirmation`).
 * With `onOpenList` (a Neglect map, whose selection is dots) the count is a
 * button that opens the selected tasks as a list.
 */
export function ListBulkBar({ ids, onOpenList }: { ids: readonly number[]; onOpenList?: () => void }) {
  const [open, setOpen] = useState<OpenPicker>(null)
  const dateRef = useRef<HTMLInputElement>(null)
  const followupRef = useRef<HTMLButtonElement>(null)
  const peopleRef = useRef<HTMLButtonElement>(null)
  const tagsRef = useRef<HTMLButtonElement>(null)
  const moreRef = useRef<HTMLButtonElement>(null)
  const people = usePersonStore((s) => s.people)
  const assignedPeopleMap = usePersonStore((s) => s.assignedPeopleMap)
  const tags = useTagStore((s) => s.tags)
  const assignedTagsMap = useTagStore((s) => s.assignedTagsMap)
  const todos = useTodoStore((s) => s.todos)
  const list = [...ids]

  const selectedTodos = useMemo(() => {
    const set = new Set(ids)
    return todos.filter((t) => set.has(t.id))
  }, [todos, ids])
  const allCompleted = selectedTodos.length > 0 && selectedTodos.every((t) => t.isCompleted)
  const urgentRange = useSettingsStore((s) => s.urgentDueWithinDays)
  const today = useToday()
  const sharedPeople = useMemo(() => sharedIds(assignedPeopleMap, ids), [assignedPeopleMap, ids])
  const sharedTags = useMemo(() => sharedIds(assignedTagsMap, ids), [assignedTagsMap, ids])
  // The follow-up popover edits "the selection": what it starts from is the
  // tasks' shared next follow-up (none when none has one), or mixed.
  const followupNow = useMemo(() => sharedNextFollowup(selectedTodos), [selectedTodos])
  const followupSeed = selectedTodos[0]
  // The selection's newest status update, when every task's newest is the same.
  const statusUpdates = useStatusUpdateStore((s) => s.byTodo)
  const newestUpdate = useMemo(() => {
    const newest = selectedTodos.map((t) => statusUpdates.get(t.id)?.at(0))
    const [first] = newest
    if (!first) return undefined
    const same = newest.every((u) => u && u.text === first.text && u.date.getTime() === first.date.getTime())
    return same ? first : undefined
  }, [selectedTodos, statusUpdates])

  const close = () => setOpen(null)
  const toggle = (picker: Exclude<OpenPicker, null>) => setOpen((cur) => (cur === picker ? null : picker))

  return (
    <div
      className={styles.bulkBar}
      role="toolbar"
      aria-label="Selected tasks"
      data-testid="list-bulk-bar"
      {...{ [KEEPS_SELECTION_ATTR]: '' }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {onOpenList ? (
        <button
          type="button"
          className={`${styles.bulkCount} ${styles.bulkCountButton}`}
          data-tooltip="Open as a list"
          aria-label={`${ids.length} selected. Open as a list`}
          onClick={onOpenList}
        >
          {ids.length} selected
        </button>
      ) : (
        <span className={styles.bulkCount}>{ids.length} selected</span>
      )}
      <span className={styles.bulkDate}>
        <button
          type="button"
          className={styles.bulkButton}
          data-tooltip="Set due date"
          aria-label="Set due date"
          onClick={() => {
            try { dateRef.current?.showPicker?.() } catch { dateRef.current?.focus() }
          }}
        >
          <StatusIcon icon="calendar" />
        </button>
        <input
          ref={dateRef}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          className={styles.bulkDateInput}
          value=""
          onChange={(e) => {
            const raw = e.target.value
            void useTodoStore.getState().bulkSetDeadline(list, raw ? new Date(raw + 'T00:00:00') : null)
          }}
        />
      </span>
      <button
        ref={followupRef}
        type="button"
        className={`${styles.bulkButton} ${open === 'followup' ? styles.bulkButtonOpen : ''}`}
        data-tooltip="Set follow-up"
        aria-label="Set follow-up"
        onClick={() => toggle('followup')}
      >
        <FollowupFlagIcon />
      </button>
      <button
        ref={peopleRef}
        type="button"
        className={`${styles.bulkButton} ${open === 'people' ? styles.bulkButtonOpen : ''}`}
        data-tooltip="Assign people"
        aria-label="Assign people"
        onClick={() => toggle('people')}
      >
        <AtIcon />
      </button>
      <button
        ref={tagsRef}
        type="button"
        className={`${styles.bulkButton} ${open === 'tags' ? styles.bulkButtonOpen : ''}`}
        data-tooltip="Add tag"
        aria-label="Add tag"
        onClick={() => toggle('tags')}
      >
        <HashIcon />
      </button>
      <button
        type="button"
        className={styles.bulkButton}
        data-tooltip={`${allCompleted ? 'Reopen' : 'Complete'} (Space)`}
        aria-label={allCompleted ? 'Reopen' : 'Complete'}
        onClick={() => useUIStore.getState().showBulkConfirmation(allCompleted ? 'uncomplete' : 'complete', list)}
      >
        <CheckIcon />
      </button>
      <button
        ref={moreRef}
        type="button"
        className={`${styles.bulkButton} ${open === 'more' ? styles.bulkButtonOpen : ''}`}
        data-tooltip="More"
        aria-label="More"
        aria-haspopup="menu"
        aria-expanded={open === 'more'}
        onClick={() => toggle('more')}
      >
        <MoreIcon />
      </button>
      <button
        type="button"
        className={`${styles.bulkButton} ${styles.bulkDanger}`}
        data-tooltip="Delete (Del)"
        aria-label="Delete"
        onClick={() => useUIStore.getState().showBulkConfirmation('delete', list)}
      >
        <TrashIcon />
      </button>
      <span className={styles.bulkSep} aria-hidden="true" />
      <button
        type="button"
        className={styles.bulkButton}
        data-tooltip="Clear selection (Esc)"
        aria-label="Clear selection"
        onClick={() => useUIStore.getState().clearSelection()}
      >
        <CloseIcon size={12} />
      </button>

      {open === 'followup' && followupSeed && (
        <FollowupPopover
          todo={followupSeed}
          anchor={{ kind: 'ref', ref: followupRef }}
          onClose={close}
          onSetNext={(d) => { void useTodoStore.getState().bulkSetFollowup(list, d) }}
          onFollowedUp={(next, update) => { void markFollowedUpWithUpdate(list, next === undefined ? undefined : { next }, update) }}
          current={followupNow}
          newestUpdate={newestUpdate}
          followedUpToday={selectedTodos.length > 0 && selectedTodos.every((t) => isFollowedUpToday(t, today))}
        />
      )}
      {open === 'more' && (
        <MenuPopover
          anchorRef={moreRef}
          placement="top-start"
          label="More actions"
          width={220}
          entries={[
            followedUpMenuEntry(selectedTodos, today, () => { void useTodoStore.getState().markFollowedUp(list) }),
            { kind: 'separator' },
            ...markerMenuEntries(selectedTodos, today, urgentRange, (marker, on) => {
              const store = useTodoStore.getState()
              if (marker === 'urgent') void store.bulkSetUrgent(list, on)
              else if (marker === 'important') void store.bulkSetImportant(list, on)
              else void store.bulkSetFocus(list, on)
            }),
          ]}
          onClose={close}
        />
      )}
      {open === 'people' && (
        <AnchoredPicker anchorRef={peopleRef} onClose={close}>
          <div className={styles.bulkPicker}>
            <ChipSelector
              items={personPickerItems(people)}
              selectedIds={sharedPeople}
              onToggle={(personId) => {
                const ps = usePersonStore.getState()
                void (sharedPeople.has(personId) ? ps.bulkUnassignPerson(list, personId) : ps.bulkAssignPerson(list, personId))
              }}
              onCreate={async (name) => {
                const personId = await usePersonStore.getState().getOrCreate(name)
                await usePersonStore.getState().bulkAssignPerson(list, personId)
              }}
              onClose={close}
              avatars
              entityMenu="person"
              placeholder={PERSON_PICKER_PLACEHOLDER}
            />
          </div>
        </AnchoredPicker>
      )}
      {open === 'tags' && (
        <AnchoredPicker anchorRef={tagsRef} onClose={close}>
          <div className={styles.bulkPicker}>
            <ChipSelector
              items={tags.map((t) => ({ id: t.id!, name: t.name }))}
              selectedIds={sharedTags}
              onToggle={(tagId) => {
                const ts = useTagStore.getState()
                void (sharedTags.has(tagId) ? ts.bulkUnassignTag(list, tagId) : ts.bulkAssignTag(list, tagId))
              }}
              onCreate={async (name) => {
                const tagId = await useTagStore.getState().add(name)
                await useTagStore.getState().bulkAssignTag(list, tagId)
              }}
              onClose={close}
              placeholder="Search tags..."
              entityMenu="tag"
            />
          </div>
        </AnchoredPicker>
      )}
    </div>
  )
}
