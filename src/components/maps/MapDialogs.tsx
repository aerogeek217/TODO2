import { useRef, useState } from 'react'
import { MAP_NAME_MAX } from '../../models/maps/map-doc'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { ConfirmDialog, Dialog, DialogActions } from '../shared/Dialog'
import styles from './MapDialogs.module.css'

/**
 * The map dialogs, as the layout ones: New map, Rename map and Duplicate
 * map ask for a name (prefilled and selected; empty can't be confirmed),
 * and Remove map confirms. A removed map comes back with Undo.
 */
export function MapDialogs() {
  const dialog = useMapDialogsStore((s) => s.dialog)
  const close = useMapDialogsStore((s) => s.closeDialog)
  const maps = useMapsStore((s) => s.maps)
  if (!dialog) return null
  const store = useMapsStore.getState
  if (dialog.kind === 'new') {
    return (
      <MapNameDialog
        title="New map"
        confirmLabel="Create map"
        initialName=""
        placeholder="Map name"
        onConfirm={(name) => {
          close()
          // The new map opens with the caret in its first line, ready to type.
          void store().createMap(name).then((id) => { if (id !== null) useMapDialogsStore.getState().focusFirstLine(id) })
        }}
        onCancel={close}
      />
    )
  }
  const map = maps.find((m) => m.id === dialog.mapId)
  if (!map) return null
  if (dialog.kind === 'rename') {
    return (
      <MapNameDialog
        title="Rename map"
        confirmLabel="Rename"
        initialName={map.name}
        onConfirm={(name) => { close(); store().renameMap(map.id, name) }}
        onCancel={close}
      />
    )
  }
  if (dialog.kind === 'duplicate') {
    return (
      <MapNameDialog
        title="Duplicate map"
        confirmLabel="Duplicate"
        initialName={`${map.name} copy`}
        onConfirm={(name) => { close(); void store().duplicateMap(map.id, name) }}
        onCancel={close}
      />
    )
  }
  const items = map.nodes.length
  return (
    <ConfirmDialog
      open
      title={`Remove map “${map.name}”?`}
      message={`The map${items > 0 ? ` and its ${items === 1 ? 'item' : `${items} items`}` : ''} ${items > 0 ? 'are' : 'is'} removed. Your tasks are not affected.`}
      confirmLabel="Remove map"
      danger
      initialFocus="cancel"
      onConfirm={() => { close(); void store().removeMap(map.id) }}
      onCancel={close}
    />
  )
}

function MapNameDialog({ title, confirmLabel, initialName, placeholder, onConfirm, onCancel }: {
  title: string
  confirmLabel: string
  initialName: string
  placeholder?: string
  onConfirm: (name: string) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(initialName)
  const inputRef = useRef<HTMLInputElement>(null)
  const trimmed = name.trim()
  return (
    <Dialog open onClose={onCancel} title={title} initialFocusRef={inputRef}>
      <form className={styles.form} onSubmit={(e) => { e.preventDefault(); if (trimmed) onConfirm(trimmed) }}>
        <label className={styles.label}>
          Name
          <input
            ref={inputRef}
            className={styles.input}
            value={name}
            placeholder={placeholder}
            maxLength={MAP_NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
          />
        </label>
        <DialogActions>
          <button type="button" className={styles.ghost} onClick={onCancel}>Cancel</button>
          <button type="submit" className={styles.primary} disabled={!trimmed}>{confirmLabel}</button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
