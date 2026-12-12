import { describe, it, expect, afterEach } from 'vitest'
import { EditorState } from '@codemirror/state'
import { EditorView, runScopeHandlers } from '@codemirror/view'
import { cursorCharRight, cursorLineBoundaryBackward, deleteCharBackward, deleteCharForward, history, undo } from '@codemirror/commands'
import { commonmarkLanguage } from '@codemirror/lang-markdown'
import { notesListMarkers, withCaretOutOfMarkers } from '../../../components/task/notes/notes-list-markers'

let view: EditorView | null = null

afterEach(() => {
  view?.destroy()
  view?.dom.parentElement?.remove()
  view = null
})

function setup(doc: string): EditorView {
  const parent = document.createElement('div')
  document.body.appendChild(parent)
  const state = EditorState.create({ doc, extensions: [history(), commonmarkLanguage, notesListMarkers] })
  view = new EditorView({ state: withCaretOutOfMarkers(state), parent })
  return view
}

/** Puts the caret at `pos` as a click or a key would, then reads where it rests. */
function caret(v: EditorView, pos: number): number {
  v.dispatch({ selection: { anchor: pos }, userEvent: 'select' })
  return v.state.selection.main.head
}

/** Presses `key` in the editor (its key bindings run). */
function press(v: EditorView, key: string, init: KeyboardEventInit = {}): void {
  runScopeHandlers(v, new KeyboardEvent('keydown', { key, ...init }), 'editor')
}

/** Types `text` at the caret, as the keyboard does. */
function type(v: EditorView, text: string): void {
  const { from, to } = v.state.selection.main
  v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: 'input.type' })
}

describe('the caret never rests before a marker on its line', () => {
  it('a note that begins with a list line opens with its caret after the marker: typing goes into the item', () => {
    const v = setup('- one\n- two')
    expect(v.state.selection.main.head).toBe(2)
    type(v, 'X')
    expect(v.state.doc.toString()).toBe('- Xone\n- two')
  })

  it('a note that begins with plain text, or with a code block’s `- `, opens at its start', () => {
    expect(setup('plain\n- two').state.selection.main.head).toBe(0)
    view?.destroy()
    expect(setup('```\n- code\n```').state.selection.main.head).toBe(0)
  })

  it('a caret set at a marker’s start, inside it or in the indent before it rests after the marker', () => {
    const v = setup('- one\n  - [ ] sub\nplain')
    expect(caret(v, 0)).toBe(2)
    expect(caret(v, 1)).toBe(2)
    // The nested line `  - [ ] sub` starts at 6; its marker runs from 8 to 14.
    for (const pos of [6, 7, 8, 11]) {
      caret(v, 16)
      expect(caret(v, pos)).toBe(14)
    }
    // From just after the marker too (a click on the symbol beside the caret): it stays on its line.
    for (const pos of [6, 8, 11]) expect(caret(v, pos)).toBe(14)
    expect(caret(v, 15)).toBe(15)
    expect(caret(v, 18)).toBe(18)
  })

  it('← from just after a marker goes to the end of the line above, → from there back after the marker — nested too', () => {
    const v = setup('- one\n  - sub')
    caret(v, 10)
    press(v, 'ArrowLeft')
    expect(v.state.selection.main.head).toBe(5)
    cursorCharRight(v)
    expect(v.state.selection.main.head).toBe(10)
    press(v, 'ArrowLeft', { ctrlKey: true })
    expect(v.state.selection.main.head).toBe(5)
    // The first line has nothing above: the caret stays after its marker.
    caret(v, 2)
    press(v, 'ArrowLeft')
    expect(v.state.selection.main.head).toBe(2)
  })

  it('Home at the start of an item’s text stays there', () => {
    const v = setup('- one\n- two')
    caret(v, 8)
    cursorLineBoundaryBackward(v)
    expect(v.state.selection.main.head).toBe(8)
  })

  it('whole lines deleted above a list line leave the caret after its marker', () => {
    const v = setup('Intro\n- two')
    select(v, 0, 8)
    deleteCharForward(v)
    expect(v.state.doc.toString()).toBe('- two')
    expect(v.state.selection.main.head).toBe(2)
    type(v, 'X')
    expect(v.state.doc.toString()).toBe('- Xtwo')
  })

  it('an Undo that brings a marker back under the caret, and a note replaced under it, likewise', () => {
    const v = setup('one')
    caret(v, 0)
    type(v, '- ')
    v.dispatch({ selection: { anchor: 5 } })
    undo(v)
    expect(v.state.doc.toString()).toBe('one')
    // The note's text replaced from outside, the caret kept at its offset (`NotesEditor`'s value sync).
    v.dispatch({ changes: { from: 0, to: 3, insert: '- [ ] new' }, selection: { anchor: 0 } })
    expect(v.state.selection.main.head).toBe(6)
  })

  it('a change inside a code block leaves the caret where it is', () => {
    const v = setup('```\nx- code\n```')
    v.dispatch({ selection: { anchor: 5 } })
    deleteCharBackward(v)
    expect(v.state.doc.toString()).toBe('```\n- code\n```')
    expect(v.state.selection.main.head).toBe(4)
  })
})

