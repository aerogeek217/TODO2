/**
 * The Canvas's own keys, read off a key press with no text field holding the
 * caret: pure, so what each key does is decided in one place.
 *
 * - **Space** held pans; **Esc** lets go of an armed tool (or the selection).
 * - **Shift+1** fits the map in view, **Shift+0** zooms to 100%.
 * - **Ctrl+A** selects every top-level thing.
 * - With a selection: **Delete / Backspace** removes it, the **arrows**
 *   nudge it by 8 canvas units (32 with Shift).
 * - With one thing selected: **Enter / F2** puts the caret in its words.
 * - A tool's letter arms it ({@link TOOL_KEYS}), whether or not anything is
 *   selected; no other character does anything (typing needs words first).
 */

/** What a press on the canvas does: select, pan, place a part / note / timeline, or start a line. */
export type CanvasTool = 'select' | 'hand' | 'part' | 'note' | 'timeline' | 'line'

/** Each tool's key, as its button's tooltip names it. */
export const TOOL_KEYS: Readonly<Record<CanvasTool, string>> = {
  select: 'V',
  hand: 'H',
  part: 'P',
  note: 'N',
  timeline: 'T',
  line: 'L',
}

const TOOL_BY_LETTER: ReadonlyMap<string, CanvasTool> = new Map(
  (Object.entries(TOOL_KEYS) as Array<[CanvasTool, string]>).map(([tool, key]) => [key.toLowerCase(), tool]),
)

/** How far an arrow nudges the selection (canvas units): 8, with Shift 32. */
const NUDGE = 8
const NUDGE_FAR = 32

/** The parts of a key press the canvas reads. */
interface CanvasKeyPress {
  key: string
  code: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}

type CanvasKey =
  | { kind: 'space' }
  | { kind: 'escape' }
  | { kind: 'fit' }
  | { kind: 'actual' }
  | { kind: 'selectAll' }
  | { kind: 'remove' }
  | { kind: 'nudge'; dx: number; dy: number }
  | { kind: 'edit' }
  | { kind: 'tool'; tool: CanvasTool }

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/**
 * What key press `e` does on the canvas with `selected` top-level things
 * selected, or null when it is not the canvas's (left to the page: Undo,
 * the palette).
 */
export function canvasKey(e: CanvasKeyPress, selected: number): CanvasKey | null {
  const anyMod = e.ctrlKey || e.metaKey || e.altKey
  const none = !anyMod && !e.shiftKey
  if ((e.code === 'Space' || e.key === ' ') && none) return { kind: 'space' }
  if (e.key === 'Escape' && none) return { kind: 'escape' }
  if (e.shiftKey && !anyMod && e.code === 'Digit1') return { kind: 'fit' }
  if (e.shiftKey && !anyMod && e.code === 'Digit0') return { kind: 'actual' }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a') return { kind: 'selectAll' }
  if (selected > 0) {
    if ((e.key === 'Delete' || e.key === 'Backspace') && none) return { kind: 'remove' }
    const arrow = ARROWS[e.key]
    if (arrow && !anyMod) {
      const step = e.shiftKey ? NUDGE_FAR : NUDGE
      return { kind: 'nudge', dx: arrow[0] * step, dy: arrow[1] * step }
    }
  }
  if (selected === 1 && (e.key === 'Enter' || e.key === 'F2') && none) return { kind: 'edit' }
  if (e.key.length === 1 && none) {
    const tool = TOOL_BY_LETTER.get(e.key.toLowerCase())
    if (tool) return { kind: 'tool', tool }
  }
  return null
}
