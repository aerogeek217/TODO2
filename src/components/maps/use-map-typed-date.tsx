import { useLayoutEffect, useRef } from 'react'
import { startOfDay } from '../../utils/date'
import { formatFollowupDate, relativeDayPhrase } from '../../utils/followup'
import type { MapDates } from '../../utils/maps/map-dates'
import { dayOf } from '../../utils/maps/map-dates'
import { readMapDate } from '../../utils/maps/map-date-text'
import styles from '../shared/followup/Followup.module.css'
import { useTypedDate, type TypedDate } from '../task/use-typed-date'

/**
 * The task details' typed date entry (`useTypedDate`) for a map's Start or
 * End, a day typed without a year read as a map reads it (`readMapDate`):
 * in what is written, in `input.state` and in the help line.
 */
export function useMapTypedDate({ which, dates, onChange }: {
  which: 'start' | 'end'
  dates: Partial<MapDates>
  onChange: (date: Date | null) => void
}): TypedDate {
  const today = startOfDay(new Date())
  const own = dates[which]
  /** What typing came to, for the day the entry read it as; a day picked is as picked. */
  const meant = useRef<(date: Date) => Date>((date) => date)
  const entry = useTypedDate({ value: own ? dayOf(own) : undefined, mode: 'next', onChange: (date) => onChange(date && meant.current(date)) })
  const { state, text } = entry.input
  const read = state.kind === 'valid' ? readMapDate(text, today, which, dates) : null
  const day = state.kind === 'valid' ? (read?.kind === 'date' ? read.date : state.date) : null
  useLayoutEffect(() => {
    meant.current = (date) => (day && state.kind === 'valid' && date.getTime() === state.date.getTime() ? day : date)
  })
  if (!day || state.kind !== 'valid' || day.getTime() === state.date.getTime()) return entry
  return {
    ...entry,
    input: { ...entry.input, state: { kind: 'valid', date: day } },
    help: (
      <span className={styles.editorHint}>
        → <strong className={styles.helpDate}>{formatFollowupDate(day, today)}</strong>
        {' · '}{relativeDayPhrase(day, today)}
      </span>
    ),
    helpTitle: `→ ${formatFollowupDate(day, today)} · ${relativeDayPhrase(day, today)}`,
  }
}
