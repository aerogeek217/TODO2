import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MAP_NODE_LIMIT, MAP_TEXT_MAX, type MapDoc, type MapPoint, type PersistedMapDoc } from '../../models/maps/map-doc'
import { childrenOf } from '../../utils/maps/outline'
import { createAndMove, moveChoices, moveRows } from '../../utils/maps/organize'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useMapsStore } from '../../stores/maps/maps-store'
import { Dialog, DialogActions } from '../shared/Dialog'
import styles from './MapDialogs.module.css'

export function MoveRowsDialog({ map, ids, newPlace, onMoved, onClose }: {
  map: PersistedMapDoc
  ids: readonly string[]
  newPlace: () => MapPoint
  onMoved?: () => void
  onClose: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const listId = useId()
  const list = useRef<HTMLDivElement>(null)
  const recent = useMapDialogsStore((s) => s.destinations[map.id])
  const boxes = useMemo(() => {
    const rank = (id: string) => recent?.includes(id) ? recent.indexOf(id) : Infinity
    return moveChoices(map, ids).sort((a, b) => rank(a.id) - rank(b.id))
  }, [map, ids, recent])
  const name = query.trim()
  const typed = name.toLowerCase()
  const choices = [...boxes, { id: null, name: 'Unsorted' }]
    .filter((b) => b.name.toLowerCase().includes(typed))
  // A Create row below the matches, as Quick Add has; none when a destination is already named just this.
  const taken = choices.some((b) => b.name.toLowerCase() === typed || b.name.toLowerCase().endsWith(` › ${typed}`))
  const create = name !== '' && !taken && map.nodes.length < MAP_NODE_LIMIT
  const rows = choices.length + (create ? 1 : 0)
  const active = Math.max(0, Math.min(index, rows - 1))
  const pick = (i: number) => {
    const target = choices[i]
    const creating = !target && create && i === choices.length
    if (!target && !creating) return
    const at = creating ? newPlace() : null
    let dest = target?.id
    const moved = useMapsStore.getState().edit(creating ? 'Created box and moved items' : 'Moved items', (doc) => {
      if (target) return moveRows(doc, ids, target.id)
      if (!at) return doc
      const made = createAndMove(doc, ids, name, at)
      dest = made.id
      return made.doc
    })
    onClose()
    if (!moved) return
    onMoved?.()
    const dialogs = useMapDialogsStore.getState()
    if (dest) dialogs.rememberDestination(map.id, dest)
    if (ids[0]) dialogs.revealNode(map.id, ids[0], true)
  }
  useLayoutEffect(() => {
    list.current?.children[active]?.scrollIntoView?.({ block: 'nearest' })
  }, [active, query])
  return (
    <Dialog open title="Move to" onClose={onClose} initialFocusRef={input}>
      <input ref={input} className={styles.input} value={query} aria-label="Find a box" placeholder="Find or create a box"
        role="combobox" aria-controls={listId} aria-expanded aria-autocomplete="list" maxLength={MAP_TEXT_MAX}
        aria-activedescendant={rows ? `${listId}-${active}` : undefined}
        onChange={(e) => { setQuery(e.target.value); setIndex(0) }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') {
            e.preventDefault()
            pick(active)
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setIndex(Math.max(0, Math.min(rows - 1, active + (e.key === 'ArrowDown' ? 1 : -1))))
          }
        }} />
      <div ref={list} id={listId} className={styles.destinations} role="listbox" aria-label="Destinations">
        {choices.map((b, i) => (
          <button key={b.id ?? ''} type="button" role="option" tabIndex={-1} id={`${listId}-${i}`}
            aria-selected={active === i} onClick={() => pick(i)}>{b.name}</button>
        ))}
        {create && <button type="button" role="option" tabIndex={-1} id={`${listId}-${choices.length}`}
          aria-selected={active === choices.length} onClick={() => pick(choices.length)}>Create “{name}” and move here</button>}
      </div>
      {!rows && <span role="status">No room for another box on this map.</span>}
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
