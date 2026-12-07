import { Fragment, useCallback, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { usePopoverAnchor, type AnchorRect } from '../../hooks/use-popover-anchor'
import { useHistory } from '../../hooks/use-history'
import { undoHistoryRow } from '../../services/history'
import { historyDayLabel, historyTime, type HistoryRow } from '../../services/history-rows'
import { useStatusStore } from '../../stores/status-store'
import { useUIStore } from '../../stores/ui-store'
import { useUndoStore } from '../../stores/undo-store'
import { attrSelector, CONFIRM_STACK_ATTR, HISTORY_BUTTON_ATTR, HISTORY_POPOVER_ATTR } from '../../utils/dom-contract'
import { CheckIcon, HistoryIcon, PencilIcon, PlusIcon } from '../shared/icons'
import { PopoverRoot } from '../shared/PopoverRoot'
import { StatusMark } from '../shared/StatusMark'
import { usePopoverFocus } from '../shared/use-popover-focus'
import styles from './HistoryButton.module.css'

/** The gap between the top bar's bottom edge and what opens under the button, px. */
const UNDER_TOP_BAR_GAP_PX = 6

/** The undo bar and the New notice (`overlays/ConfirmationStack`): a press there is not outside History. */
const confirmStackRef: RefObject<HTMLElement | null> = {
  get current() { return document.querySelector<HTMLElement>(attrSelector(CONFIRM_STACK_ATTR)) },
}

/**
 * The top bar's History button, before the gear, in the gear's shape: pressed
 * while History or the undo bar is open. A click opens History
 * (`HistoryPopover`); the undo bar and the New notice open under it too
 * (`overlays/ConfirmationStack`). `className` / `openClassName`: the gear's.
 */
export function HistoryButton({ barRef, className, openClassName }: {
  barRef: RefObject<HTMLElement | null>
  className: string
  openClassName: string
}) {
  const open = useUIStore((s) => s.historyOpen)
  const barShown = useUndoStore((s) => s.snackbar != null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  // Where History hangs, measured as it opens.
  const [rect, setRect] = useState<AnchorRect | null>(null)
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`${className} ${open || barShown ? openClassName : ''}`}
        onClick={() => {
          setRect(anchorRect(triggerRef.current, barRef.current))
          useUIStore.getState().setHistoryOpen(!open)
        }}
        aria-label="History"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-tooltip="History"
        {...{ [HISTORY_BUTTON_ATTR]: '' }}
      >
        <HistoryIcon />
      </button>
      {open && <HistoryPopover rect={rect} triggerRef={triggerRef} />}
    </>
  )
}

/** Where History hangs: the button's sides, the top bar's bottom edge. */
function anchorRect(trigger: HTMLElement | null, bar: HTMLElement | null): AnchorRect | null {
  if (!trigger) return null
  const r = trigger.getBoundingClientRect()
  return { left: r.left, right: r.right, top: r.top, bottom: bar?.getBoundingClientRect().bottom ?? r.bottom }
}

const KIND_ICON: Partial<Record<HistoryRow['kind'], () => ReactNode>> = {
  completed: () => <CheckIcon size={12} />,
  created: () => <PlusIcon size={12} />,
}

/**
 * History: the changes made to tasks, newest first under day labels, from
 * the stored log (`useHistory`): 50 rows, and `Earlier` for 50 more. A row
 * that can be undone alone has Undo (on hover and focus; the newest always);
 * a click on its text opens the task's editor (several tasks: the task
 * dialog). Under the top bar, its right edge on the button's.
 */
function HistoryPopover({ rect, triggerRef }: {
  rect: AnchorRect | null
  triggerRef: RefObject<HTMLButtonElement | null>
}) {
  const close = useCallback(() => useUIStore.getState().setHistoryOpen(false), [])
  // The button itself (its click toggles History) and the undo bar under it are not outside.
  const insideRefs = useMemo(() => [triggerRef, confirmStackRef], [triggerRef])
  const { panelRef, style } = usePopoverAnchor({
    anchor: rect ? { kind: 'rect', ...rect } : { kind: 'ref', ref: triggerRef },
    open: true,
    placement: 'bottom-end',
    offset: UNDER_TOP_BAR_GAP_PX,
    closeOnScroll: false,
    extraInsideRefs: insideRefs,
    onClose: close,
  })
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const setPopover = useCallback((el: HTMLDivElement | null) => {
    popoverRef.current = el
    panelRef(el)
  }, [panelRef])
  const onKeyDown = usePopoverFocus({ open: true, panelRef: popoverRef, triggerRef })
  const { rows, more, showEarlier } = useHistory(true)
  const statuses = useStatusStore((s) => s.statuses)
  const now = new Date()

  const openRow = (row: HistoryRow) => {
    close()
    const ui = useUIStore.getState()
    const [only] = row.todoIds
    if (row.todoIds.length === 1 && only != null) ui.openEditPopup(only)
    else ui.showTaskDialog({ title: row.name, glyph: 'list', description: 'The tasks this change was made to.', source: { kind: 'todos', todoIds: row.todoIds } })
  }
  const undo = (row: HistoryRow) => {
    void undoHistoryRow(row).finally(() => {
      // The row's Undo goes once it is undone: the focus stays in History.
      const panel = popoverRef.current
      if (panel && !panel.contains(document.activeElement)) panel.focus()
    })
  }

  let lastDay = ''
  return createPortal(
    <PopoverRoot
      ref={setPopover}
      className={styles.popover}
      style={{ position: style.position, left: style.left, top: style.top }}
      role="dialog"
      aria-label="History"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      {...{ [HISTORY_POPOVER_ATTR]: '' }}
    >
      {rows?.length === 0 && <p className={styles.empty}>No changes yet.</p>}
      {rows?.map((row, i) => {
        const day = historyDayLabel(row.at, now)
        const label = day !== lastDay ? day : null
        lastDay = day
        const status = row.statusId != null ? statuses.find((s) => s.id === row.statusId) : undefined
        return (
          <Fragment key={row.key}>
            {label && <div className={styles.day}>{label}</div>}
            <div className={`${styles.row} ${row.undoable ? styles.undoable : ''} ${i === 0 && row.undoable ? styles.newest : ''}`} data-history-row="">
              <button type="button" className={styles.name} onClick={() => openRow(row)}>
                <span className={styles.icon} aria-hidden="true">{KIND_ICON[row.kind]?.() ?? <PencilIcon size={12} />}</span>
                <span className={styles.text}>{row.name}</span>
              </button>
              {status && (
                <span className={styles.status}>
                  <span className={styles.statusMark} style={{ color: status.color }}><StatusMark status={status} filled /></span>
                  <span className={styles.statusName}>{status.name}</span>
                </span>
              )}
              <span className={styles.trail}>
                <span className={styles.time}>{historyTime(row.at)}</span>
                {row.undoable && (
                  <button type="button" className={styles.undo} onClick={() => undo(row)} aria-label={`Undo: ${row.name}`}>
                    Undo
                  </button>
                )}
              </span>
            </div>
          </Fragment>
        )
      })}
      {more && (
        <button type="button" className={styles.earlier} onClick={showEarlier}>Earlier</button>
      )}
    </PopoverRoot>,
    document.body,
  )
}
