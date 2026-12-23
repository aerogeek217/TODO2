import { useCallback, useEffect, useRef, useState } from 'react'
import { EditorState, StateEffect } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { MAP_NOTES_MAX } from '../../models/maps/map-doc'
import { useTypedDraft } from '../../hooks/maps/use-typed-draft'
import { copyNotesRich } from '../../services/notes-export'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useUndoStore } from '../../stores/undo-store'
import { setNodeNotes } from '../../utils/maps/map-edits'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { DialogCloseButton } from '../shared/DialogCloseButton'
import { NotesEditor } from '../task/notes/NotesEditor'
import { NotesToolbar } from '../task/notes/NotesToolbar'
import styles from './MapNotesPopover.module.css'

/** An item's words as a step names it: quoted, cut short. */
function quoted(text: string): string {
  const t = text.trim()
  if (t === '') return 'an item'
  return `“${t.length > 40 ? `${t.slice(0, 40)}…` : t}”`
}

const say = (message: string) => useUndoStore.getState().notify(message)

/** What the app's notes editor is given here: its name, and an item's longest details (typed or pasted past it, nothing is added). */
const DETAILS = [
  EditorView.contentAttributes.of({ 'aria-label': 'Details' }),
  EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || tr.newDoc.length <= MAP_NOTES_MAX || tr.newDoc.length <= tr.startState.doc.length) return tr
    say(`Nothing was added: details hold at most ${MAP_NOTES_MAX.toLocaleString('en-US')} characters.`)
    return []
  }),
]

/** Numbers the popovers opened: what is typed in one is one undo step. */
let openings = 0

/**
 * A plain item's details, in a popover under its row (a task item's are its
 * task's, in the app's own `TaskNotePopover`): Markdown, in the notes editor
 * a task's have, with its toolbar. Opens with the caret at the
 * notes' end. What is typed is written as it is typed, to the map it was
 * opened on (`useTypedDraft`): its ×, Esc, a click off, another map opened,
 * the page closed — nothing loses it. One undo step, no undo bar.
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
  const [name] = useState(() => node?.text ?? '')
  const [mergeKey] = useState(() => `maps:notes:${mapId}:${nodeId}:${++openings}`)
  const { text, type } = useTypedDraft(opened, (notes) => {
    useMapsStore.getState().edit(`Edited the details of ${quoted(name)}`, (doc) => setNodeNotes(doc, nodeId, notes), { quiet: true, mergeKey, mapId })
  })
  const viewRef = useRef<EditorView | null>(null)
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({ effects: StateEffect.appendConfig.of(DETAILS), selection: { anchor: view.state.doc.length } })
    view.focus()
  }, [])
  const copy = useCallback(() => {
    void copyNotesRich(viewRef.current?.state.doc.toString() ?? '').then((ok) => say(ok ? 'Copied rich text — paste into OneNote/Word' : 'Copy failed'))
  }, [])

  return (
    <AnchoredPicker anchorRef={anchorRef} onClose={onClose} closeOnEscape dialogLabel="Details">
      <div className={styles.popover} data-map-notes="">
        <div className={styles.body}>
        <div className={styles.label}>Details</div>
        <div className={styles.field}>
          <NotesToolbar viewRef={viewRef} onCopy={copy} />
          <NotesEditor value={text} onChange={type} viewRef={viewRef} />
        </div>
        {/* After the field, so Tab from the notes reaches it; drawn in the header's corner. */}
        <DialogCloseButton size={24} className={styles.close} onClick={onClose} />
        </div>
      </div>
    </AnchoredPicker>
  )
}
