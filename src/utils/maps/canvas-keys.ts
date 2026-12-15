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
 *   selected. Typing a word on the bare canvas starts an Unsorted item
 *   ({@link typeOnCanvas}).
 */

/** What a press on the canvas does: select, pan, place a part / note / table / timeline / chart / board, or start a line. */
export type CanvasTool = 'select' | 'hand' | 'part' | 'note' | 'table' | 'timeline' | 'chart' | 'board' | 'line'

/** Each tool's key, as its button's tooltip names it. */
export const TOOL_KEYS: Readonly<Record<CanvasTool, string>> = {
  select: 'V',
  hand: 'H',
  part: 'B',
  note: 'N',
  table: 'G',
  timeline: 'T',
  chart: 'C',
  board: 'K',
  line: 'L',
}

const TOOL_BY_LETTER: ReadonlyMap<string, CanvasTool> = new Map(
  (Object.entries(TOOL_KEYS) as Array<[CanvasTool, string]>).map(([tool, key]) => [key.toLowerCase(), tool]),
)

/** The tool letters typed on the bare canvas so far, and when the last one was (an event's `timeStamp`, ms). */
export interface TypedAhead {
  text: string
  at: number
}

/** How long after a tool's letter the next character still belongs to the same word (ms). */
const TYPE_AHEAD_MS = 800

/** The tool letters still waiting for the rest of their word at `now`: none once {@link TYPE_AHEAD_MS} has passed. */
export function typedAhead(ahead: TypedAhead | null, now: number): string {
  return ahead && now - ahead.at <= TYPE_AHEAD_MS ? ahead.text : ''
}

/**
 * A character typed on the bare canvas (nothing selected, no field), after
 * the tool letters `ahead`. `does` is what the canvas's keys make of it: a
 * tool's letter, another of its keys (Space, a zoom), or nothing.
 *
 * - **A tool's letter** arms its tool as ever and is kept: several in a row
 *   only switch tools (`H` then `V` leaves nothing behind).
 * - **Any other character** the canvas has no use for starts an Unsorted
 *   item (`capture`) holding the tool letters typed just before it and
 *   itself, so a word that starts with tool letters ("the") arrives whole.
 * - **Another canvas key** keeps its meaning and forgets the letters.
 */
export function typeOnCanvas(ahead: TypedAhead | null, char: string, does: 'tool' | 'other' | 'nothing', now: number): { ahead: TypedAhead | null; capture: string | null } {
  const before = typedAhead(ahead, now)
  if (does === 'tool') return { ahead: { text: before + char, at: now }, capture: null }
  if (does === 'other') return { ahead: null, capture: null }
  return { ahead: null, capture: before + char }
}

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
  | { kind: 'duplicate' }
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
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'd') return { kind: 'duplicate' }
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
