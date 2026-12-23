import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MAP_NODE_LIMIT, MAP_TEXT_MAX, isMapObjectRole, type MapDoc, type MapPoint, type PersistedMapDoc } from '../../models/maps/map-doc'
import { optionRows } from '../../utils/maps/map-compare'
import { kidsByParent, mapTables } from '../../utils/maps/map-tables'
import { createAndMove, moveChoices, moveRows } from '../../utils/maps/organize'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useMapsStore } from '../../stores/maps/maps-store'
import { Dialog, DialogActions } from '../shared/Dialog'
import { SegmentedControl, type SegmentOption } from '../shared/SegmentedControl'
import styles from './MapDialogs.module.css'

/** A box of this map or Unsorted; another map, or a box of it (`boxId`, `name` its path there). */
type Destination = { id: string | null; name: string } | { mapId: number; map: string; boxId?: string; name: string }

/**
 * Move to…: a box of this map, Unsorted, or another map (those with a tab;
 * the things go to its canvas, items to its Unsorted) or a box of it, listed
 * under the map, found by name, or a new box of the name typed. Objects of the canvas go to another map only.
 */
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
  const allMaps = useMapsStore((s) => s.maps)
  const boxes = useMemo((): Destination[] => {
    if (map.nodes.some((n) => ids.includes(n.id) && isMapObjectRole(n.role))) return []
    const rank = (id: string) => recent?.includes(id) ? recent.indexOf(id) : Infinity
    return [...moveChoices(map, ids).sort((a, b) => rank(a.id) - rank(b.id)), { id: null, name: 'Unsorted' }]
  }, [map, ids, recent])
  const elsewhere = useMemo((): Extract<Destination, { mapId: number }>[] => allMaps
    .filter((m) => m.id !== map.id && m.archived !== true)
    .flatMap((m) => [
      { mapId: m.id, map: m.name, name: m.name },
      // Boxes only where this map's are offered: an object of the canvas is never in one.
      ...(boxes.length > 0 ? moveChoices(m, []).map((b) => ({ mapId: m.id, map: m.name, boxId: b.id, name: b.name })) : []),
    ]), [allMaps, map.id, boxes])
  const name = query.trim()
  const typed = name.toLowerCase()
  const inMap = boxes.filter((b) => b.name.toLowerCase().includes(typed))
  const choices: Destination[] = [
    ...inMap,
    ...elsewhere.filter((d) => ('boxId' in d ? `${d.map} › ${d.name}` : d.map).toLowerCase().includes(typed)),
  ]
  // A Create row below the matches, as Quick Add has; none when a destination is already named just this.
  const taken = inMap.some((b) => b.name.toLowerCase() === typed || b.name.toLowerCase().endsWith(` › ${typed}`))
  const create = boxes.length > 0 && name !== '' && !taken && map.nodes.length < MAP_NODE_LIMIT
  const rows = choices.length + (create ? 1 : 0)
  const active = Math.max(0, Math.min(index, rows - 1))
  const pick = (i: number) => {
    const target = choices[i]
    const creating = !target && create && i === choices.length
    if (!target && !creating) return
    if (target && 'mapId' in target) {
      onClose()
      if (useMapsStore.getState().moveToMap(ids, target.mapId, target.boxId)) onMoved?.()
      return
    }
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
      <input ref={input} className={styles.input} value={query} aria-label={boxes.length > 0 ? 'Find a box or map' : 'Find a map'} placeholder={boxes.length > 0 ? 'Find a box or map, or create a box' : 'Find a map'}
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
          <button key={'mapId' in b ? `map-${b.mapId}-${b.boxId ?? ''}` : b.id ?? ''} type="button" role="option" tabIndex={-1} id={`${listId}-${i}`}
            className={'mapId' in b && b.boxId !== undefined ? styles.destinationInside : undefined}
            aria-selected={active === i} onClick={() => pick(i)}>
            {'mapId' in b && b.boxId !== undefined && <span className={styles.destinationMap}>{b.map} › </span>}
            {b.name}
            {'mapId' in b && b.boxId === undefined && <>{' '}<span className={styles.destinationNote}>Map</span></>}
          </button>
        ))}
        {create && <button type="button" role="option" tabIndex={-1} id={`${listId}-${choices.length}`}
          aria-selected={active === choices.length} onClick={() => pick(choices.length)}>Create “{name}” and move here</button>}
      </div>
      {!rows && <span role="status">{boxes.length > 0 ? 'No room for another box on this map.' : 'No other map has that name.'}</span>}
      <DialogActions><button type="button" className={styles.ghost} onClick={onClose}>Cancel</button></DialogActions>
    </Dialog>
  )
}

