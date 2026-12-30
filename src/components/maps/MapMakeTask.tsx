import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { NEXT_FOLLOWUP_PLACEHOLDER } from '../../hooks/use-followup-input'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useSettingsStore } from '../../stores/settings-store'
import { makeTaskFromItem } from '../../services/maps/map-tasks'
import { startOfDay } from '../../utils/date'
import { factDateWords } from '../../utils/fact-dates'
import { tabbables } from '../../utils/focusables'
import { dayOf, initialCarriedDates, keyOf, ownDates, type CarriedTaskDates, type MapDates } from '../../utils/maps/map-dates'
import { DialogLayerContext } from '../shared/dialog-layer'
import { RemoveButton } from '../shared/RemoveButton'
import { QuickAddBar } from '../task/QuickAddBar'
import { TypedDateField } from '../task/TypedDateField'
import { useTypedDate, type TypedDate } from '../task/use-typed-date'
import { formatShortcut } from '../../utils/platform'
import { SegmentedControl, type SegmentOption } from '../shared/SegmentedControl'
import { openTask } from './map-task'
import styles from './MapMakeTask.module.css'

/**
 * Make a task: Quick Add open on an item's words, as on a note's line
 * (`NotesConvert`) — people, dates and tags can be typed; Enter makes the
 * task and the item is then that task (`makeTaskFromItem`). Details (Tab)
 * makes it too and opens it in the task details popup. Closed, the focus
 * goes back to the item.
 *
 * When the map item has dates, a Maps bar above Quick Add prefills its start
 * as the planned day and its end as the due date (single day: planned, or due for an end alone, with a
 * one-click switch to due), editable and removable before creation. Undated
 * items render plain Quick Add unchanged.
 *
 * **The keyboard.** Quick Add keeps Tab (Details), so the bar is reached with
 * Shift+Tab from Quick Add's field: the focus goes to the bar's first control.
 * Tab and Shift+Tab walk the bar, and past either end go back to the field;
 * Esc goes back to it too (in a date field it first puts the stored date
 * back), and so does a date kept with Enter. The focus never stays on the
 * page behind.
 *
 * **A typed date that does not read** is marked as it is typed, its reason
 * under the fields, and nothing is made while one is there: Enter or Details
 * puts the focus on it instead.
 */

/**
 * Quick Add's field, found by the bar's own contract attribute (its
 * backdrop's `data-testid`), not by its accessible name.
 */
const QUICK_ADD_FIELD = '[data-testid="quickadd-backdrop"] textarea'

type SingleRole = 'planned' | 'due'
const SINGLE_ROLES: readonly SegmentOption<SingleRole>[] = [{ value: 'planned', label: 'Planned' }, { value: 'due', label: 'Due' }]

/** The bar's Tab stops in order: its controls less the calendar buttons' hidden pickers, which Tab passes over. */
const trayStops = (tray: HTMLElement): HTMLElement[] => tabbables(tray).filter((el) => el.tabIndex >= 0)
export function MapMakeTask() {
  const request = useMapDialogsStore((s) => s.makeTask)
  const node = useMapsStore((s) => (request && s.openMapId === request.mapId
    ? s.maps.find((m) => m.id === request.mapId)?.nodes.find((n) => n.id === request.nodeId)
    : undefined))
  if (!request || !node) return null
  const dates = ownDates(node)
  return (
    <MapMakeTaskSession
      key={`${request.mapId}:${request.nodeId}`}
      mapId={request.mapId}
      nodeId={request.nodeId}
      rawTitle={node.text}
      initialDates={dates}
    />
  )
}

