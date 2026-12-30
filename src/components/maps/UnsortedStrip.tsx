import type { RefObject } from 'react'
import type { MapNode } from '../../models/maps/map-doc'
import { ChevronDownIcon, ChevronRightIcon } from '../shared/icons'
import { UnsortedLine } from './CanvasNodes'
import { UNSORTED_ATTR, mainPress } from './canvas-context'
import styles from './MapCanvas.module.css'

/**
 * The Unsorted strip floating over the Canvas's right side: the top-level
 * items with no place, in their order, and last a blank New item line —
 * typing into it adds an item (`onStart`, with what was typed), which takes
 * the caret. Its header's chevron collapses it to a pill (`Unsorted 2`)
 * that opens it again (`onFold`; the Canvas remembers it per map). Drawn
 * inside the canvas's context (`useCanvas`), as its lines are.
 */
export function UnsortedStrip({ stripRef, newItemRef, rootRef, unsorted, folded, dropInto = false, onStart, onFold }: {
  stripRef: RefObject<HTMLDivElement | null>
  newItemRef: RefObject<HTMLTextAreaElement | null>
  rootRef: RefObject<HTMLElement | null>
  unsorted: readonly MapNode[]
  /** Collapsed to its pill. */
  folded: boolean
  /** A drag would drop into it (the Canvas's). */
  dropInto?: boolean
  onStart: (text: string) => void
  onFold: (folded: boolean) => void
}) {
  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()
  if (folded) {
    return (
      <div
        ref={stripRef}
        className={`${styles.unsortedPill} ${dropInto ? styles.dropInto : ''}`}
        {...{ [UNSORTED_ATTR]: '' }}
        data-folded=""
        role="group"
        aria-label="Unsorted"
      >
        <button type="button" className={styles.unsortedPillButton} aria-expanded={false} onMouseDown={keepFocus} onClick={() => onFold(false)}>
          <ChevronRightIcon />
          <span>Unsorted</span>
          {unsorted.length > 0 && <span className={styles.count}>{unsorted.length}</span>}
        </button>
      </div>
    )
  }
  return (
    <div
      ref={stripRef}
      className={`${styles.unsorted} ${dropInto ? styles.dropInto : ''}`}
      {...{ [UNSORTED_ATTR]: '' }}
      role="group"
      aria-label="Unsorted"
    >
      <header className={styles.head}>
        <span className={styles.chev}>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Collapse"
            aria-expanded
            onMouseDown={keepFocus}
            onClick={() => onFold(true)}
          >
            <ChevronDownIcon />
          </button>
        </span>
        <span>Unsorted</span>
        {unsorted.length > 0 && <span className={styles.count}>{unsorted.length}</span>}
      </header>
      {unsorted.map((n) => <UnsortedLine key={n.id} node={n} />)}
      {/* The blank New item line, always last: typing into it adds an item, which takes the caret. */}
      <div
        className={`${styles.item} ${styles.newItem}`}
        data-canvas-new-item=""
        onMouseDown={(e) => {
          if (e.target === newItemRef.current || !mainPress(e)) return
          e.preventDefault()
          newItemRef.current?.focus()
        }}
      >
        <span className={`${styles.iconButton} ${styles.kind}`} aria-hidden="true"><span className={styles.dot} /></span>
        <textarea
          ref={newItemRef}
          className={styles.field}
          rows={1}
          value=""
          placeholder="New item"
          aria-label="New item in Unsorted"
          aria-keyshortcuts="Alt+I"
          data-tooltip="New item · Alt+I"
          onChange={(e) => onStart(e.target.value.replace(/[\r\n]+/g, ' '))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault()
            else if (e.key === 'Escape') {
              e.preventDefault()
              rootRef.current?.focus({ preventScroll: true })
            }
          }}
        />
      </div>
    </div>
  )
}
