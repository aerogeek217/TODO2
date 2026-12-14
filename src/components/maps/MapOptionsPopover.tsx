import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { DRAG_ACTIVATION_DISTANCE_PX } from '../../constants'
import { useSortableReorderHandler, useSortableRow } from '../../hooks/use-sortable-row'
import { MAP_OPTION_LIMIT, MAP_OPTION_MAX, type MapGridColumn } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { foundOptions } from '../../utils/maps/map-grid'
import { AnchoredPicker } from '../shared/AnchoredPicker'
import { DragHandle } from '../shared/DragHandle'
import { RemoveButton } from '../shared/RemoveButton'
import { usePopoverFocus } from '../shared/use-popover-focus'
import { PlusIcon } from '../shared/icons'
import styles from './MapOptionsPopover.module.css'

const sameOption = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** What a name typed for an option does: nothing (blank, or unchanged), a refusal (another option's name), or the name to keep. */
function readName(typed: string, others: readonly string[], own?: string): { name: string } | 'none' | 'taken' {
  const name = typed.trim()
  if (name === '' || name === own) return 'none'
  return others.some((o) => sameOption(o, name)) ? 'taken' : { name }
}

/** One option: a handle to drag it by, its name in a field that renames it in place, and its remove. */
function OptionRow({ option, others, onRename, onRemove, onEntered }: {
  option: string
  /** The other options: a name one of them has is refused. */
  others: readonly string[]
  onRename: (name: string) => void
  onRemove: () => void
  /** Enter kept the name (or left it as it was): the focus moves on. */
  onEntered: () => void
}) {
  const { attributes, listeners, setNodeRef, style, isDragging } = useSortableRow(option)
  const [draft, setDraft] = useState(option)
  const [taken, setTaken] = useState(false)
  /** Enter has kept the name: the field's leaving, as the focus moves on, keeps nothing again. */
  const entered = useRef(false)

  /** Keeps what was typed; false when it is another option's name. */
  const keep = (): boolean => {
    const read = readName(draft, others, option)
    if (read === 'taken') return false
    if (read === 'none') setDraft(option)
    else onRename(read.name)
    return true
  }

  return (
    <div ref={setNodeRef} style={style} className={`${styles.row} ${isDragging ? styles.dragging : ''}`} role="listitem" data-map-option={option}>
      <DragHandle className={styles.handle} attributes={attributes} listeners={listeners} ariaHidden={false} label={`Move ${option}`} />
      <input
        className={`${styles.name} ${taken ? styles.invalid : ''}`}
        value={draft}
        maxLength={MAP_OPTION_MAX}
        aria-label={`Option ${option}`}
        aria-invalid={taken || undefined}
        data-tooltip={taken ? 'Already an option' : undefined}
        onChange={(e) => {
          entered.current = false
          setDraft(e.target.value)
          setTaken(false)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') {
            e.preventDefault()
            e.stopPropagation()
            if (keep()) {
              entered.current = true
              onEntered()
            } else setTaken(true)
          } else if (e.key === 'Escape' && draft !== option) {
            // Esc puts the name back first; a second closes the popover.
            e.preventDefault()
            e.stopPropagation()
            setDraft(option)
            setTaken(false)
          }
        }}
        onBlur={() => {
          const kept = entered.current
          entered.current = false
          // Left with another option's name: the name is put back.
          if (!kept && !keep()) setDraft(option)
          setTaken(false)
        }}
      />
      <RemoveButton className={styles.remove} label={`Remove ${option}`} tooltip onClick={onRemove} />
    </div>
  )
}

/**
 * A column's options, in a popover under its header: the list of what its
 * cells can say, in order. A name is renamed in place (Enter or leaving the
 * field keeps it, Esc puts it back), a row is dragged by its handle or moved
 * with the keyboard from it, × removes one, and Add an option types a new
 * one at the end. Each change is one undo step; renaming rewrites the cells
 * that hold the option (`maps-store.renameColumnOption`), removing leaves
 * them.
 *
 * On a column that has text and no options the list starts from the texts
 * found in its cells (`map-grid.foundOptions`). That list is stored with the
 * first change, or as the popover closes; Esc closes without storing it.
 */
