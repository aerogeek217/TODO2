import { resolveBindings } from '../../utils/shortcut-bindings'
import { comboMatchesEvent } from '../../utils/shortcut-chord'
import { useSettingsStore } from '../../stores/settings-store'
import type { ShortcutId } from '../../models/keyboard-shortcut'

const UNDO_IDS: readonly [ShortcutId, 'undo' | 'redo'][] = [['undo', 'undo'], ['redo', 'redo'], ['redo-alt', 'redo']]

/**
 * Whether a key is the app's Undo or Redo, by its live keys (`Ctrl+Z`,
 * `Ctrl+Y`, `Ctrl+Shift+Z`, or what the user bound them to). The Maps page
 * keeps the app's shortcuts out (`shortcutScope('none')`), so it runs these
 * two itself, on the shared undo store.
 */
export function mapUndoAction(e: KeyboardEvent): 'undo' | 'redo' | null {
  const bindings = resolveBindings(useSettingsStore.getState().shortcutOverrides)
  for (const [id, action] of UNDO_IDS) {
    const chord = bindings[id]
    const only = chord?.[0]
    if (chord && chord.length === 1 && only && comboMatchesEvent(e, only)) return action
  }
  return null
}
