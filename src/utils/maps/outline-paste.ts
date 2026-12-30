import { MAP_NOTES_MAX, MAP_TEXT_MAX } from '../../models/maps/map-doc'
import { replaceMarkdownLinks } from '../markdown-links'

/**
 * Pasted text read as an outline: one item per line, nested by indent.
 * Pure; the outline drawing turns the branches into nodes.
 */

/** A pasted line's list mark: a bullet, a number, or `+` / `–` (For and Against in Copy as text); or it is a Markdown heading (`## `). */
type OutlineMark = 'bullet' | 'number' | 'for' | 'against' | 'heading'

/** A reference written under a line: `see also: …` (a cross-link) or `then: …` (an arrow from the line). */
export interface OutlineRef {
  arrow: boolean
  /** The other item's words, and the line's label in brackets if it had one. */
  text: string
}

/** A pasted line and the lines nested under it. */
export interface OutlineBranch {
  text: string
  children: OutlineBranch[]
  /** Its list mark, if it had one. */
  mark?: OutlineMark
  /** The addresses its Markdown links went to, a line each: its details. */
  notes?: string
  /** The references written under it. */
  refs?: OutlineRef[]
}

/** The columns a tab stands for: a tab moves to the next multiple of this. */
const TAB_WIDTH = 4

/** A list marker at a line's start: `-`, `–`, `*`, `•`, `+`, `‣`, `◦`, or `1.` / `1)`, then a space. */
const BULLET = /^(?:[-–*•+‣◦]|\d{1,3}[.)])[ \t\u00a0]+/
/** A line that is only a marker (an empty bullet). */
const LONE_MARKER = /^(?:[-–*•+‣◦]|\d{1,3}[.)])$/
/** A reference line under an item (Copy as text): `see also: …` or `then: …`. */
const REF = /^(see also|then):\s+(.+)$/i
/** A task-list box after the marker: `[ ]`, `[x]`. */
const CHECKBOX = /^\[[ xX]\][ \t\u00a0]+/

/** A Markdown heading: one to six `#`, then a space (and any closing `#`s). */
const HEADING = /^(#{1,6})[ \t\u00a0]+(\S.*)$/
/** A Markdown rule (`---`, `***`), alone on its line. */
const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/
/** Every line under a heading is indented more than any heading. */
const UNDER_HEADINGS = 10

/** How far a line is indented, in columns (a tab to the next stop, a no-break space as a space). */
function indentOf(line: string): { width: number; rest: string } {
  let width = 0
  let i = 0
  for (; i < line.length; i++) {
    const ch = line[i]
    if (ch === ' ' || ch === '\u00a0') width += 1
    else if (ch === '\t') width += TAB_WIDTH - (width % TAB_WIDTH)
    else break
  }
  return { width, rest: line.slice(i) }
}

/** What a marker's first character says. */
function markOf(marker: string): OutlineMark {
  const ch = marker.trimStart().charAt(0)
  return ch === '+' ? 'for' : ch === '–' ? 'against' : /\d/.test(ch) ? 'number' : 'bullet'
}

/** `text` without Markdown's bold marks, a link as its words and its address as `notes`; cut to an item's longest. */
function plainWords(text: string): { words: string; notes?: string } {
  const addresses: string[] = []
  const words = replaceMarkdownLinks(text, (name, href) => {
    addresses.push(href.trim())
    return name
  }).replace(/\*\*([^*\s](?:[^*]*[^*\s])?)\*\*/g, '$1').trim().slice(0, MAP_TEXT_MAX)
  const notes = addresses.join('\n')
  return notes !== '' && notes.length <= MAP_NOTES_MAX ? { words, notes } : { words }
}

/** A line's words (its list marker and task box taken off, trimmed, cut to an item's longest) and its mark. */
function wordsOf(rest: string): { words: string; mark?: OutlineMark; notes?: string } {
  if (LONE_MARKER.test(rest.trim()) || RULE.test(rest.trim())) return { words: '' }
  let text = rest
  const bullet = BULLET.exec(text)
  if (bullet) text = text.slice(bullet[0].length)
  const box = CHECKBOX.exec(text)
  if (bullet && box) text = text.slice(box[0].length)
  return { ...plainWords(text), ...(bullet ? { mark: markOf(bullet[0]) } : {}) }
}

/**
 * `text` as an outline: each line with words is an item; a line nests under
 * the nearest line above it that is indented less (tabs or any number of
 * spaces, so 2- and 4-space indents both read), and lines indented alike
 * are siblings. List markers (`-`, `*`, `•`, `1.`) and task boxes are taken
 * off; a line keeps which mark it had. A `see also: …` / `then: …` line
 * indented under a line (as Copy as text writes them) is that line's
 * reference, not an item. A Markdown heading holds what follows it, down to
 * the next heading of its level or above. Blank lines and rules are skipped. Null when fewer than two
 * lines are items: that is ordinary text, pasted as it is.
 */
export function parseOutlinePaste(text: string): OutlineBranch[] | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const roots: OutlineBranch[] = []
  const stack: { width: number; branch: OutlineBranch }[] = []
  let count = 0
  for (const line of lines) {
    const { width: indent, rest } = indentOf(line)
    const heading = indent < TAB_WIDTH ? HEADING.exec(rest) : null
    const width = heading ? (heading[1] ?? '').length : UNDER_HEADINGS + indent
    const ref = REF.exec(rest.trim())
    const owner = ref ? [...stack].reverse().find((s) => s.width < width) : undefined
    if (ref && owner) {
      const refs = owner.branch.refs ?? (owner.branch.refs = [])
      refs.push({ arrow: ref[1]?.toLowerCase() === 'then', text: (ref[2] ?? '').trim() })
      continue
    }
    const { words, mark, notes } = heading
      ? { ...plainWords((heading[2] ?? '').replace(/[ \t]+#+[ \t]*$/, '')), mark: 'heading' as const }
      : wordsOf(rest)
    if (words === '') continue
    count++
    const branch: OutlineBranch = { text: words, children: [], ...(mark ? { mark } : {}), ...(notes ? { notes } : {}) }
    while (stack.length > 0 && (stack.at(-1)?.width ?? 0) >= width) stack.pop()
    const parent = stack.at(-1)
    if (parent) parent.branch.children.push(branch)
    else roots.push(branch)
    stack.push({ width, branch })
  }
  return count >= 2 ? roots : null
}

/** `text` as one line (a pasted single line): line breaks at its ends dropped, those inside as spaces, its spaces kept. */
export function oneLine(text: string): string {
  return text.replace(/^[\r\n]+|[\r\n]+$/g, '').replace(/[\r\n]+/g, ' ')
}
