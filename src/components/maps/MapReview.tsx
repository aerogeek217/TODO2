import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { isMapsKeyTarget } from '../../hooks/maps/map-key-target'
import { useTaskIndex } from '../../hooks/maps/use-map-tasks'
import { isMapObjectRole, type PersistedMapDoc } from '../../models/maps/map-doc'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useStatusStore } from '../../stores/status-store'
import { OBJECT_KIND_LABEL, isOpenMatter, reviewIndex, reviewResults, setResolved, type ReviewGroup, type ReviewMode } from '../../utils/maps/review'
import { CheckIcon, CloseIcon, SearchIcon } from '../shared/icons'
import { MapMatches } from './map-matches'
import { MapPickMenu } from './MapPickMenu'
import styles from './MapReview.module.css'

const groups: ReviewGroup[] = ['Questions', 'Decisions', 'Risks']
const modes = { all: 'All', open: 'Unresolved', resolved: 'Resolved' } as const
/** The panel's name, by what it lists. */
const titles = { all: 'Find in map', open: 'Unresolved', resolved: 'Resolved' } as const
const dialogs = useMapDialogsStore.getState

export function MapReviewTools() {
  const mapId = useMapsStore((s) => s.openMapId)
  const mode = useMapDialogsStore((s) => s.review?.mapId === mapId ? s.review?.mode : undefined)
  const count = useMapsStore((s) => s.maps.find((m) => m.id === mapId)?.nodes.reduce((n, item) =>
    n + (!item.resolved && isOpenMatter(item, s.kinds) ? 1 : 0), 0) ?? 0)
  if (mapId == null) return null
  const toggle = (next: ReviewMode) => dialogs().setReview(mode === next ? null : { mapId, mode: next })
  return (
    <div className={styles.tools}>
      <button type="button" aria-label="Find in map" data-tooltip="Find in map · Ctrl+F"
        aria-pressed={mode === 'all'} onClick={() => toggle('all')}><SearchIcon size={15} /></button>
      <button type="button" aria-label="Unresolved" aria-description={`${count} unresolved`} aria-pressed={mode === 'open'} onClick={() => toggle('open')}>
        Unresolved{count > 0 && <span className={styles.badge}>{count}</span>}
      </button>
    </div>
  )
}

type PageRef = RefObject<HTMLElement | null>

