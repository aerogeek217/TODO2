import { syntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState, Prec, RangeSetBuilder, type Transaction, type TransactionSpec } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, keymap, type Command, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { listMarker, type ListMarker } from '../../../services/note-lines'

const CODE_NODES = new Set(['FencedCode', 'CodeBlock', 'CodeText'])

const MARKERS = {
  bullet: Decoration.mark({ class: 'cm-list-marker', attributes: { 'data-marker': 'bullet' } }),
  open: Decoration.mark({ class: 'cm-list-marker', attributes: { 'data-marker': 'open' } }),
  done: Decoration.mark({ class: 'cm-list-marker', attributes: { 'data-marker': 'done' } }),
}

/** The marker of the line starting at `from`, or null when it has none or sits in a code block. */
function markerAt(state: EditorState, from: number, text: string): ListMarker | null {
  const marker = listMarker(text)
  return marker && !CODE_NODES.has(syntaxTree(state).resolveInner(from, 1).name) ? marker : null
}

function buildMarkers(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  const { doc } = view.state
  for (const { from, to } of view.visibleRanges) {
    let pos = from
    while (pos <= to) {
      const line = doc.lineAt(pos)
      const marker = markerAt(view.state, line.from, line.text)
      if (marker) {
        builder.add(line.from + marker.from, line.from + marker.to, MARKERS[marker.kind])
      }
      pos = line.to + 1
    }
  }
  return builder.finish()
}

/**
 * Where a selection end at `pos` rests: never inside a marker, and a caret
 * (`caret`) nowhere before the marker's end on its line — not at its start,
 * nor in the indent before it.
 */
function outOfMarker(state: EditorState, pos: number, caret: boolean): number {
  const line = state.doc.lineAt(pos)
  const marker = markerAt(state, line.from, line.text)
  if (!marker) return pos
  const start = line.from + marker.from
  const end = line.from + marker.to
  if (pos >= end) return pos
  return caret || pos > start ? end : pos
}

/**
 * Where a selection's end `to` rests when the selection starts at `from` on an
 * earlier line, at that line's start (only whitespace before it): the
 * selection takes whole lines, so it stops before the marker of the line it
 * reaches, at `from`'s column (at most the marker's start). A drag down to the
 * left edge of the next line ends inside that line's marker — it has no width
 * — and pushing the end past it would have a Delete take that line's bullet
 * too. Null when the rule doesn't apply.
 */
function wholeLinesEnd(state: EditorState, from: number, to: number): number | null {
  const fromLine = state.doc.lineAt(from)
  const line = state.doc.lineAt(to)
  if (fromLine.number >= line.number) return null
  const column = from - fromLine.from
  if (/\S/.test(fromLine.text.slice(0, column))) return null
  const marker = markerAt(state, line.from, line.text)
  if (!marker || to > line.from + marker.to) return null
  const end = line.from + Math.min(column, marker.from)
  return to > end ? end : null
}

/**
 * A change that leaves a caret before the end of its line's marker — the
 * lines above a bullet deleted, an Undo, the note's text replaced — has it
 * rest after the marker. The new state is asked for only when a caret is on
 * such a line (a code block's `- ` is no marker: the syntax tree says).
 */
function caretsOutOfMarkersAfter(tr: Transaction): TransactionSpec | readonly TransactionSpec[] {
  const selection = tr.newSelection
  const before = (pos: number) => {
    const line = tr.newDoc.lineAt(pos)
    const marker = listMarker(line.text)
    return marker != null && pos < line.from + marker.to
  }
  if (!selection.ranges.some((range) => range.empty && before(range.head))) return tr
  const state = tr.state
  let moved = false
  const ranges = selection.ranges.map((range) => {
    if (!range.empty) return range
    const line = state.doc.lineAt(range.head)
    const marker = markerAt(state, line.from, line.text)
    if (!marker || range.head >= line.from + marker.to) return range
    moved = true
    return EditorSelection.cursor(line.from + marker.to)
  })
  return moved ? [tr, { selection: EditorSelection.create(ranges, selection.mainIndex), sequential: true }] : tr
}

/**
 * No end of the selection rests inside a marker, and a caret nowhere before
 * its end on its line: the symbol is drawn at the marker's start, so a caret
 * there would show after the symbol while typing went in front of it, and
 * text typed in the indent would do the same. Atomic ranges don't cover this:
 * Home and ↑ / ↓ ask for the text under a pixel, and a marker has no width, so
 * they can land anywhere in it — where typing would break its Markdown. A
 * selection of whole lines ends before the marker of the line it reaches
 * (`wholeLinesEnd`), so deleting it leaves that line's bullet — and the caret
 * after it (`caretsOutOfMarkersAfter`).
 */
