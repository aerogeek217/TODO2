import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { NEXT_FOLLOWUP_PLACEHOLDER } from '../../hooks/use-followup-input'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useSettingsStore } from '../../stores/settings-store'
import { makeTaskFromItem } from '../../services/maps/map-tasks'
import { startOfDay } from '../../utils/date'
import { factDateWords } from '../../utils/fact-dates'
import { dayOf, initialCarriedDates, keyOf, ownDates, type CarriedTaskDates, type MapDates } from '../../utils/maps/map-dates'
import { DialogLayerContext } from '../shared/dialog-layer'
import { RemoveButton } from '../shared/RemoveButton'
import { QuickAddBar } from '../task/QuickAddBar'
import { TypedDateField } from '../task/TypedDateField'
import { useTypedDate, type TypedDate } from '../task/use-typed-date'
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
 * as the planned day and its end as the due date (single day: planned with a
 * one-click switch to due), editable and removable before creation. Undated
 * items render plain Quick Add unchanged.
 */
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
    document.querySelector<HTMLTextAreaElement>('[role="dialog"][aria-label="Quick add task"] textarea')?.focus({ preventScroll: true })
  }

  const rowDates = useSettingsStore((s) => s.rowDates)
  const today = startOfDay(new Date())
  const startedSingle = initialDates !== null && initialDates.end === undefined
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
        onSubmit={async (submitted) => (await makeTaskFromItem(nodeId, submitted, currentCarried())) !== null}
        onOpenFullEditor={(submitted) => {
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
            className={styles.tray}
            role="region"
            aria-label="Dates from map"
            data-map-make-task-dates=""
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !e.defaultPrevented) {
                e.preventDefault()
                e.stopPropagation()
                close()
              }
            }}
          >
            <div className={styles.heading}>
              <span className={styles.title}>Dates from map</span>
              {showSingleSwitch && (
                <div className={styles.toggle} role="group" aria-label="Single date role" data-make-task-single-role="">
                  <button
                    type="button"
                    className={styles.toggleBtn}
                    aria-pressed={carried.doDate !== null}
                    onClick={() => {
                      const d = dayOf(singleKey)
                      setCarried({ doDate: singleKey, dueDate: null })
                      plannedEntry.input.settle(d)
                      dueEntry.input.settle(null)
                      focusQuickAdd()
                    }}
                  >
                    Planned
                  </button>
                  <button
                    type="button"
                    className={styles.toggleBtn}
                    aria-pressed={carried.dueDate !== null}
                    onClick={() => {
                      const d = dayOf(singleKey)
                      setCarried({ doDate: null, dueDate: singleKey })
                      plannedEntry.input.settle(null)
                      dueEntry.input.settle(d)
                      focusQuickAdd()
                    }}
                  >
                    Due
                  </button>
                </div>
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
                    size={22}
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
                    size={22}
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