export function MapOptionsPopover({ mapId, partId, column, anchor, onClose }: {
  mapId: number
  /** The table's box. */
  partId: string
  column: MapGridColumn
  /** The column's header. */
  anchor: HTMLElement
  /** `byKey`: closed from the keyboard, so the focus goes back to the page. */
  onClose: (byKey: boolean) => void
}) {
  const anchorRef = useRef<HTMLElement | null>(anchor)
  /** The options found in the column's cells, until they are stored (null: none to store). */
  const [found, setFound] = useState<readonly string[] | null>(() => {
    if (column.options !== undefined) return null
    const doc = useMapsStore.getState().maps.find((m) => m.id === mapId)
    const list = doc ? foundOptions(doc, partId, column.id) : []
    return list.length > 0 ? list : null
  })
  /** The same list, read as the popover closes: a write on the way out has not been drawn yet. */
  const foundRef = useRef(found)
  const dropFound = () => {
    foundRef.current = null
    setFound(null)
  }
  const pending = column.options === undefined && found !== null
  const options: readonly string[] = column.options ?? found ?? []
  /** The option being added at the end: its name as typed (null: none). */
  const [adding, setAdding] = useState<string | null>(() => (options.length === 0 ? '' : null))
  const [addTaken, setAddTaken] = useState(false)
  const [dragging, setDragging] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const draftRef = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  // Tab and Shift+Tab go round inside it, as in the app's other popovers that hold the keyboard.
  const onTab = usePopoverFocus({ open: true, panelRef, triggerRef: anchorRef })
  /** The new option's field is left by a key that settled it: its leaving keeps nothing. */
  const settled = useRef(false)
  const full = options.length >= MAP_OPTION_LIMIT

  const store = () => {
    const s = useMapsStore.getState()
    return s.openMapId === mapId ? s : null
  }
  const set = (next: readonly string[]) => {
    store()?.setColumnOptions(partId, column.id, next)
    dropFound()
  }
  const rename = (from: string, to: string) => {
    if (store()?.renameColumnOption(partId, column.id, from, to, pending ? options : undefined)) dropFound()
  }

  // It opens on Add an option, or, with no options yet, on the first one's name.
  useLayoutEffect(() => {
    (draftRef.current ?? addRef.current)?.focus({ preventScroll: true })
  }, [])
  // A new option's field takes the caret as it opens.
  const addingNow = adding !== null
  useLayoutEffect(() => {
    if (addingNow) draftRef.current?.focus({ preventScroll: true })
  }, [addingNow])

  /** Keeps the option being added; false when its name is another's. Blank adds none. */
  const keepAdded = (): boolean => {
    if (adding === null) return true
    const read = readName(adding, options)
    if (read === 'taken') return false
    if (read !== 'none') set([...options, read.name])
    return true
  }

  const close = (byKey: boolean, keepFound: boolean) => {
    if (done.current) return
    done.current = true
    // The list found is stored now, unless a change already stored it (the column as the store has it says).
    const s = store()
    const now = s?.maps.find((m) => m.id === mapId)?.nodes.find((n) => n.id === partId)?.columns?.find((c) => c.id === column.id)
    if (keepFound && foundRef.current && now && now.options === undefined) s?.setColumnOptions(partId, column.id, foundRef.current)
    onClose(byKey)
  }

  // A press anywhere else keeps what is being typed and closes. The canvas holds back a press's default, so
  // the `mousedown` the popover's own outside-click listens for may never come: the press itself is heard.
  const latest = useRef({ close })
  useLayoutEffect(() => { latest.current = { close } })
  useEffect(() => {
    const onPress = (e: PointerEvent) => {
      const own = panelRef.current?.closest('[data-anchored-picker]')
      if (own && e.target instanceof Node && own.contains(e.target)) return
      // The field being typed in is left first, so its name is kept.
      const active = document.activeElement
      if (active instanceof HTMLElement && own?.contains(active)) active.blur()
      queueMicrotask(() => latest.current.close(false, true))
    }
    // Esc with the focus nowhere (the thing that had it is gone) still closes it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.target !== document.body) return
      e.preventDefault()
      e.stopPropagation()
      latest.current.close(true, false)
    }
    document.addEventListener('pointerdown', onPress, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPress, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: DRAG_ACTIVATION_DISTANCE_PX } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const handleDragEnd = useSortableReorderHandler(options, (o) => o, (from, to) => {
    const next = [...options]
    const [moved] = next.splice(from, 1)
    if (moved === undefined) return
    next.splice(to, 0, moved)
    set(next)
  })

  /** After Enter in option `index`'s field: on to the next one's, or to Add an option. */
  const focusAfter = (index: number) => {
    const fields = panelRef.current?.querySelectorAll<HTMLInputElement>('[data-map-option] input') ?? []
    const next = fields[index + 1]
    if (next) {
      next.focus({ preventScroll: true })
      next.select()
    } else addRef.current?.focus({ preventScroll: true })
  }

  /** Ends adding from the keyboard (what was typed already kept, or dropped): the focus goes back to Add an option. */
  const endAdding = () => {
    settled.current = true
    setAdding(null)
    setAddTaken(false)
    addRef.current?.focus({ preventScroll: true })
    settled.current = false
  }

  const onDraftKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      if (!keepAdded()) {
        setAddTaken(true)
        return
      }
      // A name kept: the next one is typed straight after. A blank one ends adding.
      if (adding !== null && adding.trim() !== '' && options.length + 1 < MAP_OPTION_LIMIT) setAdding('')
      else endAdding()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      endAdding()
    }
  }

  return (
    <AnchoredPicker anchorRef={anchorRef} anchorIsInside={false} onClose={() => close(false, true)} dialogLabel={`Options of column ${column.name}`}>
      <div
        ref={panelRef}
        className={styles.popover}
        data-map-options=""
        onKeyDown={(e) => {
          onTab(e)
          // Esc anywhere in it closes it (a row held by the keyboard is put back first: dnd-kit's own Esc).
          if (e.key !== 'Escape' || dragging) return
          e.preventDefault()
          e.stopPropagation()
          close(true, false)
        }}
      >
        <div className={styles.body}>
          <div className={styles.list} role="list" aria-label="Options">
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragStart={() => setDragging(true)}
              onDragCancel={() => setDragging(false)}
              onDragEnd={(e) => {
                setDragging(false)
                handleDragEnd(e)
              }}
            >
              <SortableContext items={[...options]} strategy={verticalListSortingStrategy}>
                {options.map((option, i) => (
                  <OptionRow
                    key={option}
                    option={option}
                    others={options.filter((o) => o !== option)}
                    onRename={(name) => rename(option, name)}
                    onRemove={() => {
                      set(options.filter((o) => o !== option))
                      // Its row goes, and the focus with it: on to Add an option.
                      addRef.current?.focus({ preventScroll: true })
                    }}
                    onEntered={() => focusAfter(i)}
                  />
                ))}
              </SortableContext>
            </DndContext>
            {adding !== null && (
              <div className={styles.row} role="listitem">
                <span className={styles.handle} aria-hidden="true" />
                <input
                  ref={draftRef}
                  className={`${styles.name} ${addTaken ? styles.invalid : ''}`}
                  value={adding}
                  maxLength={MAP_OPTION_MAX}
                  placeholder="Option"
                  aria-label="New option"
                  aria-invalid={addTaken || undefined}
                  data-tooltip={addTaken ? 'Already an option' : undefined}
                  onChange={(e) => {
                    setAdding(e.target.value)
                    setAddTaken(false)
                  }}
                  onKeyDown={onDraftKey}
                  onBlur={() => {
                    if (settled.current) return
                    keepAdded()
                    setAdding(null)
                    setAddTaken(false)
                  }}
                />
              </div>
            )}
          </div>
          <button
            ref={addRef}
            type="button"
            className={styles.add}
            disabled={full}
            data-tooltip={full ? `A column has at most ${MAP_OPTION_LIMIT} options` : undefined}
            onClick={() => setAdding('')}
          >
            <PlusIcon size={12} />
            <span>Add an option</span>
          </button>
        </div>
      </div>
    </AnchoredPicker>
  )
}
