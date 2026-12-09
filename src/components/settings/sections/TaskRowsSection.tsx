import { Fragment } from 'react'
import { useSettingsStore, type RowDates } from '../../../stores/settings-store'
import { LIST_ZOOM_SETTING_LABELS, LIST_ZOOM_SETTINGS, type ListZoomSetting } from '../../../utils/list-zoom'
import { MARKER_KEYS } from '../../../models'
import { MARKER_LABELS } from '../../../utils/markers'
import { PriorityRing } from '../../shared/PriorityRing'
import { SegmentedControl, type SegmentOption } from '../../shared/SegmentedControl'
import { SettingRow } from './SettingRow'
import { SettingSwitch } from './SettingSwitch'
import styles from './sections.module.css'

const DATES_OPTIONS: readonly SegmentOption<RowDates>[] = [
  { value: 'relative', label: 'Relative' },
  { value: 'numeric', label: 'MM/DD' },
]

const LIST_ZOOM_OPTIONS: readonly SegmentOption<ListZoomSetting>[] = LIST_ZOOM_SETTINGS.map((zoom) => ({ value: zoom, label: LIST_ZOOM_SETTING_LABELS[zoom] }))

/** The sample checkbox beside each priority's name, px. */
const CUE_RING_SIZE = 16

/** Which priorities make a task's title semibold, beside its ring on the checkbox (each name shows its ring). */
function PriorityCuesSetting() {
  const cues = useSettingsStore((s) => s.priorityCues)
  const setCues = useSettingsStore((s) => s.setPriorityCues)
  return (
    <SettingRow label="Priority cues" help="A semibold title for each priority switched on, beside the ring on the task's checkbox." column>
      <div className={styles.cueGrid}>
        <span />
        <span className={styles.cueHead}>Semibold</span>
        {MARKER_KEYS.map((key) => (
          <Fragment key={key}>
            <span className={styles.cueName}>
              <span className={styles.cueRing} aria-hidden="true" data-cue-ring={key}>
                <PriorityRing
                  summary={{ focus: key === 'focus', urgent: key === 'urgent' ? 'flag' : null, important: key === 'important' }}
                  completed={false}
                  size={CUE_RING_SIZE}
                />
              </span>
              {MARKER_LABELS[key]}
            </span>
            <SettingSwitch label={`${MARKER_LABELS[key]} semibold`} on={cues[key].semibold} onFlip={() => void setCues({ ...cues, [key]: { semibold: !cues[key].semibold } })} />
          </Fragment>
        ))}
      </div>
    </SettingRow>
  )
}

/** Which tasks are stale, in words, for the stale rows' help (the threshold is Tasks › Rules). */
function staleWords(days: number): string {
  return days === 0
    ? 'Nothing goes stale now: Tasks › Rules › Stale after is 0.'
    : `Stale: no change for ${days} ${days === 1 ? 'day' : 'days'} (Tasks › Rules).`
}

/** Which tasks are often delayed, in words, for the dog-ear's help (the threshold is Tasks › Rules). */
function oftenDelayedWords(after: number): string {
  return after === 0
    ? 'Nothing is often delayed now: Tasks › Rules › Often delayed after is 0.'
    : `Often delayed: ${after === 1 ? 'a missed date' : `${after} missed dates in a row`} (Tasks › Rules).`
}

/**
 * Appearance › Task rows: how a task's row looks — the default list zoom, how
 * dates read, what a priority adds, and how a stale task shows (its fade and
 * its cobweb; which tasks are stale is Tasks › Rules) and an often delayed
 * task's dog-ear.
 */
export function TaskRowsSection() {
  const listZoom = useSettingsStore((s) => s.listZoom)
  const setListZoom = useSettingsStore((s) => s.setListZoom)
  const rowDates = useSettingsStore((s) => s.rowDates)
  const setRowDates = useSettingsStore((s) => s.setRowDates)
  const staleAfterDays = useSettingsStore((s) => s.staleAfterDays)
  const staleFade = useSettingsStore((s) => s.staleFade)
  const setStaleFade = useSettingsStore((s) => s.setStaleFade)
  const staleCobwebs = useSettingsStore((s) => s.staleCobwebs)
  const setStaleCobwebs = useSettingsStore((s) => s.setStaleCobwebs)
  const oftenDelayedAfter = useSettingsStore((s) => s.oftenDelayedAfter)
  const dogEars = useSettingsStore((s) => s.oftenDelayedDogEars)
  const setDogEars = useSettingsStore((s) => s.setOftenDelayedDogEars)

  return (
    <div className={styles.section}>
      <SettingRow
        label="Default list zoom"
        help="How a list tab draws its tasks until you zoom it (Ctrl + scroll over the list, or its tab menu): Auto is Stacked in a list narrower than 480px and Rows in a wider one, Stacked puts the details under the name, Rows one row per task, Lines the names alone."
      >
        <SegmentedControl
          options={LIST_ZOOM_OPTIONS}
          value={listZoom}
          onChange={(zoom) => void setListZoom(zoom)}
          look="setting"
          aria-label="Default list zoom"
        />
      </SettingRow>
      <SettingRow label="Dates" help="How task rows show due and follow-up dates. Relative says Today, the weekday for the next six days, else 11/20; MM/DD always says 11/20.">
        <SegmentedControl
          options={DATES_OPTIONS}
          value={rowDates}
          onChange={(dates) => void setRowDates(dates)}
          look="setting"
          aria-label="Dates"
        />
      </SettingRow>
      <PriorityCuesSetting />
      <SettingRow label="Fade stale tasks" help={`A stale task's row is drawn faded until you point at it. ${staleWords(staleAfterDays)}`}>
        <SettingSwitch label="Fade stale tasks" on={staleFade} onFlip={() => void setStaleFade(!staleFade)} />
      </SettingRow>
      <SettingRow label="Cobwebs on stale tasks" help="A stale task gathers a small cobweb in its checkbox.">
        <SettingSwitch label="Cobwebs on stale tasks" on={staleCobwebs} onFlip={() => void setStaleCobwebs(!staleCobwebs)} />
      </SettingRow>
      <SettingRow label="Dog-ears on often delayed tasks" help={`An often delayed task's checkbox gets a folded corner. ${oftenDelayedWords(oftenDelayedAfter)}`}>
        <SettingSwitch label="Dog-ears on often delayed tasks" on={dogEars} onFlip={() => void setDogEars(!dogEars)} />
      </SettingRow>
    </div>
  )
}
