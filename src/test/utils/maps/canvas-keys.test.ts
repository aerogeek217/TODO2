import { describe, expect, it } from 'vitest'
import { TOOL_KEYS, canvasKey } from '../../../utils/maps/canvas-keys'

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
