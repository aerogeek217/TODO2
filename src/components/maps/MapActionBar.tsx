import { Fragment, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import styles from './MapActionBar.module.css'

/** Marks a bar of actions floating over the canvas (what a press, a right-click or a drop on it is not the canvas's). */
export const ACTION_BAR_ATTR = 'data-map-action-bar'

/** One button of a bar. */
export interface ActionBarItem {
  /** Names it in the page (`data-action`). */
  id: string
  /** Its name, in its tooltip and to a screen reader. */
  label: string
  /** Its key, in its tooltip beside its name (where it has one). */
  shortcut?: string
  icon: ReactNode
  /** Short visible text for the main actions in a multi-selection. */
  caption?: string
  /**
   * Pressed: the button it was pressed on (what a menu or a picker it opens
   * is anchored to), and whether it was pressed from the keys (Enter or
   * Space: a pointing pick then names its target in a picker).
   */
  onPress: (button: HTMLButtonElement, byKey: boolean) => void
  /** It opens a menu or a picker. */
  popup?: 'menu' | 'dialog'
  /** Its menu or picker is open: drawn pressed. */
  expanded?: boolean
  danger?: boolean
  /** A thin divider before it. */
  divided?: boolean
}

/**
 * A small bar of icon buttons floating over the canvas, drawn as the tool
 * palette is: the actions of what is selected, each named by the app's
 * tooltip. Where it floats is its owner's to say.
 *
 * Its keys, as a toolbar's: one of its buttons is in the Tab order (the one
 * last moved to), ← → (and Home, End) move between them, and Esc gives the
 * focus back to the canvas (`onEscape`).
 */
export function MapActionBar({ label, items, count, onEscape }: { label: string; count?: number; items: readonly ActionBarItem[]; onEscape?: () => void }) {
  const [active, setActive] = useState(0)
  const at = Math.min(active, items.length - 1)
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>(':scope > button')]
    const from = buttons.findIndex((b) => b === document.activeElement)
    const go = (i: number) => {
      e.preventDefault()
      e.stopPropagation()
      const n = buttons.length
      const to = ((i % n) + n) % n
      setActive(to)
      buttons[to]?.focus()
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') go(from + 1)
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') go(from - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(buttons.length - 1)
    else if (e.key === 'Escape' && onEscape) {
      e.preventDefault()
      e.stopPropagation()
      onEscape()
    }
  }
  return (
    <div className={styles.bar} role="toolbar" aria-label={label} aria-orientation="horizontal" onKeyDown={onKeyDown} {...{ [ACTION_BAR_ATTR]: '' }}>
      {count !== undefined && <span className={styles.count}>{count} selected</span>}
      {items.map((item, i) => (
        <Fragment key={item.id}>
          {item.divided && <span className={styles.divider} aria-hidden="true" />}
          <button
            type="button"
            className={`${styles.button} ${item.danger ? styles.danger : ''}`}
            tabIndex={i === at ? 0 : -1}
            aria-label={item.label}
            aria-haspopup={item.popup}
            aria-expanded={item.popup ? item.expanded === true : undefined}
            data-tooltip={item.label}
            data-tooltip-shortcut={item.shortcut}
            data-action={item.id}
            // A press leaves the focus where it was (the page), so the canvas's keys answer at once.
            onMouseDown={(e) => e.preventDefault()}
            onFocus={() => setActive(i)}
            onClick={(e) => item.onPress(e.currentTarget, e.detail === 0)}
          >
            {item.icon}
            {item.caption && <span className={styles.caption}>{item.caption}</span>}
          </button>
        </Fragment>
      ))}
    </div>
  )
}
