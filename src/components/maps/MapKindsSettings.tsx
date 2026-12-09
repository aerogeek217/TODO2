import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { useMapsStore } from '../../stores/maps/maps-store'
import {
  DEFAULT_MAP_KIND_ICON,
  MAP_KIND_ICON_LABELS,
  mapKindIconValue,
  mapKindLookAfterPick,
  withMapKindLook,
  type MapKindLook,
  type PersistedMapKind,
} from '../../models/maps/map-kind'
import { iconDescription, recentEmoji } from '../../models/icon'
import { DEFAULT_ENTITY_COLOR, DRAG_ACTIVATION_DISTANCE_PX } from '../../constants'
import { useSortableReorderHandler, useSortableRow } from '../../hooks/use-sortable-row'
import { useRecentEmoji } from '../../hooks/use-recent-emoji'
import { ColorPicker } from '../shared/ColorPicker'
import { ConfirmDialog } from '../shared/Dialog'
import { DragHandle } from '../shared/DragHandle'
import { TrashIcon } from '../shared/icons'
import { IconPicker } from '../shared/IconPicker'
import { plural } from '../../utils/text'
import { MapGlyph, MapKindMark } from './MapKindGlyph'
import { MAP_KIND_ICON_CHOICES } from './map-kind-icon-choices'
import rows from '../shared/EntityRows.module.css'
import styles from './MapKindsSettings.module.css'

/** The Settings section list's icon for Maps: the map glyph, as the sidebar's Maps button and a map's tab draw it. */
export function MapsSettingsIcon() {
  return <MapGlyph size={14} />
}

interface EditState {
  id: number
  name: string
  color: string
  look: MapKindLook
}

/** A kind's icon in words (`Idea icon`, `Flag icon`, `Emoji 🔥, muted`): a map glyph by the types' own name for it. */
function kindIconWords(look: MapKindLook): string {
  const value = mapKindIconValue(look)
  return value.kind === 'line' && look.lineIcon === undefined ? `${MAP_KIND_ICON_LABELS[look.icon]} icon` : iconDescription(value)
}

/** The emoji the kinds already use, then the rest of the app's (`useRecentEmoji`): the picker's Recent. */
function useKindsRecentEmoji(kinds: readonly MapKindLook[]): string[] {
  const app = useRecentEmoji()
  return useMemo(() => recentEmoji([
    ...kinds.flatMap((k) => { const v = mapKindIconValue(k); return v.kind === 'emoji' ? [v] : [] }),
    ...app.map((emoji) => ({ kind: 'emoji' as const, emoji })),
  ]), [kinds, app])
}

/**
 * A kind's icon in its color, opening the app's one icon picker
 * (`shared/IconPicker`), as a status's icon does in the status editor: its
 * Icons tab the map glyphs, then the app's line icons; its Emoji tab as
 * everywhere (Show as Muted | Color, Recent). No No icon: a kind always
 * draws a mark.
 */
