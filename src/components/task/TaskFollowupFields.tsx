import type { MouseEvent, ReactNode } from 'react'
import styles from './TaskDetails.module.css'

/** One follow-up field's parts: the field, then (Next) the quick intervals, and its help line. */
export interface FollowupFieldParts {
  /** The date field (`FactDateField` around its input wrap). */
  field: ReactNode
  /** The quick intervals (`FollowupQuickButtons`), after the field. */
  quick?: ReactNode
  /** What the typed text means, or why it isn't a date (an `aria-live` span), cut with an ellipsis. */
  help?: ReactNode
}

/**
 * The task layout's follow-up fields (feedback 2026-11-15):
 * in the host's footer, just before Mark followed up — the task editor's
 * and the review card's alike, each host keeping its own state —
 * as one block (the band's dates' look): `Follow-up`, Last and Next joined,
 * each with its label inside its box, then the quick intervals. Each label
 * is the field's picture (the field's own name says it). The help lines (what the typed
 * text means, a field's hint) share one slot before the fields, taking the
 * footer's spare room and cut with an ellipsis (`placement: 'footer'`), or
 * after them (`'row'`: the Review widget's medium face, Next alone, a plain
 * label and field with no block). As the footer narrows (its host's
 * container queries) the quick intervals go first, then `Follow-up` and the
 * fields' relative words, then the labels. `last` absent: Next alone (a draft task, the medium face).
 */
export function TaskFollowupFields({ next, last, placement = 'footer' }: {
  next: FollowupFieldParts
  last?: FollowupFieldParts
  placement?: 'footer' | 'row'
}) {
  const help = (last?.help != null || next.help != null) && (
    <div className={styles.followupHelp} data-followup-help="">
      {last?.help}
      {next.help}
    </div>
  )
  if (placement === 'row') {
    return (
      <div className={styles.followupFields} data-task-followup="" data-placement="row">
        <FollowupField which="next" label="Next" parts={next} />
        {help}
      </div>
    )
  }
  return (
    <div className={styles.followupFields} data-task-followup="" data-placement="footer">
      {help}
      <div className={styles.followupBlock} data-followup-block="">
        <span className={styles.followupHeading} aria-hidden="true" data-followup-heading="">Follow-up</span>
        <div className={styles.followupJoined} data-followup-joined="">
          {last && <FollowupField which="last" label="Last" parts={last} joined />}
          <FollowupField which="next" label="Next" parts={next} joined />
        </div>
        <QuickIntervals quick={next.quick} />
      </div>
    </div>
  )
}

function QuickIntervals({ quick }: { quick: ReactNode }) {
  return quick ? <div className={styles.followupQuick} data-followup-quick="">{quick}</div> : null
}

function FollowupField({ which, label, parts, joined = false }: {
  which: 'next' | 'last'
  label: string
  parts: FollowupFieldParts
  /** In the footer's block: the box is this element's, the follow-up bar and the label inside it. */
  joined?: boolean
}) {
  // The bar and the label are inside the drawn box: a press on them is a press on the field.
  const focusField = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target instanceof Element && e.target.closest('[data-fact-date-field]')) return
    e.preventDefault()
    e.currentTarget.querySelector<HTMLInputElement>('input:not([type="date"])')?.focus()
  }
  return (
    <div className={styles.followupField} data-followup-field={which} onMouseDown={joined ? focusField : undefined}>
      {joined && <span className={styles.dateMark} aria-hidden="true" data-kind="followup" />}
      {/* The field's own name says it (`aria-label`); the label is its picture. */}
      <span className={styles.followupLabel} aria-hidden="true" data-followup-label="">{label}</span>
      {parts.field}
      {!joined && <QuickIntervals quick={parts.quick} />}
    </div>
  )
}
