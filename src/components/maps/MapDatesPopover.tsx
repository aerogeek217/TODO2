import { useEffect, useId, useLayoutEffect, useRef } from 'react'
import { NEXT_FOLLOWUP_PLACEHOLDER } from '../../hooks/use-followup-input'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useSettingsStore } from '../../stores/settings-store'
import { factDateWords } from '../../utils/fact-dates'
import { startOfDay } from '../../utils/date'
import { dayOf, keyOf } from '../../utils/maps/map-dates'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { TypedDateField } from '../task/TypedDateField'
import { useTypedDate, type TypedDate } from '../task/use-typed-date'
import styles from './MapDatesPopover.module.css'

type Which = 'start' | 'end'

/**
 * An item's or a part's dates, in a popover under it (the notes popover's
 * shell): **Start** and **End**, each the task details' own date field
 * (`TypedDateField`: typed `1/18`, `fri` or `2w`, or picked from the
 * calendar), and **Clear dates** at its foot. Tab goes from Start to End.
 * A field is written when it is left (⏎ and Tab leave it), and however the
 * popover closes what was typed
 * is kept: each change one undo step (`maps-store.setNodeDates`). One date
 * alone is a start; an end before its start swaps with it.
 */
export function MapDatesPopover({ mapId, nodeId, anchor, onClose }: {
  mapId: number
  nodeId: string
  /** The line or box it opens under. */
  anchor: HTMLElement
  onClose: () => void
}) {
  const anchorRef = useRef<HTMLElement | null>(anchor)
  const node = useMapsStore((s) => s.maps.find((m) => m.id === mapId)?.nodes.find((n) => n.id === nodeId))
  const labelId = useId()
  const panelRef = useRef<HTMLDivElement>(null)

  /** Writes one field's date (null: emptied) beside the other's as stored now. */
  const write = (which: Which, date: Date | null) => {
    const { maps, openMapId } = useMapsStore.getState()
    if (openMapId !== mapId) return
    const now = maps.find((m) => m.id === mapId)?.nodes.find((n) => n.id === nodeId)
    if (!now) return
    const key = date ? keyOf(date) : null
    const start = which === 'start' ? key : (now.start ?? null)
    const end = which === 'end' ? key : (now.end ?? null)
    useMapsStore.getState().setNodeDates(nodeId, start, end)
  }

  const startEntry = useTypedDate({ value: node?.start ? dayOf(node.start) : undefined, mode: 'next', onChange: (d) => write('start', d) })
  const endEntry = useTypedDate({ value: node?.end ? dayOf(node.end) : undefined, mode: 'next', onChange: (d) => write('end', d) })

  // However it closes, a field typed in and not yet left is written (as leaving it would).
  const entries = useRef<Record<Which, TypedDate>>({ start: startEntry, end: endEntry })
  useLayoutEffect(() => { entries.current = { start: startEntry, end: endEntry } })
  const writeRef = useRef(write)
  useLayoutEffect(() => { writeRef.current = write })
  const cleared = useRef(false)
  useEffect(() => () => {
    if (cleared.current) return
    for (const which of ['start', 'end'] as const) {
      const { input } = entries.current[which]
      if (!input.dirty) continue
      if (input.state.kind === 'valid') writeRef.current(which, input.state.date)
      else if (input.state.kind === 'empty') writeRef.current(which, null)
    }
  }, [])

  // Opens with the caret in Start.
  useLayoutEffect(() => {
    panelRef.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true })
  }, [])

  const rowDates = useSettingsStore((s) => s.rowDates)
  const today = startOfDay(new Date())
  const field = (which: Which, entry: TypedDate) => {
    const key = which === 'start' ? node?.start : node?.end
    const date = key ? dayOf(key) : undefined
    const label = which === 'start' ? 'Start' : 'End'
    const words = date ? factDateWords(date, today, rowDates, 'next') : null
    const under = entry.help ?? words?.relative
    return (
      <div className={styles.field} data-map-date={which}>
        <span className={styles.label} id={`${labelId}-${which}`}>{label}</span>
        <TypedDateField
          entry={entry}
          label={`${label} date`}
          placeholder={NEXT_FOLLOWUP_PLACEHOLDER}
          date={date}
          kind="next"
          empty="None"
          // The day alone at rest, as the Due field shows it: how far it is is the line under it.
          words={words ? <span className={styles.words}>{words.words}</span> : undefined}
          fill
          clear={{ label: `Clear ${label.toLowerCase()} date` }}
          pick={{ label: `Pick ${label.toLowerCase()} date` }}
        />
        <span className={styles.under} aria-live="polite">{under}</span>
      </div>
    )
  }

  return (
    <AnchoredPicker anchorRef={anchorRef} onClose={onClose} closeOnEscape dialogLabel="Dates">
      <div
        ref={panelRef}
        className={styles.popover}
        data-map-dates=""
        // Tab goes from Start to End (Shift+Tab back), past the field's ×: leaving the field writes it, as Tab does.
        onKeyDown={(e) => {
          if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return
          const input = (which: Which) => panelRef.current?.querySelector<HTMLInputElement>(`[data-map-date="${which}"] input`) ?? null
          const to = !e.shiftKey && e.target === input('start') ? input('end') : e.shiftKey && e.target === input('end') ? input('start') : null
          if (!to) return
          e.preventDefault()
          to.focus({ preventScroll: true })
        }}
      >
        <div className={styles.body}>
          {field('start', startEntry)}
          {field('end', endEntry)}
        </div>
        <div className={styles.foot}>
          <button
            type="button"
            className={styles.clear}
            disabled={node?.start === undefined}
            onClick={() => {
              // Nothing typed is written after it.
              cleared.current = true
              useMapsStore.getState().setNodeDates(nodeId, null, null)
              onClose()
            }}
          >
            Clear dates
          </button>
        </div>
      </div>
    </AnchoredPicker>
  )
}