function KindIconButton({ look, name, color, recent, onChange }: { look: MapKindLook; name: string; color: string; recent: readonly string[]; onChange: (look: MapKindLook) => void }) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const words = kindIconWords(look)
  return (
    <div className={rows.iconPickerWrap}>
      <button
        ref={triggerRef}
        type="button"
        className={rows.iconPickerBtn}
        style={{ color }}
        aria-label={`Icon: ${words}. Change`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        data-tooltip={words}
      >
        <MapKindMark kind={look} size={15} />
      </button>
      {open && (
        <IconPicker
          anchorRef={triggerRef}
          value={mapKindIconValue(look)}
          choices={MAP_KIND_ICON_CHOICES}
          recent={recent}
          allowNone={false}
          label={name.trim() ? `Icon of “${name.trim()}”` : 'Type icon'}
          onPick={(icon) => {
            const next = mapKindLookAfterPick(look, icon)
            if (next) onChange(next)
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  )
}

/** A kind's look alone (its icon, line icon, emoji). */
function lookOf(k: MapKindLook): MapKindLook {
  return {
    icon: k.icon,
    ...(k.lineIcon !== undefined ? { lineIcon: k.lineIcon } : {}),
    ...(k.emoji !== undefined ? { emoji: k.emoji } : {}),
    ...(k.emojiShow !== undefined ? { emojiShow: k.emojiShow } : {}),
  }
}

function SortableKindRow({ kind, onEdit, onRemove }: {
  kind: PersistedMapKind
  onEdit: (k: PersistedMapKind) => void
  onRemove: (id: number) => void
}) {
  const { attributes, listeners, setNodeRef, style, isDragging } = useSortableRow(kind.id)
  return (
    <div ref={setNodeRef} style={style} className={`${rows.row} ${isDragging ? rows.rowDragging : ''}`} data-map-kind-row={kind.name}>
      <DragHandle className={rows.dragHandle} attributes={attributes} listeners={listeners} ariaHidden={false} label={`Move ${kind.name}`} />
      <div className={rows.colorSwatch} style={{ background: kind.color }} onClick={() => onEdit(kind)} />
      <span className={rows.iconPreview} style={{ color: kind.color }} onClick={() => onEdit(kind)}>
        <MapKindMark kind={kind} size={15} />
      </span>
      <span className={rows.nameEditable} onClick={() => onEdit(kind)}>{kind.name}</span>
      <div className={rows.actions}>
        <button type="button" className={`${rows.iconBtn} ${rows.iconBtnDanger}`} onClick={() => onRemove(kind.id)} aria-label={`Remove ${kind.name}`} data-tooltip={`Remove ${kind.name}`}><TrashIcon /></button>
      </div>
    </div>
  )
}

/**
 * Settings › Maps: the map items' kinds, edited as statuses are
 * (`settings/StatusEditor`, on the same shared rows, `shared/EntityRows`): a row per kind — drag handle,
 * color, icon, name — that a click turns into the edit row (icon and name,
 * then the colors with Save / Cancel; Enter saves, Esc cancels); `+ Add Kind`
 * at the foot; a drag reorders. Remove asks first, naming how many items
 * have the kind, and is one undo step: the kind leaves every item that had
 * it, and its undo gives both back (`maps-store.removeKind`). Adding,
 * changing and reordering are written at once, as a status's are.
 */
export function MapKindsSettings() {
  const kinds = useMapsStore((s) => s.kinds)
  const maps = useMapsStore((s) => s.maps)
  const loaded = useMapsStore((s) => s.loaded)
  const [editing, setEditing] = useState<EditState | null>(null)
  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState('')
  const [newColor, setNewColor] = useState(DEFAULT_ENTITY_COLOR)
  const [newLook, setNewLook] = useState<MapKindLook>({ icon: DEFAULT_MAP_KIND_ICON })
  const [removeId, setRemoveId] = useState<number | null>(null)
  const [nameError, setNameError] = useState('')
  const [dragging, setDragging] = useState(false)
  const recent = useKindsRecentEmoji(kinds)

  useEffect(() => { void useMapsStore.getState().ensureLoaded() }, [])

  const store = useMapsStore.getState

  /** The name refused (blank or another kind's), with why; null when it can be saved. */
  const refusal = (name: string, id: number | null): string | null => {
    const trimmed = name.trim()
    if (!trimmed) return ''
    const lower = trimmed.toLowerCase()
    if (kinds.some((k) => k.id !== id && k.name.trim().toLowerCase() === lower)) return `A type named "${trimmed}" already exists`
    return null
  }

  const clearState = () => {
    setEditing(null)
    setAdding(false)
    setRemoveId(null)
    setNameError('')
  }

  const startEdit = (k: PersistedMapKind) => {
    clearState()
    setEditing({ id: k.id, name: k.name, color: k.color, look: lookOf(k) })
  }

  const saveEdit = async () => {
    if (!editing) return
    const existing = kinds.find((k) => k.id === editing.id)
    const refused = refusal(editing.name, editing.id)
    if (!existing || refused !== null) {
      setNameError(refused ?? '')
      return
    }
    if (await store().updateKind(withMapKindLook({ ...existing, name: editing.name, color: editing.color }, editing.look))) {
      setEditing(null)
      setNameError('')
    }
  }

  const startAdd = () => {
    clearState()
    setAdding(true)
    setNewName('')
    setNewColor(DEFAULT_ENTITY_COLOR)
    setNewLook({ icon: DEFAULT_MAP_KIND_ICON })
  }

  const saveAdd = async () => {
    const refused = refusal(newName, null)
    if (refused !== null) {
      setNameError(refused)
      return
    }
    if ((await store().addKind({ name: newName, color: newColor, ...newLook })) !== null) {
      setAdding(false)
      setNewName('')
      setNameError('')
    }
  }

  const startRemove = (id: number) => {
    clearState()
    setRemoveId(id)
  }

  /** A key from the row itself — not from the icon picker, portaled out of it, whose keys React bubbles here. */
  const ownKey = (e: KeyboardEvent) => e.target instanceof Node && e.currentTarget.contains(e.target)

  const handleEditKeyDown = (e: KeyboardEvent) => {
    if (!ownKey(e)) return
    if (e.key === 'Enter') void saveEdit()
    // The row's own Esc (cancel the edit): handled, so Settings stays.
    if (e.key === 'Escape') { e.preventDefault(); setEditing(null); setNameError('') }
  }

  const handleAddKeyDown = (e: KeyboardEvent) => {
    if (!ownKey(e)) return
    if (e.key === 'Enter') void saveAdd()
    if (e.key === 'Escape') { e.preventDefault(); setAdding(false); setNameError('') }
  }

  const ids = useMemo(() => kinds.map((k) => k.id), [kinds])
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: DRAG_ACTIVATION_DISTANCE_PX } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const reorder = (from: number, to: number) => {
    const order = [...ids]
    const [moved] = order.splice(from, 1)
    if (moved === undefined) return
    order.splice(to, 0, moved)
    void store().reorderKinds(order)
  }
  const handleDragEnd = useSortableReorderHandler(kinds, (k) => k.id, reorder)

  const removing = removeId === null ? undefined : kinds.find((k) => k.id === removeId)
  const usedOn = removing ? maps.reduce((n, m) => n + m.nodes.filter((node) => node.kindId === removing.id).length, 0) : 0

  return (
    <div className={styles.kinds}>
      <h3 className={styles.heading}>Types</h3>

      <div
        className={rows.list}
        role="list"
        aria-label="Types"
        onKeyDown={(e) => {
          // A row held by the keyboard: Esc puts it back (dnd-kit's), and is handled so Settings stays open.
          if (dragging && e.key === 'Escape') e.preventDefault()
        }}
      >
        {loaded && kinds.length === 0 && !adding && (
          <div className={rows.empty}>No types yet</div>
        )}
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
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            {kinds.map((k) => {
              if (editing && editing.id === k.id) {
                const ed = editing
                return (
                  <div key={k.id} role="listitem">
                    <div className={rows.editRow} onKeyDown={handleEditKeyDown}>
                      <div className={rows.editLine}>
                        <KindIconButton look={ed.look} name={ed.name} color={ed.color} recent={recent} onChange={(look) => setEditing({ ...ed, look })} />
                        <input
                          className={rows.editInput}
                          value={ed.name}
                          onChange={(e) => { setEditing({ ...ed, name: e.target.value }); setNameError('') }}
                          placeholder="Type name"
                          aria-label="Type name"
                          autoFocus
                        />
                      </div>
                      <div className={rows.editLine}>
                        <ColorPicker value={ed.color} onChange={(color) => setEditing({ ...ed, color })} />
                        <div className={rows.editActions}>
                          <button type="button" className={rows.saveBtn} onClick={() => void saveEdit()}>Save</button>
                          <button type="button" className={rows.cancelBtn} onClick={() => { setEditing(null); setNameError('') }}>Cancel</button>
                        </div>
                      </div>
                    </div>
                    {nameError && <div className={rows.errorHint}>{nameError}</div>}
                  </div>
                )
              }
              return (
                <div key={k.id} role="listitem">
                  <SortableKindRow kind={k} onEdit={startEdit} onRemove={startRemove} />
                </div>
              )
            })}
          </SortableContext>
        </DndContext>
      </div>

      {adding ? (
        <div>
          <div className={rows.editRow} style={{ marginTop: 8 }} onKeyDown={handleAddKeyDown}>
            <div className={rows.editLine}>
              <KindIconButton look={newLook} name={newName} color={newColor} recent={recent} onChange={setNewLook} />
              <input
                className={rows.editInput}
                value={newName}
                onChange={(e) => { setNewName(e.target.value); setNameError('') }}
                placeholder="Type name"
                aria-label="Type name"
                autoFocus
              />
            </div>
            <div className={rows.editLine}>
              <ColorPicker value={newColor} onChange={setNewColor} />
              <div className={rows.editActions}>
                <button type="button" className={rows.saveBtn} onClick={() => void saveAdd()}>Add</button>
                <button type="button" className={rows.cancelBtn} onClick={() => { setAdding(false); setNameError('') }}>Cancel</button>
              </div>
            </div>
          </div>
          {nameError && <div className={rows.errorHint}>{nameError}</div>}
        </div>
      ) : (
        <button type="button" className={rows.addBtn} onClick={startAdd}>+ Add Type</button>
      )}

      {removing && (
        <ConfirmDialog
          open
          title="Remove type"
          message={
            <>
              Remove <strong>{removing.name}</strong>?
              {usedOn > 0 && ` On ${plural(usedOn, 'item')}.`}
            </>
          }
          confirmLabel="Remove"
          danger
          nested
          initialFocus="cancel"
          onConfirm={() => { void store().removeKind(removing.id); setRemoveId(null) }}
          onCancel={() => setRemoveId(null)}
        />
      )}
    </div>
  )
}
