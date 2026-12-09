import { useRef, useState } from 'react'
import { MAP_NAME_MAX } from '../../models/maps/map-doc'
import { isHueName } from '../../models/workspace-layout'
import { iconDescription, iconSummary, sameIcon, type IconValue } from '../../models/icon'
import { HUE_PRESET_HEX, presetHueOf } from '../../utils/layout-hue'
import type { MapLook } from '../../utils/maps/map-edits'
import { useRecentEmoji } from '../../hooks/use-recent-emoji'
import { useMapsStore } from '../../stores/maps/maps-store'
import { useMapDialogsStore } from '../../stores/maps/map-dialogs-store'
import { ConfirmDialog, Dialog, DialogActions } from '../shared/Dialog'
import { ColorPicker } from '../shared/ColorPicker'
import { AppIcon } from '../shared/AppIcon'
import { ChevronDownIcon } from '../shared/icons'
import { IconPicker } from '../shared/IconPicker'
import pickerStyles from '../shared/IconPickerButton.module.css'
import { MapGlyph } from './MapKindGlyph'
import styles from './MapDialogs.module.css'

/**
 * The map dialogs, as the layout ones: New map, Name, icon and color… and
 * Duplicate map ask for a name (prefilled and selected; empty can't be
 * confirmed), an icon and a color, as the layout's Name, icon and hue…
 * does; Remove map confirms. A removed map comes back with Undo.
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
        initialLook={{}}
        onConfirm={(name, look) => {
          close()
          // The new map opens with the caret in its first line, ready to type.
          void store().createMap(name, look).then((id) => { if (id !== null) useMapDialogsStore.getState().focusFirstLine(id) })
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
        title="Name, icon and color"
        confirmLabel="Apply"
        initialName={map.name}
        initialLook={{ icon: map.icon, hue: map.hue }}
        onConfirm={(name, look) => { close(); store().renameMap(map.id, name, look) }}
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
        initialLook={{ icon: map.icon, hue: map.hue }}
        onConfirm={(name, look) => { close(); void store().duplicateMap(map.id, name, look) }}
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

/**
 * The name field (prefilled and selected), the Icon row and the Color
 * swatches, in the layout dialog's order and words; nothing is written
 * before the confirm.
 */
function MapNameDialog({ title, confirmLabel, initialName, placeholder, initialLook, onConfirm, onCancel }: {
  title: string
  confirmLabel: string
  initialName: string
  placeholder?: string
  /** The map's icon and color as stored (absent: the map glyph, the accent). */
  initialLook: MapLook
  onConfirm: (name: string, look: MapLook) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(initialName)
  const [icon, setIcon] = useState<IconValue | undefined>(initialLook.icon)
  const [hue, setHue] = useState<string | null>(initialLook.hue ?? null)
  const inputRef = useRef<HTMLInputElement>(null)
  const trimmed = name.trim()
  const submit = () => {
    if (!trimmed) return
    onConfirm(trimmed, { icon: sameIcon(icon, initialLook.icon) ? initialLook.icon : icon, ...(hue ? { hue } : {}) })
  }
  return (
    <Dialog open onClose={onCancel} title={title} initialFocusRef={inputRef}>
      <form className={styles.form} onSubmit={(e) => { e.preventDefault(); submit() }}>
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
        <div className={styles.iconField}>
          <span className={styles.iconCaption}>Icon</span>
          <MapIconButton icon={icon} label={`Icon of “${trimmed || initialName || 'the map'}”`} onPick={setIcon} />
        </div>
        <MapColorSwatches value={hue} onChange={setHue} />
        <DialogActions>
          <button type="button" className={styles.ghost} onClick={onCancel}>Cancel</button>
          <button type="submit" className={styles.primary} disabled={!trimmed}>{confirmLabel}</button>
        </DialogActions>
      </form>
    </Dialog>
  )
}

/**
 * The Icon row's trigger: the app's icon picker (`IconPicker`) under a
 * button drawn with `IconPickerButton`'s styles, showing the map glyph while
 * no icon is picked — a glyph of Maps' own, which the shared button, drawing
 * only the app's icons, can't show.
 */
function MapIconButton({ icon, label, onPick }: { icon: IconValue | undefined; label: string; onPick: (icon: IconValue) => void }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement | null>(null)
  const recent = useRecentEmoji()
  return (
    <div className={pickerStyles.iconRow}>
      <button
        ref={button}
        type="button"
        className={pickerStyles.iconButton}
        aria-label={`Icon: ${icon ? iconDescription(icon) : 'Map icon (the default)'}. Change`}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-icon-picker-button=""
        onClick={() => setOpen((o) => !o)}
      >
        {!icon
          ? <MapGlyph size={15} />
          : icon.kind === 'none'
            ? <span className={pickerStyles.noIcon}>None</span>
            : <AppIcon icon={icon} size={15} />}
        <ChevronDownIcon size={10} />
      </button>
      <span className={pickerStyles.summary}>{icon ? iconSummary(icon) : 'The map icon'}</span>
      {open && (
        <IconPicker
          anchorRef={button}
          value={icon}
          recent={recent}
          label={label}
          onPick={(picked) => { if (picked.kind !== 'status') onPick(picked) }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  )
}

/** The color the picker shows while the map has none (None: the accent). */
const NO_COLOR = '#8a7cf0'

/**
 * The map's color, as a layout's hue: None (the accent) before the app's
 * color picker (`ColorPicker`). A preset is stored by name (it has a light
 * twin); any other color as its hex, used as it is in both themes.
 */
function MapColorSwatches({ value, onChange }: { value: string | null; onChange: (hue: string | null) => void }) {
  const shown = value == null ? NO_COLOR : isHueName(value) ? HUE_PRESET_HEX[value] : value
  const none = (
    <input
      type="radio"
      name="map-color-none"
      className={`${styles.swatch} ${styles.swatchNone}`}
      checked={value == null}
      onChange={() => onChange(null)}
      aria-label="None (the accent)"
      data-tooltip="None (the accent)"
      data-hue="none"
    />
  )
  return (
    <fieldset className={styles.hues}>
      <legend className={styles.huesLegend}>Color</legend>
      <div data-hue-custom data-on={(value != null && !isHueName(value)) || undefined}>
        <ColorPicker value={shown} onChange={(hex) => onChange(presetHueOf(hex) ?? hex)} before={none} />
      </div>
    </fieldset>
  )
}
