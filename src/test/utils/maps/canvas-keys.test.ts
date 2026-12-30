import { describe, expect, it } from 'vitest'
import { TOOL_KEYS, canvasKey, typeOnCanvas, typedAhead } from '../../../utils/maps/canvas-keys'

type CanvasKeyPress = Parameters<typeof canvasKey>[0]
const NUDGE = 8
const NUDGE_FAR = 32

const press = (key: string, extra: Partial<CanvasKeyPress> = {}): CanvasKeyPress => ({
  key,
  code: extra.code ?? (key.length === 1 && /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : key),
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...extra,
})

describe('canvasKey', () => {
  it('each tool has a letter of its own, the chart’s C and the board’s K', () => {
    expect(TOOL_KEYS).toEqual({ select: 'V', hand: 'H', part: 'B', note: 'N', table: 'G', timeline: 'T', chart: 'C', board: 'K', line: 'L' })
    expect(new Set(Object.values(TOOL_KEYS)).size).toBe(Object.keys(TOOL_KEYS).length)
    expect(canvasKey(press('c'), 0)).toEqual({ kind: 'tool', tool: 'chart' })
    expect(canvasKey(press('k'), 0)).toEqual({ kind: 'tool', tool: 'board' })
  })

  it('arms a tool by its letter with nothing, one or several selected, and not with a modifier', () => {
    for (const [tool, key] of Object.entries(TOOL_KEYS)) {
      expect(canvasKey(press(key.toLowerCase()), 0)).toEqual({ kind: 'tool', tool })
      expect(canvasKey(press(key.toLowerCase()), 1)).toEqual({ kind: 'tool', tool })
      expect(canvasKey(press(key.toLowerCase()), 2)).toEqual({ kind: 'tool', tool })
    }
    expect(canvasKey(press('n', { ctrlKey: true }), 0)).toBeNull()
    expect(canvasKey(press('N', { shiftKey: true }), 0)).toBeNull()
    // Not a tool's letter: nothing, with or without a selection (typing needs words first).
    expect(canvasKey(press('q'), 0)).toBeNull()
    expect(canvasKey(press('q'), 1)).toBeNull()
    expect(canvasKey(press('Q', { shiftKey: true }), 1)).toBeNull()
  })

  it('with one thing selected, Enter or F2 edits it', () => {
    expect(canvasKey(press('Enter'), 1)).toEqual({ kind: 'edit' })
    expect(canvasKey(press('F2'), 1)).toEqual({ kind: 'edit' })
    expect(canvasKey(press('Enter'), 2)).toBeNull()
  })

  it('removes and nudges a selection, farther with Shift', () => {
    expect(canvasKey(press('Delete'), 1)).toEqual({ kind: 'remove' })
    expect(canvasKey(press('Backspace'), 3)).toEqual({ kind: 'remove' })
    expect(canvasKey(press('Delete'), 0)).toBeNull()
    expect(canvasKey(press('ArrowLeft'), 1)).toEqual({ kind: 'nudge', dx: -NUDGE, dy: 0 })
    expect(canvasKey(press('ArrowDown', { shiftKey: true }), 2)).toEqual({ kind: 'nudge', dx: 0, dy: NUDGE_FAR })
    expect(canvasKey(press('ArrowUp'), 0)).toBeNull()
    expect(canvasKey(press('ArrowUp', { altKey: true }), 1)).toBeNull()
  })

  it('reads Space, Esc, Shift+1, Shift+0 and Ctrl+A whatever is selected', () => {
    for (const n of [0, 1, 4]) {
      expect(canvasKey(press(' ', { code: 'Space' }), n)).toEqual({ kind: 'space' })
      expect(canvasKey(press('Escape'), n)).toEqual({ kind: 'escape' })
      expect(canvasKey(press('!', { code: 'Digit1', shiftKey: true }), n)).toEqual({ kind: 'fit' })
      expect(canvasKey(press(')', { code: 'Digit0', shiftKey: true }), n)).toEqual({ kind: 'actual' })
      expect(canvasKey(press('a', { ctrlKey: true }), n)).toEqual({ kind: 'selectAll' })
      expect(canvasKey(press('a', { metaKey: true }), n)).toEqual({ kind: 'selectAll' })
    }
    expect(canvasKey(press('1', { code: 'Digit1' }), 0)).toBeNull()
    expect(canvasKey(press('a', { ctrlKey: true, shiftKey: true }), 0)).toBeNull()
  })
})

