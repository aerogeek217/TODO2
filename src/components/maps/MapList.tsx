import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import type { PersistedMapDoc } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { hueColor } from '../../utils/layout-hue'
import { findMaps } from '../../utils/maps/map-tabs'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { AppIcon } from '../shared/AppIcon'
import { CheckIcon } from '../shared/icons'
import { MapGlyph } from './MapKindGlyph'
import styles from './MapList.module.css'

/**
 * All maps, in a popover under its button in the top row: a search over
 * their names, the maps on the tabs, then those archived. ↑ and ↓ move
 * along them, ⏎ or a click opens one; each row has Archive (its tab goes)
 * or Restore (it comes back), which leaves the list open.
 */
export function MapList({ anchor, onClose }: { anchor: HTMLElement; onClose: () => void }) {
  const anchorRef = useRef<HTMLElement | null>(anchor)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const maps = useMapsStore((s) => s.maps)
  const openMapId = useMapsStore((s) => s.openMapId)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<number | null>(null)
  const { tabs, archived } = findMaps(maps, query)
  const rows = [...tabs, ...archived]
  const at = Math.max(0, rows.findIndex((m) => m.id === (picked ?? (query === '' ? openMapId : null))))
  const current = rows[at]
  const rowId = (id: number) => `${listId}-${id}`

  useLayoutEffect(() => { inputRef.current?.focus({ preventScroll: true }) }, [])
  const currentId = current?.id
  useLayoutEffect(() => {
    if (currentId !== undefined) listRef.current?.querySelector(`[data-map-list-row="${currentId}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [currentId])

  const openMap = (id: number) => {
    useMapsStore.getState().openMap(id)
    onClose()
  }

  const row = (m: PersistedMapDoc) => (
    <div
      key={m.id}
      className={`${styles.row} ${m === current ? styles.current : ''}`}
      style={{ '--map-hue': hueColor(m.hue) } as CSSProperties}
      data-map-list-row={m.id}
      onPointerMove={() => setPicked(m.id)}
    >
      <button type="button" id={rowId(m.id)} className={styles.name} aria-current={m.id === openMapId ? 'true' : undefined} tabIndex={-1} onClick={() => openMap(m.id)}>
        {m.icon?.kind !== 'none' && <span className={styles.icon}>{m.icon ? <AppIcon icon={m.icon} size={12} /> : <MapGlyph />}</span>}
        <span className={styles.words}>{m.name}</span>
        {m.id === openMapId && <CheckIcon />}
      </button>
      <button
        type="button"
        className={styles.move}
        aria-label={`${m.archived ? 'Restore' : 'Archive'} ${m.name}`}
        onClick={() => {
          useMapsStore.getState().setMapArchived(m.id, m.archived !== true)
          inputRef.current?.focus({ preventScroll: true })
        }}
      >
        {m.archived ? 'Restore' : 'Archive'}
      </button>
    </div>
  )

  return (
    <AnchoredPicker anchorRef={anchorRef} onClose={onClose} closeOnEscape dialogLabel="All maps">
      <div className={styles.popover} data-map-list="">
        <input
          ref={inputRef}
          className={styles.search}
          type="text"
          placeholder="Find a map"
          aria-label="Find a map"
          aria-controls={listId}
          aria-activedescendant={current ? rowId(current.id) : undefined}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setPicked(null) }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const to = rows[(at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % Math.max(rows.length, 1)]
              if (to) setPicked(to.id)
            } else if (e.key === 'Enter' && current) {
              e.preventDefault()
              openMap(current.id)
            }
          }}
        />
        <div ref={listRef} id={listId} className={styles.list}>
          {tabs.length > 0 && <div role="group" aria-label="Maps">{tabs.map(row)}</div>}
          {archived.length > 0 && (
            <div role="group" aria-labelledby={`${listId}-archived`}>
              <div className={styles.heading} id={`${listId}-archived`}>Archived</div>
              {archived.map(row)}
            </div>
          )}
          {rows.length === 0 && <div className={styles.none}>No map has that name</div>}
        </div>
      </div>
    </AnchoredPicker>
  )
}