const selectionOutOfMarkers = EditorState.transactionFilter.of((tr) => {
  if (tr.docChanged) return caretsOutOfMarkersAfter(tr)
  if (!tr.selection) return tr
  const state = tr.startState
  let moved = false
  const ranges = tr.selection.ranges.map((range) => {
    let anchor = outOfMarker(state, range.anchor, range.empty)
    let head = outOfMarker(state, range.head, range.empty)
    if (!range.empty) {
      const forward = range.head >= range.anchor
      const from = forward ? anchor : head
      const end = wholeLinesEnd(state, from, forward ? range.head : range.anchor)
      if (end !== null) {
        if (forward) head = end
        else anchor = end
      }
    }
    if (anchor === range.anchor && head === range.head) return range
    moved = true
    return EditorSelection.range(anchor, head)
  })
  return moved ? [tr, { selection: EditorSelection.create(ranges, tr.selection.mainIndex), sequential: true }] : tr
})

/**
 * Enter with the caret just after a marker, text after it (where Home puts it):
 * a new empty item above, the text staying an item on its own line with the
 * caret before it. lang-markdown's Enter splits the item there too, but trims
 * the marker it leaves above to a bare `-` (`- [ ]`), which is no longer a
 * list line — a dash, not a bullet. A done box's empty item above is open.
 */
const enterAfterMarker: Command = ({ state, dispatch }) => {
  const range = state.selection.main
  if (state.selection.ranges.length > 1 || !range.empty) return false
  const line = state.doc.lineAt(range.head)
  const marker = markerAt(state, line.from, line.text)
  if (!marker || range.head !== line.from + marker.to || marker.to >= line.length) return false
  const above = line.text.slice(0, marker.to).replace(/\[[xX]\]/, '[ ]')
  dispatch(state.update({
    changes: { from: line.from, insert: `${above}\n` },
    scrollIntoView: true,
    userEvent: 'input',
  }))
  return true
}

/**
 * ← (and the word step left) with the caret just after a marker: on to the
 * end of the line above. The caret's own step would land before the marker,
 * where it never rests, and come back. The first line has nothing above: the
 * caret stays.
 */
const leftOfMarker: Command = ({ state, dispatch }) => {
  const range = state.selection.main
  if (state.selection.ranges.length > 1 || !range.empty) return false
  const line = state.doc.lineAt(range.head)
  const marker = markerAt(state, line.from, line.text)
  if (!marker || range.head !== line.from + marker.to) return false
  if (line.from > 0) dispatch(state.update({ selection: EditorSelection.cursor(line.from - 1), scrollIntoView: true, userEvent: 'select' }))
  return true
}

const markerKeys = Prec.highest(keymap.of([
  { key: 'Enter', run: enterAfterMarker },
  { key: 'ArrowLeft', run: leftOfMarker },
  { key: 'Mod-ArrowLeft', mac: 'Alt-ArrowLeft', run: leftOfMarker },
]))

/**
 * Shows a list line's marker as a symbol: `- ` as •, `- [ ] ` as ☐, `- [x] `
 * as ☑ (and the `*`, `•` and bare `[ ]` forms alike). Display only: the note's
 * text stays standard Markdown, in the DOM too (the characters are unseen and
 * have no width, the symbol is CSS), so Copy, exports, Convert, Enter and Tab
 * all read what they always did. The caret steps over a marker as one unit,
 * and never rests before one on its line.
 */
export const notesListMarkers = [selectionOutOfMarkers, markerKeys, ViewPlugin.fromClass(class {
  decorations: DecorationSet

  constructor(view: EditorView) {
    this.decorations = buildMarkers(view)
  }

  update(update: ViewUpdate) {
    if (update.docChanged || update.viewportChanged) this.decorations = buildMarkers(update.view)
  }
}, {
  decorations: (plugin) => plugin.decorations,
  provide: (plugin) => EditorView.atomicRanges.of((view) => view.plugin(plugin)?.decorations ?? Decoration.none),
})]

/**
 * `state` with its caret out of any marker: a new editor's caret is at the
 * note's start, which is before the symbol when the note begins with a list
 * line. (A selection set goes through the filter above.)
 */
export function withCaretOutOfMarkers(state: EditorState): EditorState {
  return state.update({ selection: state.selection }).state
}