function MapMakeTaskSession({ mapId, nodeId, rawTitle, initialDates }: {
  mapId: number
  nodeId: string
  rawTitle: string
  initialDates: MapDates | null
}) {
  const [carried, setCarried] = useState<CarriedTaskDates>(() => initialCarriedDates(initialDates))
  const carriedRef = useRef(carried)
  useLayoutEffect(() => { carriedRef.current = carried })

  const plannedEntry = useTypedDate({
    value: carried.doDate ? dayOf(carried.doDate) : undefined,
    mode: 'next',
    onChange: (d) => setCarried((cur) => ({ ...cur, doDate: d ? keyOf(d) : null })),
  })
  const dueEntry = useTypedDate({
    value: carried.dueDate ? dayOf(carried.dueDate) : undefined,
    mode: 'next',
    onChange: (d) => setCarried((cur) => ({ ...cur, dueDate: d ? keyOf(d) : null })),
  })
  const entriesRef = useRef<{ planned: TypedDate; due: TypedDate }>({ planned: plannedEntry, due: dueEntry })
  useLayoutEffect(() => { entriesRef.current = { planned: plannedEntry, due: dueEntry } })

  /** Reads the latest carried dates, including any valid unblurred input in a carried date field. */
  const currentCarried = (): CarriedTaskDates | null => {
    if (!initialDates) return null
    const base = { ...carriedRef.current }
    const { planned, due } = entriesRef.current
    if (planned.input.dirty) {
      if (planned.input.state.kind === 'valid') base.doDate = keyOf(planned.input.state.date)
      else if (planned.input.state.kind === 'empty') base.doDate = null
    }
    if (due.input.dirty) {
      if (due.input.state.kind === 'valid') base.dueDate = keyOf(due.input.state.date)
      else if (due.input.state.kind === 'empty') base.dueDate = null
    }
    return base
  }

  const close = () => {
    useMapDialogsStore.getState().closeMakeTask()
    useMapDialogsStore.getState().revealNode(mapId, nodeId, false)
  }

  /** Returns keyboard focus to Quick Add after one-click date actions so Enter / Tab / Esc work immediately. */
  const focusQuickAdd = () => {
    document.querySelector<HTMLTextAreaElement>(QUICK_ADD_FIELD)?.focus({ preventScroll: true })
  }

  const trayRef = useRef<HTMLDivElement>(null)
  const hasTray = initialDates !== null
  // Shift+Tab in Quick Add's field goes to the bar. Taken before the field's own Tab (Details); the bar's popup, while open, keeps its keys.
  useEffect(() => {
    if (!hasTray) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.target !== document.querySelector(QUICK_ADD_FIELD) || document.querySelector('[data-nlp-popup]')) return
      const first = trayRef.current ? trayStops(trayRef.current).at(0) : undefined
      if (!first) return
      e.preventDefault()
      e.stopPropagation()
      first.focus()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [hasTray])

  /** A date field holding text that is no date: nothing is made until it reads or is put back. The focus goes to it. */
  const heldByUnreadDate = (): boolean => {
    const { planned, due } = entriesRef.current
    const unread = (entry: TypedDate) => entry.input.dirty && entry.input.state.kind === 'invalid'
    const which = unread(planned) ? 'planned' : unread(due) ? 'due' : null
    if (which === null) return false
    trayRef.current?.querySelector<HTMLInputElement>(`[data-make-task-date="${which}"] input[aria-invalid]`)?.focus()
    return true
  }

  const rowDates = useSettingsStore((s) => s.rowDates)
  const today = startOfDay(new Date())
  const startedSingle = initialDates !== null && (initialDates.start === undefined || initialDates.end === undefined)
  const singleKey = (carried.doDate !== null) !== (carried.dueDate !== null) ? (carried.doDate ?? carried.dueDate) : null
  const showSingleSwitch = startedSingle && singleKey !== null

  const plannedDate = carried.doDate ? dayOf(carried.doDate) : undefined
  const dueDate = carried.dueDate ? dayOf(carried.dueDate) : undefined
  const plannedWords = plannedDate ? factDateWords(plannedDate, today, rowDates, 'next') : null
  const dueWords = dueDate ? factDateWords(dueDate, today, rowDates, 'next') : null

  return (
    <>
      <QuickAddBar
        open
        initialDraft={{ rawTitle }}
        onClose={close}
        onSubmit={async (submitted) => !heldByUnreadDate() && (await makeTaskFromItem(nodeId, submitted, currentCarried())) !== null}
        onOpenFullEditor={(submitted) => {
          if (heldByUnreadDate()) return
          void makeTaskFromItem(nodeId, submitted, currentCarried()).then((id) => {
            if (id === null) return
            useMapDialogsStore.getState().closeMakeTask()
            openTask(id)
          })
        }}
      />
      {initialDates !== null && createPortal(
        <DialogLayerContext.Provider value="dialog">
          <div
            ref={trayRef}
            className={styles.tray}
            role="region"
            aria-label="Dates from map"
            aria-keyshortcuts="Shift+Tab"
            data-map-make-task-dates=""
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              // Esc leaves the bar for Quick Add's field, whose own Esc closes (asking first when a title was typed).
              if (e.key === 'Escape' && !e.defaultPrevented) {
                e.preventDefault()
                e.stopPropagation()
                focusQuickAdd()
                return
              }
              if (e.key !== 'Tab' || e.defaultPrevented) return
              // Past either end of the bar, Tab goes back to the field.
              const stops = trayStops(e.currentTarget)
              if (document.activeElement !== (e.shiftKey ? stops.at(0) : stops.at(-1))) return
              e.preventDefault()
              focusQuickAdd()
            }}
            // A date field left by Enter or Esc gives its focus up: it goes to the field, not to the page behind.
            // (A window that loses the focus blurs the control too, and keeps it as the active one: left alone.)
            onBlur={(e) => { if (e.relatedTarget === null && document.activeElement !== e.target) focusQuickAdd() }}
          >
            <div className={styles.heading}>
              <span className={styles.title}>Dates from map</span>
              <kbd className={styles.key} aria-hidden="true">{formatShortcut('Shift-Tab')}</kbd>
              {showSingleSwitch && (
                <span data-make-task-single-role="">
                  <SegmentedControl
                    options={SINGLE_ROLES}
                    value={carried.doDate !== null ? 'planned' : 'due'}
                    onChange={(role) => {
                      setCarried(role === 'planned' ? { doDate: singleKey, dueDate: null } : { doDate: null, dueDate: singleKey })
                      plannedEntry.input.settle(role === 'planned' ? dayOf(singleKey) : null)
                      dueEntry.input.settle(role === 'due' ? dayOf(singleKey) : null)
                      focusQuickAdd()
                    }}
                    look="popover"
                    aria-label="This date is"
                  />
                </span>
              )}
            </div>
            <div className={styles.fields}>
              <div className={styles.field} data-make-task-date="planned">
                <span className={styles.fieldLabel}>Planned</span>
                <div className={styles.fieldControl}>
                  <TypedDateField
                    entry={plannedEntry}
                    label="Planned date"
                    placeholder={NEXT_FOLLOWUP_PLACEHOLDER}
                    date={plannedDate}
                    kind="next"
                    empty="None"
                    words={plannedWords ? <span className={styles.words}>{plannedWords.words}</span> : undefined}
                    fill
                    pick={{ label: 'Pick planned date' }}
                  />
                </div>
                {carried.doDate !== null && (
                  <RemoveButton
                    size={24}
                    label="Clear planned date"
                    tooltip
                    onClick={() => {
                      plannedEntry.set(null)
                      focusQuickAdd()
                    }}
                  />
                )}
              </div>
              <div className={styles.field} data-make-task-date="due">
                <span className={styles.fieldLabel}>Due</span>
                <div className={styles.fieldControl}>
                  <TypedDateField
                    entry={dueEntry}
                    label="Due date"
                    placeholder={NEXT_FOLLOWUP_PLACEHOLDER}
                    date={dueDate}
                    kind="due"
                    empty="None"
                    words={dueWords ? <span className={styles.words}>{dueWords.words}</span> : undefined}
                    fill
                    pick={{ label: 'Pick due date' }}
                  />
                </div>
                {carried.dueDate !== null && (
                  <RemoveButton
                    size={24}
                    label="Clear due date"
                    tooltip
                    onClick={() => {
                      dueEntry.set(null)
                      focusQuickAdd()
                    }}
                  />
                )}
              </div>
            </div>
            {(plannedEntry.help || dueEntry.help) && (
              <p className={styles.hint} aria-live="polite">{plannedEntry.help ?? dueEntry.help}</p>
            )}
          </div>
        </DialogLayerContext.Provider>,
        document.body,
      )}
    </>
  )
}
