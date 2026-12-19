import type { ReactElement, ReactNode } from 'react'
import styles from './EmptyState.module.css'

/** The empty states' line drawings: the icon family's 1.6 stroke, round, at 48px. */
type EmptyIllustration = 'list' | 'layout' | 'person'

const ILLUSTRATIONS: Record<EmptyIllustration, ReactElement> = {
  // A list sheet with a tick badge: nothing left to show.
  list: (
    <>
      <rect x="9" y="7" width="30" height="36" rx="4" />
      <path d="M16 17h16M16 25h11M16 33h7" />
      <circle cx="36" cy="36" r="7" style={{ fill: 'var(--color-surface)' }} />
      <path d="M33 36l2 2 4-4" />
    </>
  ),
  // A layout frame with dashed column lines: no widgets yet.
  layout: (
    <>
      <rect x="6" y="9" width="36" height="30" rx="4" />
      <path d="M18 9v30M30 9v30" strokeDasharray="3 3" />
      <path d="M12 19h2M12 25h2M24 19h2" />
    </>
  ),
  // A person, waiting to be picked.
  person: (
    <>
      <circle cx="24" cy="17" r="7" />
      <path d="M10 40a14 14 0 0 1 28 0" />
      <path d="M34 12l3-3M37 12l-3-3" opacity=".5" />
    </>
  ),
}

interface EmptyStateAction {
  label: string
  onClick: () => void
  /** A leading icon (Add task's +). */
  icon?: ReactNode
}

interface EmptyStateProps {
  illustration: EmptyIllustration
  title: string
  text?: string
  /** Its actions: buttons side by side under the text (a list's Add task · Edit filters). */
  actions?: readonly EmptyStateAction[]
  /** In place of `actions`, when they are more than buttons (the empty layout's widget kinds). */
  children?: ReactNode
}

/**
 * An empty widget or layout: a line illustration, a title, a line of
 * text and its actions, centred in the space it fills.
 */
export function EmptyState({ illustration, title, text, actions, children }: EmptyStateProps): ReactElement {
  return (
    <div className={styles.empty} data-empty-state={illustration}>
      <svg
        className={styles.illustration}
        width="48"
        height="48"
        viewBox="0 0 48 48"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        {ILLUSTRATIONS[illustration]}
      </svg>
      <span className={styles.title}>{title}</span>
      {text && <span className={styles.text}>{text}</span>}
      {actions && actions.length > 0 && (
        <div className={styles.actions}>
          {actions.map((a) => (
            <button key={a.label} type="button" className={styles.action} onClick={a.onClick}>
              {a.icon && <span className={styles.actionIcon} aria-hidden="true">{a.icon}</span>}
              {a.label}
            </button>
          ))}
        </div>
      )}
      {children}
    </div>
  )
}
