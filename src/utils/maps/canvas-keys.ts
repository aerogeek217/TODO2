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
 *   selected. A word typed on the canvas is kept ({@link typeOnCanvas}): in
 *   the box or note selected, else as an Unsorted item.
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

/**
 * The tool letters typed on the canvas so far, and when the last one was (an
 * event's `timeStamp`, ms). `brief`: the last one went back to Select from
 * another tool, which is most often all it was for.
 */
export interface TypedAhead {
  text: string
  at: number
  brief?: true
}

/** How long letters typed in a row belong to one word whatever they did (ms). */
const TYPE_AHEAD_MS = 800

/**
 * The tool letters still waiting for the rest of their word at `now`. They
 * wait as long as it takes (a press, Esc or any other key forgets them), so
 * a word typed slowly keeps its first letter; `brief` ones only
 * {@link TYPE_AHEAD_MS}.
 */
export function typedAhead(ahead: TypedAhead | null, now: number): string {
  return ahead && (!ahead.brief || now - ahead.at <= TYPE_AHEAD_MS) ? ahead.text : ''
}

/**
 * A character typed on the canvas (no field holding the caret), after the
 * tool letters `ahead`. `does` is what the canvas's keys make of it: a
 * tool's letter, one that goes back to Select from another tool, Space,
 * another of its keys (a zoom), or nothing.
 *
 * - **A tool's letter** arms its tool as ever and is kept: several in a row
 *   only switch tools (`H` then `V` leaves nothing behind).
 * - **Any other character** the canvas has no use for starts the words
 *   (`capture`): the tool letters typed before it, then itself, so a word
 *   that starts with tool letters ("the", or "b", a pause, "uy") arrives
 *   whole.
 * - **Space** straight after two letters or more is the space after a word
 *   ("tv ads"). After one letter it pans, as it does with none (B, then
 *   Space held to reach the place), and is kept in case words follow.
 * - **Another canvas key** keeps its meaning and forgets the letters.
 */
export function typeOnCanvas(ahead: TypedAhead | null, char: string, does: 'tool' | 'select' | 'space' | 'other' | 'nothing', now: number): { ahead: TypedAhead | null; capture: string | null } {
  const before = typedAhead(ahead, now)
  switch (does) {
    case 'tool':
      return { ahead: { text: before + char, at: now }, capture: null }
    case 'select':
      return { ahead: { text: before + char, at: now, brief: true }, capture: null }
    case 'space':
      if (before.length >= 2 && ahead && now - ahead.at <= TYPE_AHEAD_MS) return { ahead: null, capture: before + char }
      return { ahead: before === '' || !ahead ? null : { ...ahead, text: before + char, at: now }, capture: null }
    case 'other':
      return { ahead: null, capture: null }
    case 'nothing':
      return { ahead: null, capture: before + char }
  }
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
