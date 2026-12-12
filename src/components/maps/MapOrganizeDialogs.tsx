import { useMemo, useRef, useState } from 'react'
import { MAP_TEXT_MAX, type MapDoc } from '../../models/maps/map-doc'
import { childrenOf } from '../../utils/maps/outline'
import { moveChoices } from '../../utils/maps/organize'
import { Dialog, DialogActions } from '../shared/Dialog'
import styles from './MapDialogs.module.css'

export function MoveRowsDialog({ map, ids, onMove, onClose }: {
  map: MapDoc
  ids: readonly string[]
  onMove: (target: string | null) => void
  onClose: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const boxes = useMemo(() => moveChoices(map, ids), [map, ids])
  const choices = [...boxes, { id: null, name: 'Unsorted' }]
    .filter((b) => b.name.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <Dialog open title="Move to" onClose={onClose} initialFocusRef={input}>
      <input ref={input} className={styles.input} value={query} aria-label="Find a box" placeholder="Find a box"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && choices[0]) {
            e.preventDefault()
            onMove(choices[0].id)
          }
        }} />
      <div className={styles.destinations}>
        {choices.map((b) => <button type="button" key={b.id ?? ''} onClick={() => onMove(b.id)}>{b.name}</button>)}
        {!choices.length && <span>No matching boxes</span>}
      </div>
      <DialogActions><button type="button" className={styles.ghost} onClick={onClose}>Cancel</button></DialogActions>
    </Dialog>
  )
}

export function CompareDialog({ map, id, onCompare, onClose }: {
  map: MapDoc
  id?: string
  onCompare: (question: string, names: string[]) => string | undefined
  onClose: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [question, setQuestion] = useState(() => map.nodes.find((n) => n.id === id)?.text ?? '')
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const existing = id ? childrenOf(map, id) : []
  const names = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
  const valid = question.trim() && names.length + existing.length >= 2
  const blocked = existing.some((n) => n.taskId !== undefined)
  return (
    <Dialog open title="Compare options" initialFocusRef={input} onClose={onClose}>
      <form className={styles.form} onSubmit={(e) => {
        e.preventDefault()
        if (valid && !blocked) setError(onCompare(question, names) ?? '')
      }}>
        <label className={styles.label}>Question
          <input ref={input} className={styles.input} placeholder="What are you deciding?" maxLength={MAP_TEXT_MAX}
            value={question} onChange={(e) => setQuestion(e.target.value)} />
        </label>
        {existing.length > 0 && <div className={styles.options}>
          {existing.map((n) => <span key={n.id}>{n.text || 'Untitled'}</span>)}
        </div>}
        <label className={styles.label}>{existing.length ? 'Add options' : 'Options'}
          <textarea className={`${styles.input} ${styles.alternatives}`} placeholder="One option per line"
            value={text} onChange={(e) => { setText(e.target.value); setError('') }} />
        </label>
        <p className={styles.hint} role="status">{blocked ? 'Move linked tasks under an option before comparing.' :
          error || 'Compare two or more options side by side. Add reasons, risks and questions to each.'}</p>
        <DialogActions>
          <button type="button" className={styles.ghost} onClick={onClose}>Cancel</button>
          <button type="submit" className={styles.primary} disabled={!valid || blocked}>Compare</button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