type CompareSource = 'typed' | 'table'

const COMPARE_SOURCES: readonly SegmentOption<CompareSource>[] = [
  { value: 'typed', label: 'New options' },
  { value: 'table', label: 'Rows of a table' },
]

const nameOf = (text: string) => text.trim() || 'Item'

/**
 * New comparison: a question and its options, typed one per line, made
 * into a box of options (`onCompare`). On a map with a table it can instead compare rows of a table (`onCompareRows`): a table
 * picked, its rows ticked (every row unless some are left out), made into a
 * comparison that reads the table.
 */
export function CompareDialog({ map, onCompare, onCompareRows, onClose }: {
  map: MapDoc
  onCompare: (question: string, names: string[]) => string | undefined
  /** `rows` null: every row, those added later too. */
  onCompareRows: (question: string, tableId: string, rows: string[] | null) => void
  onClose: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [question, setQuestion] = useState('')
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [source, setSource] = useState<CompareSource>('typed')
  const kids = useMemo(() => kidsByParent(map), [map])
  const tables = useMemo(() => mapTables(map, kids), [map, kids])
  const [tableId, setTableId] = useState<string | null>(null)
  const table = tables.find((t) => t.id === tableId) ?? tables[0]
  const rows = useMemo(() => (table ? optionRows(kids, table) : []), [kids, table])
  const [left, setLeft] = useState<ReadonlySet<string>>(() => new Set())
  const picked = rows.filter((r) => !left.has(r.id))
  const fromTable = source === 'table' && table !== undefined
  const names = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
  const valid = question.trim() && (fromTable ? picked.length >= 2 : names.length >= 2)
  return (
    <Dialog open title="New comparison" initialFocusRef={input} onClose={onClose}>
      <form className={styles.form} onSubmit={(e) => {
        e.preventDefault()
        if (!valid) return
        if (fromTable) onCompareRows(question, table.id, picked.length === rows.length ? null : picked.map((r) => r.id))
        else setError(onCompare(question, names) ?? '')
      }}>
        <label className={styles.label}>Question
          <input ref={input} className={styles.input} placeholder="What are you deciding?" maxLength={MAP_TEXT_MAX}
            value={question} onChange={(e) => setQuestion(e.target.value)} />
        </label>
        {tables.length > 0 && <SegmentedControl options={COMPARE_SOURCES} value={source} onChange={setSource}
          semantics="tabs" look="popover" aria-label="Options from" className={styles.source} />}
        {fromTable && <>
          {tables.length > 1 && <fieldset className={styles.checks} data-compare-tables>
            <legend className={styles.label}>Table</legend>
            {tables.map((t) => <label key={t.id} className={styles.check}>
              <input type="radio" name="compare-table" checked={t.id === table.id}
                onChange={() => { setTableId(t.id); setLeft(new Set()) }} />{nameOf(t.text)}
            </label>)}
          </fieldset>}
          <fieldset className={styles.checks} data-compare-rows>
            <legend className={styles.label}>{tables.length > 1 ? 'Rows' : `Rows of ${nameOf(table.text)}`}</legend>
            {rows.map((r) => <label key={r.id} className={styles.check}>
              <input type="checkbox" checked={!left.has(r.id)} onChange={() => setLeft((was) => {
                const next = new Set(was)
                if (!next.delete(r.id)) next.add(r.id)
                return next
              })} />{nameOf(r.text)}
            </label>)}
          </fieldset>
          <p className={styles.hint} role="status">{rows.length < 2 ? 'This table has fewer than two rows.' :
            'The comparison reads the table: a change there shows in it at once.'}</p>
        </>}
        {!fromTable && <>
          <label className={styles.label}>Options
            <textarea className={`${styles.input} ${styles.alternatives}`} placeholder="One option per line"
              value={text} onChange={(e) => { setText(e.target.value); setError('') }} />
          </label>
          <p className={styles.hint} role="status">{error || 'Compare two or more options side by side. Add reasons, risks and questions to each.'}</p>
        </>}
        <DialogActions>
          <button type="button" className={styles.ghost} onClick={onClose}>Cancel</button>
          <button type="submit" className={styles.primary} disabled={!valid}>Compare</button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
