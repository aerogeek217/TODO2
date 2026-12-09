import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { MAP_NOTES_MAX } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { setNodeNotes } from '../../utils/maps/map-edits'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { DialogCloseButton } from '../shared/DialogCloseButton'
import styles from './MapNotesPopover.module.css'

/** An item's words as a step names it: quoted, cut short. */
function quoted(text: string): string {
  const t = text.trim()
  if (t === '') return 'an item'
  return `“${t.length > 40 ? `${t.slice(0, 40)}…` : t}”`
}

/**
 * A plain item's notes, in a popover under its row (a task item's are its
 * task's, in the app's own `TaskNotePopover`). Opens with the caret at the
 * notes' end. Its ×, Esc, a click off or anything else that closes it keeps
 * what was typed: the notes are written as it goes away (one undo step, no undo
 * bar), as the task row's notes popover keeps its own.
 */
export function MapNotesPopover({ mapId, nodeId, anchor, onClose }: {
  mapId: number
  nodeId: string
  /** The line it opens under. */
  anchor: HTMLElement
  onClose: () => void
}) {
  const anchorRef = useRef<HTMLElement | null>(anchor)
  const node = useMapsStore((s) => s.maps.find((m) => m.id === mapId)?.nodes.find((n) => n.id === nodeId))
  const [opened] = useState(() => node?.notes ?? '')
  const [text, setText] = useState(opened)
  // What a close writes: kept outside React's state so the unmount reads the last keystroke.
  const typedRef = useRef({ text: opened, name: node?.text ?? '' })
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const labelId = useId()

  useLayoutEffect(() => {
    const field = fieldRef.current
    if (!field) return
    field.focus({ preventScroll: true })
    field.setSelectionRange(field.value.length, field.value.length)
  }, [])

  // However it closes, what was typed is written (unchanged notes write nothing).
  useEffect(() => {
    const typed = typedRef
    return () => {
      const { text: notes, name } = typed.current
      const { maps, openMapId } = useMapsStore.getState()
      if (openMapId !== mapId || !maps.some((m) => m.id === mapId)) return
      useMapsStore.getState().edit(`Edited the details of ${quoted(name)}`, (doc) => setNodeNotes(doc, nodeId, notes), { quiet: true })
    }
  }, [mapId, nodeId])

  return (
    <AnchoredPicker anchorRef={anchorRef} onClose={onClose} closeOnEscape dialogLabel="Details">
      <div className={styles.popover} data-map-notes="">
        <div className={styles.body}>
        <label id={labelId} className={styles.label} htmlFor={`${labelId}-field`}>Details</label>
        <textarea
          id={`${labelId}-field`}
          ref={fieldRef}
          className={styles.field}
          value={text}
          maxLength={MAP_NOTES_MAX}
          onChange={(e) => {
            typedRef.current.text = e.target.value
            setText(e.target.value)
          }}
        />
        {/* After the field, so Tab from the notes reaches it; drawn in the header's corner. */}
        <DialogCloseButton size={24} className={styles.close} onClick={onClose} />
        </div>
      </div>
    </AnchoredPicker>
  )
}
