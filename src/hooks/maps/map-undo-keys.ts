import { resolveBindings } from '../../utils/shortcut-bindings'
import { comboMatchesEvent } from '../../utils/shortcut-chord'
import { useSettingsStore } from '../../stores/settings-store'
import { useUndoStore } from '../../stores/undo-store'
import { registerModuleReset } from '../../utils/module-reset'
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

/** The last undo or redo pressed, until it is done. */
let running: Promise<void> | null = null
registerModuleReset(() => { running = null })

/**
 * Undoes or redoes, after the one pressed before it. A step shows on a map
 * before it is written, and the undo store takes no other while one runs:
 * a second press made as soon as the first shows waits instead of being lost.
 */
export function runMapUndo(action: 'undo' | 'redo'): Promise<void> {
  const step = () => useUndoStore.getState()[action]()
  const run = running ? running.then(step) : step()
  running = run
  return run.finally(() => { if (running === run) running = null })
}