/** Keep the drawing mounted and usable while reviewing, even as the panel opens and closes. */
export function MapReviewWorkspace({ map, rootRef, children }: {
  map?: PersistedMapDoc
  rootRef: PageRef
  children: ReactNode
}) {
  const mapId = map?.id
  const review = useMapDialogsStore((s) => s.review)
  const mode = review?.mapId === mapId ? review?.mode : undefined
  const kinds = useMapsStore((s) => s.kinds)
  const { tasks } = useTaskIndex()
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const [color, setColor] = useState('')
  const [status, setStatus] = useState('')
  const statuses = useStatusStore((s) => s.statuses)
  const [group, setGroup] = useState<ReviewGroup | ''>('')
  const input = useRef<HTMLInputElement>(null)
  const panel = useRef<HTMLElement>(null)
  const clear = () => { setQuery(''); setType(''); setColor(''); setStatus(''); setGroup('') }
  const close = () => {
    dialogs().setReview(null)
    rootRef.current?.focus({ preventScroll: true })
  }
  const index = useMemo(() => map && mode ? reviewIndex(map, kinds, (id) => tasks.get(id)) : [],
    [map, kinds, tasks, mode])
  const results = useMemo(() => mode ? reviewResults(index, { mode, type, color, status, query, group }, statuses) : [],
    [index, mode, type, color, status, statuses, query, group])
  const filtered = Boolean(query.trim() || type || color || status || group)
  const hits = useMemo(() => mode && (filtered || mode !== 'all') ? new Set(results.map((r) => r.node.id)) : null,
    [results, filtered, mode])
  const colors = useMemo(() => [...new Set(index.map((e) => e.color).filter(Boolean))], [index])
  const typeChoices = useMemo(() => [
    { value: '', name: 'All types' },
    ...kinds.map((k) => ({ value: String(k.id), name: k.name })),
    { value: 'none', name: 'No type' },
  ], [kinds])
  const statusChoices = useMemo(() => [
    { value: '', name: 'All statuses' },
    ...statuses.map((s) => ({ value: String(s.id), name: s.name })),
    { value: 'none', name: 'No status' },
  ], [statuses])

  useLayoutEffect(() => {
    if (review) {
      input.current?.focus()
      input.current?.select()
    }
  }, [review])
  useEffect(() => {
    if (mapId === undefined) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.shiftKey || e.altKey || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'f') return
      const root = rootRef.current
      const el = e.target
      const inMap = el instanceof Element && (panel.current?.contains(el) ||
        (root?.contains(el) && el.closest('[data-outline-field],[data-canvas-field],[data-grid-cell],[data-compare-value]')))
      if (!isMapsKeyTarget(inMap ? root : el, root)) return
      e.preventDefault()
      dialogs().setReview({ mapId, mode: 'all' })
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (dialogs().review?.mapId === mapId) dialogs().setReview(null)
    }
  }, [mapId, rootRef])
  // A new map or a freshly opened panel starts with all its results.
  const [previous, setPrevious] = useState({ mapId, mode })
  if (previous.mapId !== mapId || previous.mode !== mode) {
    setPrevious({ mapId, mode })
    if (previous.mapId !== mapId || !mode) clear()
    else if (mode !== 'open') setGroup('')
  }

  const go = (id: string) => {
    if (!map) return
    const target = map.nodes.find((n) => n.id === id)
    if (target && isMapObjectRole(target.role) && map.view !== 'canvas') {
      useMapsStore.getState().setView('canvas')
    }
    dialogs().revealNode(map.id, id, true)
  }
  return (
    <div className={styles.workspace}>
      {map && mode && (
        <aside ref={panel} className={styles.panel} aria-label={titles[mode]} data-map-review=""
          onKeyDown={(e) => {
            // A menu opened from the panel is drawn outside it: its keys are its own.
            if (!(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return
            if (e.key === 'Escape') { e.preventDefault(); close() }
            if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.nativeEvent.isComposing) {
              const items = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>('[data-map-result]') ?? [])
              const pos = items.findIndex((b) => b === e.target)
              e.preventDefault()
              if (e.key === 'ArrowUp' && pos <= 0) input.current?.focus()
              else items[pos + (e.key === 'ArrowUp' ? -1 : 1)]?.focus()
            }
          }}>
          <div className={styles.header}>
            <strong>{titles[mode]}</strong>
            <button type="button" aria-label="Close" data-tooltip="Close" onClick={close}><CloseIcon size={13} /></button>
          </div>
          <div className={styles.tabs}>
            {(['all', 'open', 'resolved'] as const).map((m) => (
              <button type="button" key={m} aria-pressed={mode === m}
                onClick={() => dialogs().setReview({ mapId: map.id, mode: m })}>{modes[m]}</button>
            ))}
          </div>
          <label className={styles.search}>
            <SearchIcon />
            <input ref={input} value={query} aria-label="Search map" placeholder="Search items and details"
              onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && results[0]) go(results[0].node.id)
              }} />
          </label>
          <div className={styles.filters}>
            <MapPickMenu
              className={styles.pick}
              label="Filter by type"
              text={typeChoices.find((c) => c.value === type)?.name ?? 'All types'}
              entries={typeChoices.map((c) => ({ kind: 'item' as const, label: c.name, checked: c.value === type, onSelect: () => setType(c.value) }))}
            />
            <MapPickMenu
              className={styles.pick}
              label="Filter by status"
              text={statusChoices.find((c) => c.value === status)?.name ?? 'All statuses'}
              entries={statusChoices.map((c) => ({ kind: 'item' as const, label: c.name, checked: c.value === status, onSelect: () => setStatus(c.value) }))}
            />
            {mode === 'open' && (
              <MapPickMenu
                className={styles.pick}
                label="Filter by group"
                text={group || 'All groups'}
                entries={(['', ...groups] as const).map((g) => ({ kind: 'item' as const, label: g || 'All groups', checked: g === group, onSelect: () => setGroup(g) }))}
              />
            )}
            {filtered && <button type="button" onClick={clear}>Clear</button>}
          </div>
          {colors.length > 0 && <div className={styles.colors} role="group" aria-label="Filter by color">
            {colors.map((c) => (
              <button type="button" key={c} aria-label={`Filter by color ${c}`} data-tooltip={c}
                aria-pressed={color === c} onClick={() => setColor(color === c ? '' : c)}>
                <span style={{ backgroundColor: c }} />
              </button>
            ))}
          </div>}
          <div className={styles.count} role="status">{results.length} {results.length === 1 ? 'item' : 'items'}</div>
          <div className={styles.results} key={JSON.stringify([mode, type, color, status, query, group])}>
            {results.length === 0 && <p>{filtered ? 'No matches. Try clearing a filter.' : mode === 'open'
              ? 'No open questions, decisions or risks.' : mode === 'resolved' ? 'Resolved items appear here.' : 'This map is empty.'}</p>}
            {results.map(({ node, kind, objectKind, title, parent, color: tint, groups: categories, unsorted, source, snippet }) => (
              <div className={styles.result} key={node.id}>
                <button type="button" data-map-result={node.id} className={styles.thought} onClick={() => go(node.id)}>
                  <small><i style={{ background: tint || undefined }} />{[objectKind ? OBJECT_KIND_LABEL[objectKind] : node.form === 'comparison' ? 'Decision' : kind?.name, parent,
                    unsorted && 'Unsorted'].filter(Boolean).join(' · ') || 'On canvas'}</small>
                  <span>{title || 'Untitled'}</span>
                  {snippet && <small>{source && <b>{source} · </b>}{snippet}</small>}
                </button>
                {(categories.length > 0 || node.resolved) && (
                  <button type="button" className={styles.resolve}
                    aria-label={`${node.resolved ? 'Reopen' : 'Resolve'} ${title || 'Untitled'}`}
                    data-tooltip={node.resolved ? 'Reopen' : 'Mark resolved'}
                    onClick={() => useMapsStore.getState().edit(node.resolved ? 'Reopened item' : 'Resolved item',
                      (doc) => setResolved(doc, node.id, !node.resolved))}>
                    {node.resolved ? 'Reopen' : <CheckIcon size={15} />}
                  </button>
                )}
              </div>
            ))}
          </div>
        </aside>
      )}
      <MapMatches.Provider value={hits}>{children}</MapMatches.Provider>
    </div>
  )
}