describe('typing on the bare canvas (typeOnCanvas)', () => {
  it('a character the canvas has no use for starts an item holding it', () => {
    expect(typeOnCanvas(null, 'i', 'nothing', 0)).toEqual({ ahead: null, capture: 'i' })
  })

  it('a tool letter is kept and captures nothing: two in a row only switch tools', () => {
    const h = typeOnCanvas(null, 'h', 'tool', 1000)
    expect(h).toEqual({ ahead: { text: 'h', at: 1000 }, capture: null })
    const v = typeOnCanvas(h.ahead, 'v', 'tool', 1200)
    expect(v).toEqual({ ahead: { text: 'hv', at: 1200 }, capture: null })
  })

  it('a word that starts with tool letters arrives whole', () => {
    const t = typeOnCanvas(null, 't', 'tool', 0)
    const h = typeOnCanvas(t.ahead, 'h', 'tool', 90)
    expect(typeOnCanvas(h.ahead, 'e', 'nothing', 180)).toEqual({ ahead: null, capture: 'the' })
  })

  it('a word typed slowly keeps its first letter: tool letters wait as long as it takes', () => {
    const b = typeOnCanvas(null, 'b', 'tool', 1000)
    expect(typedAhead(b.ahead, 60_000)).toBe('b')
    expect(typeOnCanvas(b.ahead, 'u', 'nothing', 60_000)).toEqual({ ahead: null, capture: 'bu' })
    expect(typedAhead(null, 0)).toBe('')
  })

  it('V back to Select from another tool is part of a word only when it goes straight on', () => {
    const h = typeOnCanvas(null, 'h', 'tool', 1000)
    const v = typeOnCanvas(h.ahead, 'v', 'select', 1200)
    expect(v).toEqual({ ahead: { text: 'hv', at: 1200, brief: true }, capture: null })
    expect(typeOnCanvas(v.ahead, 'a', 'nothing', 2000)).toEqual({ ahead: null, capture: 'hva' })
    expect(typeOnCanvas(v.ahead, 'a', 'nothing', 2001)).toEqual({ ahead: null, capture: 'a' })
    expect(typeOnCanvas(v.ahead, 'b', 'tool', 5000)).toEqual({ ahead: { text: 'b', at: 5000 }, capture: null })
  })

  it('Space straight after two letters or more is the space of a word', () => {
    const tv = { text: 'tv', at: 1000, brief: true as const }
    expect(typeOnCanvas(tv, ' ', 'space', 1300)).toEqual({ ahead: null, capture: 'tv ' })
    // Two tools tried, then Space held a while later to reach the place: it pans, and is kept in case words follow.
    expect(typeOnCanvas({ text: 'ht', at: 1000 }, ' ', 'space', 4000)).toEqual({ ahead: { text: 'ht ', at: 4000 }, capture: null })
  })

  it('Space after one letter pans, and the letter is still there when words follow', () => {
    const b = typeOnCanvas({ text: 'b', at: 0 }, ' ', 'space', 200)
    expect(b).toEqual({ ahead: { text: 'b ', at: 200 }, capture: null })
    expect(typeOnCanvas(b.ahead, 'o', 'nothing', 400)).toEqual({ ahead: null, capture: 'b o' })
    // With nothing typed before it, Space only pans.
    expect(typeOnCanvas(null, ' ', 'space', 0)).toEqual({ ahead: null, capture: null })
  })

  it('another canvas key (a zoom) keeps its meaning and forgets the letters', () => {
    expect(typeOnCanvas({ text: 't', at: 0 }, '!', 'other', 100)).toEqual({ ahead: null, capture: null })
  })
})
