import { useRef, useState, type ReactNode } from 'react'
import { IconPicker, type IconPickerProps } from './IconPicker'
import styles from './EntityRows.module.css'

interface EntityIconButtonProps extends Omit<IconPickerProps, 'anchorRef' | 'onClose'> {
  /** The thing's mark as its row draws it (a status's `StatusMark`). */
  mark: ReactNode
  /** The mark in words (`Flag icon`, `Emoji 🔥, muted`): the tooltip, and the button's name `Icon: … . Change`. */
  words: string
  /** The thing's color, which the mark is drawn in. */
  color: string
}

/**
 * The edit row's icon button in an entity list (`EntityRows`): a square
 * holding the thing's mark in its color; a click opens the one icon picker
 * (`IconPicker`) under it, and again closes it. The picker's props pass
 * through (its choices, Recent, `allowNone`, label, `onPick`).
 */
export function EntityIconButton({ mark, words, color, ...picker }: EntityIconButtonProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  return (
    <div className={styles.iconPickerWrap}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.iconPickerBtn}
        style={{ color }}
        aria-label={`Icon: ${words}. Change`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        data-tooltip={words}
      >
        {mark}
      </button>
      {open && <IconPicker {...picker} anchorRef={triggerRef} onClose={() => setOpen(false)} />}
    </div>
  )
}