/** Selects `anchor`–`head` as a drag would, then reads the selection that rests. */
function select(v: EditorView, anchor: number, head: number): { anchor: number; head: number } {
  v.dispatch({ selection: { anchor, head }, userEvent: 'select.pointer' })
  const { main } = v.state.selection
  return { anchor: main.anchor, head: main.head }
}

describe('a selection of whole list lines', () => {
  // A drag from a list line's left edge down to the next one's ends inside
  // that line's marker (it has no width): the end rests before it, so a
  // Delete leaves its bullet.
  it.each([
    ['in the marker', 7],
    ['after the marker', 8],
  ])('ends before the next line’s marker when it reaches %s', (_where, head) => {
    const v = setup('- one\n- two\n- three')
    expect(select(v, 0, head)).toEqual({ anchor: 0, head: 6 })
    deleteCharForward(v)
    expect(v.state.doc.toString()).toBe('- two\n- three')
  })

  it('Backspace leaves the next line’s bullet too', () => {
    const v = setup('- one\n- [ ] two\n- three')
    select(v, 0, 8)
    deleteCharBackward(v)
    expect(v.state.doc.toString()).toBe('- [ ] two\n- three')
  })

  it('dragged upward, the end it reaches likewise', () => {
    const v = setup('- one\n- two\n- three')
    expect(select(v, 8, 0)).toEqual({ anchor: 6, head: 0 })
    deleteCharForward(v)
    expect(v.state.doc.toString()).toBe('- two\n- three')
  })

  it('from a plain line’s start, the list line it reaches keeps its bullet', () => {
    const v = setup('Intro\n- two')
    select(v, 0, 8)
    deleteCharForward(v)
    expect(v.state.doc.toString()).toBe('- two')
  })

  it('an indented line it reaches keeps its indent', () => {
    const v = setup('- one\n  - sub\n- three')
    expect(select(v, 0, 9)).toEqual({ anchor: 0, head: 6 })
    deleteCharForward(v)
    expect(v.state.doc.toString()).toBe('  - sub\n- three')
  })

  it('from after a line’s marker, the next line’s marker goes: the line keeps its own', () => {
    const v = setup('- one\n- two\n- three')
    expect(select(v, 2, 7)).toEqual({ anchor: 2, head: 8 })
    deleteCharForward(v)
    expect(v.state.doc.toString()).toBe('- two\n- three')
  })

  it('from inside a line’s text, the next line joins it without its marker', () => {
    const v = setup('- one\n- two')
    expect(select(v, 3, 7)).toEqual({ anchor: 3, head: 8 })
    deleteCharForward(v)
    expect(v.state.doc.toString()).toBe('- otwo')
  })
})
