import { useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { NEXT_FOLLOWUP_PLACEHOLDER } from '../../hooks/use-followup-input'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useSettingsStore } from '../../stores/settings-store'
import { factDateWords } from '../../utils/fact-dates'
import { startOfDay } from '../../utils/date'
import { dayOf, keyOf } from '../../utils/maps/map-dates'
import { setDatesOf } from '../../utils/maps/item-selection'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { TypedDateField } from '../task/TypedDateField'
import type { TypedDate } from '../task/use-typed-date'
import { useMapTypedDate } from './use-map-typed-date'
import styles from './MapDatesPopover.module.css'

type Which = 'start' | 'end'

const NO_OTHERS: readonly string[] = []

/**
 * An item's or a part's dates, in a popover under it (the notes popover's
 * shell): **Start** and **End**, each the task details' own date field
 * (`TypedDateField`: typed `1/18`, `fri` or `2w`, or picked from the
 * calendar), and **Clear dates** at its foot. Tab goes from Start to End.
 * A field is written when it is left (⏎ and Tab leave it), and however the
 * popover closes what was typed
 * is kept: each change one undo step (`maps-store.setNodeDates`). One date
 * alone stays in its field; an end before its start swaps with it.
 *
 * For several items (`others`, beside `nodeId`), each field shows the date
 * they share (none when they differ) and sets it on all of them, each
 * keeping its other date; Clear dates clears them all. One step each.
 */
export function MapDatesPopover({ mapId, nodeId, others = NO_OTHERS, anchor, onClose }: {
  mapId: number
  nodeId: string
  /** More items given the same dates (a selection of items). */
  others?: readonly string[]
  /** The line or box it opens under. */
  anchor: HTMLElement
  onClose: () => void
}) {
  const anchorRef = useRef<HTMLElement | null>(anchor)
  const ids = useMemo(() => [nodeId, ...others], [nodeId, others])
  // The date the items share (each field), else none.
  const shared = useMapsStore(useShallow((s) => {
    const nodes = s.maps.find((m) => m.id === mapId)?.nodes.filter((n) => ids.includes(n.id)) ?? []
    const one = (which: Which) => {
      const keys = new Set(nodes.map((n) => n[which]))
      return keys.size === 1 ? [...keys][0] : undefined
    }
    return { start: one('start'), end: one('end'), any: nodes.some((n) => n.start !== undefined || n.end !== undefined), found: nodes.length > 0 }
  }))
  const node = shared.found ? shared : undefined
  const labelId = useId()
  const panelRef = useRef<HTMLDivElement>(null)

  /** Writes one field's date (null: emptied) beside the other's as stored now (several: on each, beside its own). */
  const write = (which: Which, date: Date | null) => {
    const { maps, openMapId } = useMapsStore.getState()
    if (openMapId !== mapId) return
    const key = date ? keyOf(date) : null
    if (ids.length > 1) {
      const verb = key === null ? 'Cleared' : 'Set'
      useMapsStore.getState().edit(`${verb} the ${which === 'start' ? 'start' : 'end'} of ${ids.length} items`, (doc) => setDatesOf(doc, ids, which, key))
      return
    }
    const now = maps.find((m) => m.id === mapId)?.nodes.find((n) => n.id === nodeId)
    if (!now) return
    const start = which === 'start' ? key : (now.start ?? null)
    const end = which === 'end' ? key : (now.end ?? null)
    useMapsStore.getState().setNodeDates(nodeId, start, end)
  }

  const startEntry = useMapTypedDate({ which: 'start', dates: { start: node?.start, end: node?.end }, onChange: (d) => write('start', d) })
  const endEntry = useMapTypedDate({ which: 'end', dates: { start: node?.start, end: node?.end }, onChange: (d) => write('end', d) })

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
            disabled={!shared.any}
            onClick={() => {
              // Nothing typed is written after it.
              cleared.current = true
              if (ids.length > 1) useMapsStore.getState().edit(`Cleared the dates of ${ids.length} items`, (doc) => setDatesOf(doc, ids, 'both', null))
              else useMapsStore.getState().setNodeDates(nodeId, null, null)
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
