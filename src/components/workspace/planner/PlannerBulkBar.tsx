import { useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import type { PersistedTodoItem } from '../../../models'
import { planPlannerTasks, snoozePlannerTasks } from '../../../services/planner-drop'
import { useTodoStore } from '../../../stores/todo-store'
import { useUIStore } from '../../../stores/ui-store'
import { KEEPS_SELECTION_ATTR } from '../../../utils/dom-contract'
import { plannerPlannedDay, type PlannerTarget, type PlannerWindow } from '../../../utils/planner'
import { FollowupFlagIcon } from '../../shared/FollowupIcons'
import { CheckIcon, ClockIcon, CloseIcon, WidgetKindIcon } from '../../shared/icons'
import { MenuPopover, type MenuEntry } from '../../shared/MenuPopover'
import { pickDate } from '../../shared/pick-date'
import { StatusIcon } from '../../shared/StatusIcon'
import { pickPlanDateItem, planDayItems } from '../../task/plan-menu'
import { BulkFollowupPopover } from '../list/BulkFollowupPopover'
import styles from './PlannerBulkBar.module.css'

/** The day every one of `days` is, or undefined when they differ or one has none. */
function sharedDay(days: ReadonlyArray<Date | null | undefined>): Date | undefined {
  const first = days[0]
  return first && days.every((d) => d?.getTime() === first.getTime()) ? first : undefined
}

/** One of the bar's actions: an icon and its words, the words giving way in a narrow Planner (`primary`: they stay). */
function Action({ icon, label, tooltip, primary, open, menu, buttonRef, onClick }: {
  icon: ReactNode
  label: string
  tooltip?: string
  primary?: boolean
  /** Its menu or popover is open. */
  open?: boolean
  menu?: 'menu' | 'dialog'
  buttonRef?: Ref<HTMLButtonElement>
  onClick: (button: HTMLButtonElement) => void
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className={`${styles.action} ${primary ? styles.primary : ''}`}
      aria-label={label}
      aria-haspopup={menu}
      aria-expanded={menu ? open === true : undefined}
      data-open={open ? '' : undefined}
      data-tooltip={tooltip ?? label}
      onClick={(e) => onClick(e.currentTarget)}
    >
      {icon}
      <span className={styles.words}>{label}</span>
    </button>
  )
}

/**
 * The bar at a Planner's foot while rows are selected (desktop): how many,
 * then **Plan for…** (the window's days and Pick a date…, each task planned
 * outright), **Snooze** (each to the day after its own), **Due date**,
 * **Follow-up** (a list's popover for a selection), **Complete** (asked, as
 * a list's) and Clear selection. Plan for… and Snooze write the plan only,
 * one undo step for all of them with the snackbar's Undo
 * (`services/planner-drop`), and clear the selection: the rows have moved.
 */
export function PlannerBulkBar({ tasks, window }: { tasks: readonly PersistedTodoItem[]; window: PlannerWindow }) {
  const [open, setOpen] = useState<'plan' | 'followup' | null>(null)
  const planRef = useRef<HTMLButtonElement>(null)
  const followupRef = useRef<HTMLButtonElement>(null)
  const ids = useMemo(() => tasks.map((t) => t.id), [tasks])
  const clear = () => useUIStore.getState().clearSelection()
  const plan = (target: PlannerTarget) => {
    if (target.kind !== 'day') return
    void planPlannerTasks(ids, target.day, window.today)
    clear()
  }
  const planned = { doDate: sharedDay(tasks.map((t) => plannerPlannedDay(t))) }
  const planEntries: MenuEntry[] = [
    ...planDayItems(planned, window, plan),
    { kind: 'separator' },
    pickPlanDateItem(planned, window.today, plan),
  ]
  const toggle = (what: 'plan' | 'followup') => setOpen((cur) => (cur === what ? null : what))
  return (
    <div
      className={styles.bar}
      role="toolbar"
      aria-label="Selected tasks"
      data-testid="planner-bulk-bar"
      {...{ [KEEPS_SELECTION_ATTR]: '' }}
    >
      <span className={styles.count} role="status">{ids.length} selected</span>
      <Action
        primary
        buttonRef={planRef}
        icon={<WidgetKindIcon kind="planner" />}
        label="Plan for…"
        tooltip="Plan them for a day"
        menu="menu"
        open={open === 'plan'}
        onClick={() => toggle('plan')}
      />
      <Action
        icon={<ClockIcon />}
        label="Snooze"
        tooltip="Plan each for the day after its own"
        onClick={() => {
          void snoozePlannerTasks(ids, window)
          clear()
        }}
      />
      <Action
        icon={<StatusIcon icon="calendar" />}
        label="Due date"
        tooltip="Set due date"
        onClick={(button) => pickDate({
          value: sharedDay(tasks.map((t) => t.dueDate)),
          anchor: button.getBoundingClientRect(),
          onPick: (day) => { void useTodoStore.getState().bulkSetDeadline(ids, day) },
        })}
      />
      <Action
        buttonRef={followupRef}
        icon={<FollowupFlagIcon />}
        label="Follow-up"
        tooltip="Set follow-up"
        menu="dialog"
        open={open === 'followup'}
        onClick={() => toggle('followup')}
      />
      <Action
        icon={<CheckIcon />}
        label="Complete"
        tooltip="Complete (Space)"
        onClick={() => useUIStore.getState().showBulkConfirmation('complete', ids)}
      />
      <button
        type="button"
        className={styles.clear}
        aria-label="Clear selection"
        data-tooltip="Clear selection (Esc)"
        onClick={clear}
      >
        <CloseIcon size={12} />
      </button>
      {open === 'plan' && (
        <MenuPopover anchorRef={planRef} entries={planEntries} label="Plan for" width={216} placement="top-start" onClose={() => setOpen(null)} />
      )}
      {open === 'followup' && <BulkFollowupPopover tasks={tasks} anchorRef={followupRef} onClose={() => setOpen(null)} />}
    </div>
  )
}
