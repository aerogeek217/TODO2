import type { ReactNode } from 'react'
import styles from './SegmentedControl.module.css'

export interface SegmentOption<T extends string> {
  value: T
  label: ReactNode
}

/**
 * How the switch reads to assistive tech: `radio` a radio group (one
 * `aria-checked`), `tabs` a tab list (one `aria-selected`, for a switch
 * that changes the panel under it), `toggle` a group of pressed buttons.
 */
export type SegmentSemantics = 'radio' | 'tabs' | 'toggle'

/**
 * Its size and colors: `setting` a Settings row's (28px, touch-sized and the
 * row's width on a phone), `toolbar` a top row's or a widget header's
 * (24px, quiet), `popover` one inside a popover (22px, the raised thumb).
 */
export type SegmentLook = 'setting' | 'toolbar' | 'popover'

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentOption<T>[]
  value: T
  /** Every click, the picked segment's too (the host decides what a repeat does). */
  onChange: (value: T) => void
  semantics?: SegmentSemantics
  look: SegmentLook
  'aria-label'?: string
  'aria-labelledby'?: string
  /** Placement only (a margin, an alignment); the look is the control's. */
  className?: string
}

const GROUP_ROLE: Record<SegmentSemantics, string> = { radio: 'radiogroup', tabs: 'tablist', toggle: 'group' }

/**
 * A two- or three-way switch drawn as one segmented strip: a button per
 * option, the picked one raised. Each segment is a Tab stop, Enter or Space
 * picks it, and the app's focus ring marks it.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  semantics = 'radio',
  look,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  className,
}: SegmentedControlProps<T>) {
  return (
    <div
      className={`${styles.segmented} ${styles[look]}${className ? ` ${className}` : ''}`}
      role={GROUP_ROLE[semantics]}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
    >
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role={semantics === 'radio' ? 'radio' : semantics === 'tabs' ? 'tab' : undefined}
            aria-checked={semantics === 'radio' ? on : undefined}
            aria-selected={semantics === 'tabs' ? on : undefined}
            aria-pressed={semantics === 'toggle' ? on : undefined}
            className={`${styles.segment} ${on ? styles.segmentOn : ''}`}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
